import type {
  BotCommandDto,
  DeleteMessagesResult,
  DeleteScheduledMessagesResult,
  EditMessageResult,
  ForwardMessagesResult,
  GetBotCommandsResult,
  GetCommentsResult,
  GetHistoryResult,
  GetPinnedMessagesResult,
  GetPollResultsResult,
  GetScheduledMessagesResult,
  MessageDto,
  PeerId,
  PressCallbackButtonResult,
  RpcBatchCall,
  PollDraft,
  SendCommentResult,
  SendMessageResult,
  SendPollResult,
  SendScheduledResult,
  SendReactionResult,
  SendVoteResult,
  SetMessagePinnedResult,
} from '../types';
import { t } from '../i18n';
import { batchResult, rpc, rpcBatch } from './request';

/**
The thread half of the bridge: a chat's window and its slash commands, the
sends and edits beside them, and the comments screen of a channel post.
*/

/**
Everything a chat screen needs, read in one request.
*/
interface ChatScreen {
  /**
  The chat's first window.
  */
  messages: MessageDto[];
  /**
  The chat's newest message, read beside a window that is not the newest page
  so the composer knows which reply keyboard the chat shows. Null when the
  window already is the newest page, or when the read failed.
  */
  latestMessage: MessageDto | null;
  /**
  The chat's slash commands, empty for a chat without one.
  */
  commands: BotCommandDto[];
  /**
  The text Telegram shows in a chat with no messages: a bot's description, or
  a group's description. Null when the chat has none, or when no menu was read.
  */
  description: string | null;
  /**
  The post's comments, when a post was named. Null when the read failed —
  a post without a comments section is not a failure of the window beside it.
  */
  comments: GetCommentsResult | null;
  /**
  Why the comments could not be read, when they could not.
  */
  commentsError: string | null;
  /**
  The chat's newest pinned message, when it carries one. It rides beside the
  window so the thread's banner needs no extra request, and a failed read
  degrades to no banner rather than failing the thread. Null when the reader
  opted out of pinned loads.
  */
  pinned: MessageDto | null;
}

/**
Reads a chat screen: the window, the chat's slash commands and — when a
post is named — the post's comment thread.

The reads are independent, so they travel together: one request, one
Durable Object event, and the Telegram calls inside it run at the same time
over the one connection.
*/
export async function fetchChatScreen(
  chatId: PeerId,
  postId: number | null = null,
  options: {
    limit?: number;
    offsetId?: number;
    addOffset?: number;
    anchorId?: number;
    /**
    The forum topic whose window to read (`1` for General); absent or null
    reads the plain, unfiltered chat history.
    */
    topicId?: number | null;
    withCommands?: boolean;
    withLatest?: boolean;
    withPinned?: boolean;
    commentsLimit?: number;
  } = {},
): Promise<ChatScreen> {
  const { withCommands = false, withLatest = false, withPinned = true, commentsLimit = 50, topicId, ...history } = options;
  const topic = topicId !== undefined && topicId !== null && topicId > 0 ? { topicId } : {};
  const calls: RpcBatchCall[] = [{ method: 'getHistory', params: { chatId, ...history, ...topic } }];
  const commandsIndex = withCommands ? calls.length : undefined;
  if (withCommands) {
    calls.push({ method: 'getBotCommands', params: { chatId } });
  }
  const commentsIndex = postId === null ? undefined : calls.length;
  if (postId !== null) {
    calls.push({ method: 'getComments', params: { chatId, messageId: postId, limit: commentsLimit } });
  }
  // The banner's message is one more independent read. It travels with the
  // window so opening a thread never pays a second round trip for it. A
  // reader who opted out of pinned loads skips it altogether.
  const pinnedIndex = withPinned ? calls.length : undefined;
  if (withPinned) {
    // A topic thread's banner names only that topic's newest pin; General
    // (and a plain chat) reads the whole chat's pins, as before.
    const pinnedTopic = topicId !== undefined && topicId !== null && topicId > 1 ? { topicId } : {};
    calls.push({ method: 'getPinnedMessages', params: { chatId, limit: 1, ...pinnedTopic } });
  }
  // A window around an unread divider is not the newest page, but the chat's
  // reply keyboard is the newest message's. One more read, inside the same
  // event and over the same connection, answers which keyboard the chat shows.
  const latestIndex = withLatest ? calls.length : undefined;
  if (withLatest) {
    calls.push({ method: 'getHistory', params: { chatId, limit: 1, ...topic } });
  }
  const outcomes = await rpcBatch(calls);
  const messages = batchResult<GetHistoryResult>(outcomes[0], t('errors.chatHistoryRead', 'The Chat History Could Not Be Read')).messages;
  // A chat without a command menu is normal, and a failed lookup is no
  // worse than an empty one: the composer simply offers no menu and the
  // empty thread keeps its generic prompt.
  const commandsOutcome = commandsIndex === undefined ? undefined : outcomes[commandsIndex];
  const menu = commandsOutcome?.ok ? (commandsOutcome.result as GetBotCommandsResult) : null;
  const commentsOutcome = commentsIndex === undefined ? undefined : outcomes[commentsIndex];
  const pinnedOutcome = pinnedIndex === undefined ? undefined : outcomes[pinnedIndex];
  const latestOutcome = latestIndex === undefined ? undefined : outcomes[latestIndex];
  return {
    messages,
    latestMessage:
      latestOutcome === undefined || !latestOutcome.ok ? null : ((latestOutcome.result as GetHistoryResult).messages.at(-1) ?? null),
    commands: menu?.commands ?? [],
    description: menu?.description ?? null,
    comments: commentsOutcome?.ok ? (commentsOutcome.result as GetCommentsResult) : null,
    commentsError:
      commentsOutcome === undefined || commentsOutcome.ok
        ? null
        : (commentsOutcome.error ?? t('errors.commentsRead', 'The Comments Could Not Be Read')),
    pinned: pinnedOutcome?.ok ? ((pinnedOutcome.result as GetPinnedMessagesResult).messages[0] ?? null) : null,
  };
}

/**
Reads one page of a chat's pinned messages, newest first. The cursor is the
oldest message the page returned, so paging moves back through the pins.
*/
export const fetchPinnedMessages = (
  chatId: PeerId,
  options: { limit?: number; offsetId?: number; topicId?: number | null } = {},
): Promise<GetPinnedMessagesResult> => {
  const { topicId, ...rest } = options;
  return rpc('getPinnedMessages', {
    chatId,
    ...rest,
    // Only a named topic above General rides the call; General reads the
    // whole chat's pins, as the engine reads it.
    ...(topicId !== undefined && topicId !== null && topicId > 1 && { topicId }),
  });
};

/**
Pins a message in its chat, or unpins it. The answer is the state the engine
applied; the thread folds it rather than guessing ahead.
*/
export const setMessagePinned = (chatId: PeerId, messageId: number, pinned: boolean): Promise<SetMessagePinnedResult> =>
  rpc('setMessagePinned', { chatId, messageId, pinned });

export const fetchHistory = (
  chatId: PeerId,
  options: { limit?: number; offsetId?: number; offsetDate?: number; addOffset?: number; anchorId?: number; topicId?: number } = {},
): Promise<GetHistoryResult> => rpc('getHistory', { chatId, ...options });

export const sendMessage = (
  chatId: PeerId,
  text: string,
  replyTo?: number,
  randomId?: string,
  scheduleDate?: number,
  /**
  The open thread's forum topic; only a named topic above General rides the
  call, since General needs no addressing on the wire.
  */
  topicId?: number | null,
): Promise<SendMessageResult> =>
  rpc('sendMessage', {
    chatId,
    text,
    ...(topicId !== undefined && topicId !== null && topicId > 1 && { topicId }),
    ...(replyTo !== undefined && { replyTo }),
    ...(randomId !== undefined && { randomId }),
    ...(scheduleDate !== undefined && { scheduleDate }),
  });

/**
Replaces the text of one of the account's own messages. The answer is the
message as Telegram now holds it, `editDate` included, so the caller folds the
server truth rather than a guess.
*/
export const editMessage = (chatId: PeerId, messageId: number, text: string, scheduleDate?: number): Promise<EditMessageResult> =>
  rpc('editMessage', { chatId, messageId, text, ...(scheduleDate !== undefined && { scheduleDate }) });

/**
Reads the chat's scheduled queue. Like the pinned list, this is an on-demand
read: opening a thread does not pay for a queue the reader never opens.
*/
export const fetchScheduledMessages = (chatId: PeerId): Promise<GetScheduledMessagesResult> => rpc('getScheduledMessages', { chatId });

/**
Drops scheduled messages without sending them.
*/
export const deleteScheduledMessages = (chatId: PeerId, messageIds: readonly number[]): Promise<DeleteScheduledMessagesResult> =>
  rpc('deleteScheduledMessages', { chatId, messageIds: [...messageIds] });

/**
Sends scheduled messages ahead of their time. The answer carries the live
copies so the requesting tab can fold them without waiting for a raw update.
*/
export const sendScheduled = (chatId: PeerId, messageIds: readonly number[]): Promise<SendScheduledResult> =>
  rpc('sendScheduled', { chatId, messageIds: [...messageIds] });

/**
Forwards messages from their source chat into another chat. An album sends
its members as one batch; the engine returns the copies in the destination.
*/
export const forwardMessages = (
  chatId: PeerId,
  messageIds: number[],
  toChatId: PeerId,
  /**
  The destination forum topic (`1` is General, sent as chosen; the engine
  omits mtcute's `toThreadId` there). Absent forwards to the plain chat.
  */
  toTopicId?: number,
): Promise<ForwardMessagesResult> =>
  rpc('forwardMessages', { chatId, messageIds, toChatId, ...(toTopicId !== undefined && { toTopicId }) });

export const readHistory = (chatId: PeerId, maxId?: number, topicId?: number | null): Promise<unknown> =>
  rpc('readHistory', {
    chatId,
    ...(maxId !== undefined && { maxId }),
    ...(topicId !== undefined && topicId !== null && topicId > 1 && { topicId }),
  });

export const fetchComments = (
  chatId: PeerId,
  messageId: number,
  options: { limit?: number; offsetId?: number; offsetDate?: number } = {},
): Promise<GetCommentsResult> => rpc('getComments', { chatId, messageId, ...options });

export const sendComment = (
  chatId: PeerId,
  messageId: number,
  text: string,
  replyTo?: number,
  randomId?: string,
): Promise<SendCommentResult> =>
  rpc('sendComment', {
    chatId,
    messageId,
    text,
    ...(replyTo !== undefined && { replyTo }),
    ...(randomId !== undefined && { randomId }),
  });

/**
Sets (or, with `null`, removes) the current user's reaction on a message.
Custom emoji reactions are addressed by their decimal document id.
*/
export const sendReaction = (
  chatId: PeerId,
  messageId: number,
  reaction: { emoji?: string } | { customEmojiId: string } | null,
): Promise<SendReactionResult> =>
  rpc('sendReaction', {
    chatId,
    messageId,
    emoji: reaction && 'emoji' in reaction ? reaction.emoji : null,
    customEmojiId: reaction && 'customEmojiId' in reaction ? reaction.customEmojiId : null,
  });

/**
Casts (or, with `null`, retracts) a vote in a poll: the indexes name answers in
the order the message carries them. The engine resolves the indexes against
the live poll, so a stale message can never send a wrong option's bytes.
*/
export const sendVote = (chatId: PeerId, messageId: number, options: number[] | null): Promise<SendVoteResult> =>
  rpc('sendVote', { chatId, messageId, options });

/**
Deletes messages for both sides. The account's own messages are always
deletable, and another member's only with the chat's `delete_messages` right —
Telegram enforces it, and the SPA offers the action on the same rule.
*/
export const deleteMessages = (chatId: PeerId, messageIds: readonly number[]): Promise<DeleteMessagesResult> =>
  rpc('deleteMessages', { chatId, messageIds: [...messageIds] });

/**
Presses an inline callback button. The payload is the base64 string the
message's button carried; the bridge decodes it and forwards it unchanged.
*/
export const pressCallbackButton = (chatId: PeerId, messageId: number, data: string): Promise<PressCallbackButtonResult> =>
  rpc('pressCallbackButton', { chatId, messageId, data });

/**
Creates a poll or quiz from the composer's poll dialog. `commentTo` makes
it a comment on a channel post, with `replyTo` then naming a comment
inside the discussion thread. The answer is not optimistic: the caller
folds it once the bridge answers, like a scheduled send.
*/
export const sendPoll = (
  chatId: PeerId,
  draft: PollDraft,
  options: { replyTo?: number; commentTo?: number; topicId?: number | null } = {},
): Promise<SendPollResult> =>
  rpc('sendPoll', {
    chatId,
    question: draft.question,
    answers: draft.answers,
    ...(draft.multiple !== undefined && { multiple: draft.multiple }),
    ...(draft.quiz !== undefined && { quiz: draft.quiz }),
    ...(draft.correctIndex !== undefined && { correctIndex: draft.correctIndex }),
    ...(draft.solution !== undefined && { solution: draft.solution }),
    ...(draft.randomId !== undefined && { randomId: draft.randomId }),
    ...(options.topicId !== undefined && options.topicId !== null && options.topicId > 1 && { topicId: options.topicId }),
    ...(options.replyTo !== undefined && { replyTo: options.replyTo }),
    ...(options.commentTo !== undefined && { commentTo: options.commentTo }),
  });

/**
Re-reads a poll the bridge could only announce (a short update): the answer is
the same DTO `sendVote` returns, so the caller folds it in the same way.
*/
export const fetchPollResults = (chatId: PeerId, messageId: number): Promise<GetPollResultsResult> =>
  rpc('getPollResults', { chatId, messageId });
