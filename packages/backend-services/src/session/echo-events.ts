import type { MeDto, MessageDto, UpdateEvent } from '../types';
import type { ChatMemberDto } from '../rpc-types';

/**
The echo builders for the writes whose Telegram call answers a bare boolean
(or an update set mtcute may swallow into a quiet pts step): the state change
reaches the account's other tabs only if the engine broadcasts the event the
call implies itself. Split from `updates.ts` so the raw-update mapping keeps
its own module under the god-file cap; `echoEvent` there dispatches here.
*/

/**
The `muted` event a successful `setMuted` RPC implies.

`account.updateNotifySettings` answers a bare boolean, so the state change
reaches other tabs only if the engine broadcasts it itself — the raw update
may also arrive, and folding it twice by chat id is free.
*/
export function mutedEvent(result: unknown): UpdateEvent | null {
  if (typeof result !== 'object' || result === null) return null;
  const { chatId, muted, muteUntil } = result as { chatId?: unknown; muted?: unknown; muteUntil?: unknown };
  if (typeof chatId !== 'number' || typeof muted !== 'boolean') return null;
  return { type: 'muted', chatId, muted, muteUntil: typeof muteUntil === 'number' ? muteUntil : null };
}

/**
The `unread_marked` event a successful `setUnreadMarked` RPC implies.

`messages.markDialogUnread` answers a bare boolean, so the state change
reaches other tabs only if the engine broadcasts it itself — the raw update
may also arrive, and folding it twice by chat id is free.
*/
export function unreadMarkedEvent(result: unknown): UpdateEvent | null {
  if (typeof result !== 'object' || result === null) return null;
  const { chatId, unreadMarked } = result as { chatId?: unknown; unreadMarked?: unknown };
  if (typeof chatId !== 'number' || typeof unreadMarked !== 'boolean') return null;
  return { type: 'unread_marked', chatId, marked: unreadMarked };
}

/**
The `blocked` event a successful `setBlocked` RPC implies.

Telegram sends no update for a blocked change this client can map, and
`contacts.block`/`contacts.unblock` answer a bare boolean, so the state
change reaches other tabs only if the engine broadcasts it itself. The tab
that asked folds it a second time, and folding by chat id twice is free.
*/
export function blockedEvent(result: unknown): UpdateEvent | null {
  if (typeof result !== 'object' || result === null) return null;
  const { chatId, blocked } = result as { chatId?: unknown; blocked?: unknown };
  if (typeof chatId !== 'number' || typeof blocked !== 'boolean') return null;
  return { type: 'blocked', chatId, blocked };
}

/**
The `auto_delete` event a successful `setAutoDelete` RPC implies.

`messages.setHistoryTTL` answers with an update set, but whether mtcute
dispatches the `updatePeerHistoryTTL` inside it to the raw-update listener
depends on the quiet-pts path the call takes, so the engine does not leave
it to chance: it broadcasts the state change itself. The tab that asked
folds it a second time, and folding by chat id twice is free.
*/
export function autoDeleteEvent(result: unknown): UpdateEvent | null {
  if (typeof result !== 'object' || result === null) return null;
  const { chatId, periodSeconds, autoDelete } = result as { chatId?: unknown; periodSeconds?: unknown; autoDelete?: unknown };
  if (typeof chatId !== 'number' || typeof periodSeconds !== 'number' || autoDelete !== true) return null;
  return { type: 'auto_delete', chatId, periodSeconds };
}

/**
The `draft` event a successful `saveDraft` implies.

Telegram answers the save with a bare boolean and may turn its own update
into a quiet pts step, so the draft's new state reaches the account's other
tabs — and the tab that asked, whose list preview the save should move at
once — only if the engine broadcasts it itself. Folding it twice by chat id
is free, exactly like the mute echo above.
*/
export function draftEvent(result: unknown): UpdateEvent | null {
  if (typeof result !== 'object' || result === null) return null;
  const { chatId, text, replyToMsgId, topicId } = result as {
    chatId?: unknown;
    text?: unknown;
    replyToMsgId?: unknown;
    topicId?: unknown;
  };
  if (typeof chatId !== 'number') return null;
  if (text !== null && typeof text !== 'string') return null;
  if (replyToMsgId !== null && typeof replyToMsgId !== 'number') return null;
  if (topicId !== undefined && topicId !== null && typeof topicId !== 'number') return null;
  return { type: 'draft', chatId, text: text, replyToMsgId: replyToMsgId, topicId: topicId ?? null, date: Date.now() };
}

/**
The `chat_member` event a successful member write implies.

The member writes answer with the member read back, but whether mtcute
dispatches Telegram's own participant update to the raw listener depends
on the quiet-pts path the call takes, so the engine broadcasts the state
change itself. The tab that asked folds it a second time, and folding by
chat id twice is free — the SPA refetches its open member list either way.
*/
export function chatMemberEvent(result: unknown): UpdateEvent | null {
  if (typeof result !== 'object' || result === null) return null;
  const { chatId, userId, member, chatMember } = result as {
    chatId?: unknown;
    userId?: unknown;
    member?: unknown;
    chatMember?: unknown;
  };
  if (typeof chatId !== 'number' || typeof userId !== 'number' || chatMember !== true) return null;
  if (member !== null && (typeof member !== 'object' || member === undefined)) return null;
  return { type: 'chat_member', chatId, userId, member: member as ChatMemberDto | null };
}

/**
The `me` event a successful own-profile write implies.

`account.updateProfile` and `account.updateUsername` answer with the fresh
`User`, so the engine already holds the profile the edit produced: the
echo carries it whole, every tab folds it into its account menu, and the
engine refreshes its stored snapshot from the same event. Folding it twice
(the asking tab gets both the result and the echo) is free: it is the same
profile.
*/
export function meEvent(result: unknown): UpdateEvent | null {
  if (typeof result !== 'object' || result === null) return null;
  const { me } = result as { me?: unknown };
  if (typeof me !== 'object' || me === null) return null;
  return { type: 'me', me: me as MeDto };
}

/**
The `chat_profile` event a successful chat profile write implies.

The edit calls answer update sets Telegram may deliver as quiet pts steps,
so the engine broadcasts the applied state itself: whatever fields the
result carries (a title, a description or its cleared `null`, a photo
token or its cleared `null`, a public username or its removed `null`) ride
the event, and absent fields mean the write did not touch them. The photo
upload route publishes through the same builder because it never passes
through the RPC dispatcher.
*/
export function chatProfileEvent(result: unknown): UpdateEvent | null {
  if (typeof result !== 'object' || result === null) return null;
  const { chatId, title, about, photo, username, chatProfile } = result as {
    chatId?: unknown;
    title?: unknown;
    about?: unknown;
    photo?: unknown;
    username?: unknown;
    chatProfile?: unknown;
  };
  if (typeof chatId !== 'number' || chatProfile !== true) return null;
  return {
    type: 'chat_profile',
    chatId,
    ...(typeof title === 'string' && { title }),
    ...((about === null || typeof about === 'string') && { about: about }),
    ...((photo === null || typeof photo === 'string') && { photo: photo }),
    ...((username === null || typeof username === 'string') && { username: username }),
  };
}

/**
The queued message a successful scheduled send or edit implies.

The result carries the flag because a plain send's message can also carry a
future date when Telegram's clock is ahead of the worker's.
*/
function scheduledMessageOf(result: unknown): MessageDto | null {
  if (typeof result !== 'object' || result === null) return null;
  const { message, scheduled } = result as { message?: unknown; scheduled?: unknown };
  if (scheduled !== true || typeof message !== 'object' || message === null) return null;
  return message as MessageDto;
}

export function scheduledNewEvent(result: unknown): UpdateEvent | null {
  const message = scheduledMessageOf(result);
  return message === null ? null : { type: 'scheduled_new', message };
}

/**
The `scheduled_edit` event a successful edit of a queued message implies. A
plain edit must keep its own `edit_message` event: the folds are different.
*/
export function scheduledEditEvent(result: unknown): UpdateEvent | null {
  const message = scheduledMessageOf(result);
  return message === null ? null : { type: 'scheduled_edit', message };
}

/**
The queue change a successful scheduled write implies. A `sendScheduled`
answer carries the live copies as well as the ids, so other tabs can fold the
sent messages even when Telegram answered this call with a quiet pts step.
*/
export function scheduledDeletedEvent(result: unknown): UpdateEvent | null {
  if (typeof result !== 'object' || result === null) return null;
  const { chatId, messageIds, messages } = result as { chatId?: unknown; messageIds?: unknown; messages?: unknown };
  if (typeof chatId !== 'number' || !Array.isArray(messageIds)) return null;
  const ids = messageIds.filter((id): id is number => typeof id === 'number');
  if (ids.length === 0) return null;
  const sentMessages = Array.isArray(messages)
    ? messages.filter(
        (message): message is MessageDto =>
          typeof message === 'object' && message !== null && typeof (message as MessageDto).id === 'number',
      )
    : [];
  return {
    type: 'scheduled_deleted',
    chatId,
    messageIds: ids,
    ...(sentMessages.length > 0 && { sentMessages }),
  };
}
