import { mergeMessages, replaceMessage } from './state';
import type { ChatDto, MessageDto, PeerId } from './types';

/**
The open thread's state and the folds a live update or a send applies to it.

Kept apart from `state.ts` so that module stays under the god-file cap, and
because the thread's two cursors — the contiguous loaded range and the
chat's newest known message — are what forward paging is built on.
*/

/**
The open chat and its loaded messages, held as one value so the two can never
disagree about which chat the thread belongs to.
*/
export interface ChatThread {
  chat: ChatDto;
  /**
  The forum topic this thread shows: null for a plain chat, `1` for General,
  else the topic's opening message id. A thread opened via the topics list
  carries its topic, so live messages from other topics never fold into it.
  */
  topicId: number | null;
  /**
  The topic's display title when the open knew it (the topics list), or null
  for a plain chat and a deep link that named only the id.
  */
  topicTitle?: string | null;
  messages: MessageDto[];
  /**
  Id of the last read incoming message, seeded from the dialog when the chat
  opens and advanced as the user reads.
  */
  readInboxMaxId: number;
  /**
  Id of the last outgoing message the peer has read, seeded from the dialog
  and advanced by outbox read updates. Own messages up to it show a double
  check; later ones a single sent check.
  */
  readOutboxMaxId: number;
  /**
  The message the unread divider sits above: the first unread message of the
  window the chat opened with. It marks where reading stopped when the chat
  was opened, so advancing the watermark moves the badge and the receipts but
  not the line, and messages arriving later in the same session do not create
  one; reopening the chat seeds a fresh divider. Null when the opening window
  was fully read.
  */
  unreadDividerId: number | null;
  /**
  The linked post a jump landed on, until the view scrolls to it; null when the
  chat was opened normally.
  */
  focusMessageId: number | null;
  /**
  Whether history older than the loaded window may still exist.
  */
  hasMoreOlder: boolean;
  /**
  The newest message of the contiguous range the thread has loaded. It is the
  cursor forward paging continues from, so it does not move when a sent or live
  message lands beyond a gap: the gap has to be read first. Null until the
  opening window arrives.
  */
  windowEndId: number | null;
  /**
  The newest message known to exist in the chat: the dialog's last message,
  advanced by live messages and sends. Comparing it with `windowEndId` is what
  tells the view whether the loaded range reaches the newest message.
  */
  latestMessageId: number | null;
  /**
  Ids of messages that arrived after the window landed — a live message, or
  one the caller just sent — and that the view should animate in. History
  reads and paging never add to it, and it is cleared on every open, so a
  re-mount does not replay the entrance animation.
  */
  newMessageIds: ReadonlySet<number>;
  /**
  The chat's newest pinned message, or null when it holds none. It is the
  banner's whole body: the pinned list itself is read on demand.
  */
  pinnedMessage: MessageDto | null;
}

/**
Whether a message belongs to the thread's topic. General (`1`) matches only
General messages, a plain thread (`null`) only non-forum messages, and a
named topic only its own — Telegram's per-topic window is a slice of the
chat's ids, so a foreign message folded here would sit between this topic's
rows and poison its cursors.
*/
export function messageInThreadTopic(thread: ChatThread | null, message: MessageDto): boolean {
  if (thread === null) return false;
  return (message.topicId ?? null) === (thread.topicId ?? null);
}

/**
The one store key a thread window lives under, in memory and in IndexedDB:
`${chatId}:${topicId ?? 0}`, so a plain chat is `:0`, General is `:1`, and
every named topic keeps its own window apart.
*/
export function chatThreadKey(chatId: PeerId, topicId: number | null | undefined): string {
  return `${chatId}:${topicId ?? 0}`;
}

/**
Whether the loaded range reaches the chat's newest known message. False while
an unread backlog or an older linked post leaves messages beyond the window. A
thread with no window yet has nothing to page from, so it counts as latest
until the opening read lands.
*/
export function threadReachesLatest(thread: ChatThread): boolean {
  return thread.latestMessageId === null || thread.windowEndId === null || thread.windowEndId >= thread.latestMessageId;
}

/**
Folds a live `new_message` into the thread. While the loaded range does not
reach the newest message, the message waits: appending it would put it after a
gap and let the next page's read watermark skip the messages in between. Only
the newest-known cursor advances, and the reader sees the message when forward
paging reaches it.

A message inside the contiguous range is folded even then — it belongs to what
is already loaded, not beyond it.
*/
export function applyThreadNewMessage(thread: ChatThread | null, message: MessageDto): ChatThread | null {
  if (!thread || thread.chat.id !== message.chatId) return thread;
  // A message from another topic of the same forum never folds in: its id
  // sits between this topic's ids, and appending it would corrupt the range.
  if (!messageInThreadTopic(thread, message)) return thread;
  const latestMessageId = Math.max(thread.latestMessageId ?? 0, message.id);
  // Before the opening window arrives there is no range to be behind: keep the
  // message so it is on screen as soon as the thread paints. The open decides
  // whether it is contiguous with the window or has to wait behind a backlog.
  if (thread.windowEndId === null) {
    return { ...thread, latestMessageId, messages: mergeMessages(thread.messages, [message]) };
  }
  const insideWindow = message.id <= thread.windowEndId;
  if (!threadReachesLatest(thread) && !insideWindow) {
    return { ...thread, latestMessageId };
  }
  // An inside-window fold replaces an already-loaded row; marking it new would
  // replay the entrance animation on an existing bubble.
  const newArrival = !insideWindow && thread.messages.every((candidate) => candidate.id !== message.id);
  const newMessageIds = newArrival ? new Set(thread.newMessageIds).add(message.id) : thread.newMessageIds;
  return {
    ...thread,
    latestMessageId,
    windowEndId: Math.max(thread.windowEndId, message.id),
    messages: mergeMessages(thread.messages, [message]),
    newMessageIds,
  };
}

/**
Folds the messages the caller just sent into the thread. They always show — a
send is the reader's own action — and they advance the newest-known cursor. The
contiguous end only follows while the range already reached the newest: a send
made from inside a backlog sits beyond the gap that forward paging has to fill.
The ids animate in, but an id the thread already held does not re-animate.
*/
export function applyThreadSentMessages(thread: ChatThread | null, chatId: PeerId, messages: readonly MessageDto[]): ChatThread | null {
  if (!thread || thread.chat.id !== chatId || messages.length === 0) return thread;
  // Only this topic's sends land here; a send the engine placed elsewhere in
  // the forum belongs to that topic's window, not this one.
  const own = messages.filter((message) => messageInThreadTopic(thread, message));
  if (own.length === 0) return thread;
  const newest = own.reduce((id, message) => Math.max(id, message.id), 0);
  // A send the reader made lands past the window and is the reader's own
  // action; the held live message behind a gap waits, so only ids the thread
  // did not already hold can be new.
  const fresh = own.filter((message) => thread.messages.every((candidate) => candidate.id !== message.id));
  let newMessageIds = thread.newMessageIds;
  if (fresh.length > 0) {
    const next = new Set(newMessageIds);
    for (const message of fresh) next.add(message.id);
    newMessageIds = next;
  }
  return {
    ...thread,
    latestMessageId: Math.max(thread.latestMessageId ?? 0, newest),
    ...(threadReachesLatest(thread) && { windowEndId: Math.max(thread.windowEndId ?? 0, newest) }),
    messages: mergeMessages(thread.messages, [...own]),
    newMessageIds,
  };
}

/**
Folds an edit into the thread. An edit carries the whole message, so an id the
thread has not loaded would otherwise be appended beyond the gap by
`replaceMessage`; while the range is behind, only edits inside the loaded
window are taken. A banner pointing at the edited message follows it, because
the server copy is the one the reader should see.
*/
export function applyThreadEdit(thread: ChatThread | null, message: MessageDto): ChatThread | null {
  if (!thread || thread.chat.id !== message.chatId) return thread;
  // `replaceMessage` appends an unseen id, so an edit from another topic
  // (whose id falls inside this window's range) must stop here, not land.
  if (!messageInThreadTopic(thread, message)) return thread;
  const pinnedMessage = thread.pinnedMessage?.id === message.id ? message : thread.pinnedMessage;
  if (thread.windowEndId === null) {
    // Before the window arrives, only a message already on screen (a live one
    // that raced the open) can be edited; an unknown id must not be appended.
    if (thread.messages.every((candidate) => candidate.id !== message.id)) return thread;
  } else if (!threadReachesLatest(thread) && message.id > thread.windowEndId) {
    return thread;
  }
  const messages = replaceMessage(thread.messages, message);
  return pinnedMessage === thread.pinnedMessage && messages === thread.messages ? thread : { ...thread, messages, pinnedMessage };
}

/**
Folds a `message_pinned` update into the thread: the loaded rows take the new
flag so their menu offers the right label, and the banner clears at once when
its own message was unpinned. Pinning a message needs its body, which the ids
alone do not carry, so the controller re-reads the first pinned page beside
this fold.
*/
export function applyThreadMessagePinned(
  thread: ChatThread | null,
  chatId: PeerId | null,
  messageIds: readonly number[],
  pinned: boolean,
): ChatThread | null {
  if (!thread || messageIds.length === 0) return thread;
  if (chatId !== null && chatId !== thread.chat.id) return thread;
  const ids = new Set(messageIds);
  const messages = thread.messages.map((message) => (ids.has(message.id) ? { ...message, pinned } : message));
  const clearBanner = !pinned && thread.pinnedMessage !== null && ids.has(thread.pinnedMessage.id);
  const changed = messages.some((message, index) => message !== thread.messages[index]);
  if (!changed && !clearBanner) return thread;
  return { ...thread, messages, pinnedMessage: clearBanner ? null : thread.pinnedMessage };
}

/**
Replaces the banner with the newest pinned message a read returned.
*/
export function applyThreadPinnedMessage(thread: ChatThread | null, chatId: PeerId, message: MessageDto | null): ChatThread | null {
  if (!thread || thread.chat.id !== chatId) return thread;
  if (thread.pinnedMessage?.id === message?.id && thread.pinnedMessage === message) return thread;
  return { ...thread, pinnedMessage: message };
}

/**
Folds a deletion into the thread: the loaded rows go, and the cursors that
named one of them move back to what is left.

A null `chatId` is Telegram's peerless `updateDeleteMessages`: the engine cannot
say which private chat or basic group it belongs to, so the thread takes the
fold only when it already holds one of the ids — a chat's ids are its own, which
makes a match proof. The newest-known cursor only falls when the deletion took
the message it named; a deletion beyond the loaded window leaves the range
alone, because forward paging still has to read up to it.
*/
export function applyThreadDeleted(thread: ChatThread | null, chatId: PeerId | null, messageIds: readonly number[]): ChatThread | null {
  if (!thread || messageIds.length === 0) return thread;
  if (chatId !== null && chatId !== thread.chat.id) return thread;
  const ids = new Set(messageIds);
  const messages = thread.messages.filter((message) => !ids.has(message.id));
  if (messages.length === thread.messages.length) return thread;
  const newest = messages.at(-1)?.id ?? null;
  const windowEndId = thread.windowEndId !== null && ids.has(thread.windowEndId) ? newest : thread.windowEndId;
  const latestMessageId = thread.latestMessageId !== null && ids.has(thread.latestMessageId) ? newest : thread.latestMessageId;
  const newMessageIds = new Set(thread.newMessageIds);
  for (const id of ids) newMessageIds.delete(id);
  return {
    ...thread,
    messages,
    windowEndId,
    latestMessageId,
    newMessageIds,
    unreadDividerId: thread.unreadDividerId !== null && ids.has(thread.unreadDividerId) ? null : thread.unreadDividerId,
    focusMessageId: thread.focusMessageId !== null && ids.has(thread.focusMessageId) ? null : thread.focusMessageId,
    pinnedMessage: thread.pinnedMessage !== null && ids.has(thread.pinnedMessage.id) ? null : thread.pinnedMessage,
  };
}

/**
Puts messages a failed delete rolled back into the thread. The range's end and
the newest-known cursor rise again when the restored ids are newer than what is
loaded, and an id the socket already re-delivered is left as it is.
*/
export function applyThreadRestored(thread: ChatThread | null, messages: readonly MessageDto[]): ChatThread | null {
  if (!thread || messages.length === 0) return thread;
  const chatId = messages[0].chatId;
  if (thread.chat.id !== chatId) return thread;
  const fresh = messages.filter(
    (message) => messageInThreadTopic(thread, message) && thread.messages.every((loaded) => loaded.id !== message.id),
  );
  if (fresh.length === 0) return thread;
  const newest = fresh.reduce((id, message) => Math.max(id, message.id), 0);
  return {
    ...thread,
    messages: mergeMessages(thread.messages, fresh),
    windowEndId: Math.max(thread.windowEndId ?? 0, newest),
    latestMessageId: Math.max(thread.latestMessageId ?? 0, newest),
  };
}
