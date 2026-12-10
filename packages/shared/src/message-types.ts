/**
The message-write half of the JSON contract: the params and results of the
calls that change a chat's contents.

Split from `rpc-types.ts` to stay under the god-file cap, and because a
write's shape is read beside the engine entry that runs it
(`session/rpc-messages.ts`) rather than the read half's. Re-exported from
`rpc-types.ts`, so the one copy stays reachable through the same import.
*/

import type { MessageDto, MessagePollDto, PeerId } from './types';

export interface SendMessageParams {
  chatId: PeerId;
  text: string;
  /**
  The forum topic to send into (`1` is General, which needs no addressing:
  the engine passes a topic only above General). Composes with `replyTo`: a
  reply inside a named topic carries both, so the wire names the message and
  its topic.
  */
  topicId?: number;
  /**
  Id of the message to reply to, in the same chat.
  */
  replyTo?: number;
  /**
  Client-chosen Telegram `random_id` as a positive decimal 64-bit integer.
  A retry reuses it so an accepted send is not duplicated.
  */
  randomId?: string;
  /**
  Unix milliseconds in UTC at which Telegram should send the message instead
  of sending it now. The engine refuses a time that has passed or lies beyond
  its scheduling horizon. A retry reuses the same `randomId` with the same
  time, so a request Telegram already accepted cannot send twice.
  */
  scheduleDate?: number;
}

/**
Replaces the text of one of the account's own messages.

Telegram allows an edit of a text message at any age, but not of a service
message, and it refuses an edit that changes nothing (`MESSAGE_NOT_MODIFIED`,
mapped to `409 conflict`). The bridge offers the text half only for now: a
media caption, a poll and a link preview's edit are separate slices.
*/
export interface EditMessageParams {
  chatId: PeerId;
  /**
  Id of the message to edit, in that chat.
  */
  messageId: number;
  /**
  The message's new text. Telegram rejects a blank edit, so it must be
  non-empty.
  */
  text: string;
  /**
  For an edit of a scheduled message, the new send time in unix milliseconds.
  Omitting it keeps the message's current slot.
  */
  scheduleDate?: number;
}

export interface EditMessageResult {
  /**
  The message as Telegram now holds it, `editDate` included.
  */
  message: MessageDto;
  /**
  Whether the message belongs to the account's scheduled queue. The engine sets
  it so other tabs can tell a scheduled write from an ordinary one.
  */
  scheduled?: boolean;
}

/**
Reads one page of a chat's scheduled messages, newest first by send time.
*/
export interface GetScheduledMessagesParams {
  chatId: PeerId;
}

export interface GetScheduledMessagesResult {
  messages: MessageDto[];
}

/**
Removes scheduled messages without sending them.
*/
export interface DeleteScheduledMessagesParams {
  chatId: PeerId;
  messageIds: number[];
}

export interface DeleteScheduledMessagesResult {
  chatId: PeerId;
  messageIds: number[];
}

/**
Sends scheduled messages now. The answer carries the live copies Telegram made.
*/
export interface SendScheduledParams {
  chatId: PeerId;
  messageIds: number[];
}

export interface SendScheduledResult {
  chatId: PeerId;
  messageIds: number[];
  messages: MessageDto[];
}

/**
Reads one page of a chat's pinned messages, newest first.

Telegram's own pinned list is a search with the pinned filter, so the read is
the same one the in-chat search uses; the page's cursor is the oldest message
it returned.
*/
export interface GetPinnedMessagesParams {
  chatId: PeerId;
  /**
  The forum topic whose pins to read (`1` is General). The engine filters by
  thread only above General, so `1` and an absent topic both read the whole
  chat's pins.
  */
  topicId?: number;
  limit?: number;
  /**
  Pagination cursor: return pinned messages older than this message id.
  */
  offsetId?: number;
}

export interface GetPinnedMessagesResult {
  /**
  The page's messages, newest first (Telegram's order for a search).
  */
  messages: MessageDto[];
  /**
  The cursor for the next older page, when one exists.
  */
  nextOffsetId?: number;
}

/**
Pins one message in its chat, or unpins it.

The menu opens for the account's own message or, where the chat allows it,
for someone else's; the engine and Telegram are the backstop for the right.
*/
export interface SetMessagePinnedParams {
  chatId: PeerId;
  messageId: number;
  /**
  `true` pins the message, `false` unpins it.
  */
  pinned: boolean;
}

export interface SetMessagePinnedResult {
  chatId: PeerId;
  messageId: number;
  pinned: boolean;
}

export interface ForwardMessagesParams {
  /**
  The source chat the messages belong to.
  */
  chatId: PeerId;
  /**
  The destination chat; the account must be allowed to post there.
  */
  toChatId: PeerId;
  /**
  The destination forum topic (`1` is General). The engine passes mtcute's
  `toThreadId` only above General, so General and a plain chat omit it.
  */
  toTopicId?: number;
  /**
  Ids of the messages to forward, in the source chat. An album forwards as
  its members; Telegram caps a forward at 100 messages.
  */
  messageIds: number[];
}

/**
Deletes messages for both sides.

Telegram's `revoke` is always on: a "delete for me" is session-scoped on
Telegram's side, so a message deleted that way would come back if this
engine's session were ever re-created. The bridge does not offer it.
*/
export interface DeleteMessagesParams {
  chatId: PeerId;
  /**
  Ids of the messages to delete, in that chat. An album goes as its members;
  Telegram caps a delete at 100 messages.
  */
  messageIds: number[];
}

export interface ReadHistoryParams {
  chatId: PeerId;
  /**
  Read only up to this message id; omitted reads the whole history. The SPA
  passes what the user actually scrolled through.
  */
  maxId?: number;
  /**
  The forum topic being read (`1` is General). Above General, `maxId` is
  required: the mark-everything form must never fire from a topic view, so
  the engine refuses a topic read at its own gate.
  */
  topicId?: number;
}

export interface SendReactionParams {
  chatId: PeerId;
  messageId: number;
  /**
  Unicode emoji to set, e.g. `👍`. Mutually exclusive with `customEmojiId`.
  */
  emoji?: string | null;
  /**
  Decimal document id of a custom emoji to set.
  */
  customEmojiId?: string | null;
}

export interface SendVoteParams {
  chatId: PeerId;
  messageId: number;
  /**
  Indexes of the selected answers, in the order the message carries them;
  `null`/omitted retracts the current vote. Telegram caps a poll at ten
  answers, which is also what the bridge accepts.
  */
  options?: number[] | null;
}

export interface PressCallbackButtonParams {
  chatId: PeerId;
  messageId: number;
  /**
  Base64 of the button's callback payload, exactly as `MessageButtonDto.data`
  carried it.
  */
  data: string;
}

export interface GetPollResultsParams {
  chatId: PeerId;
  messageId: number;
}

export interface SendMessageResult {
  message: MessageDto;
  /**
  Whether this is a queued message rather than one sent now.
  */
  scheduled?: boolean;
}

export interface ForwardMessagesResult {
  /**
  The forwarded copies, as Telegram returned them in the destination chat.
  */
  messages: MessageDto[];
}

export interface DeleteMessagesResult {
  /**
  The chat the messages were deleted from.
  */
  chatId: PeerId;
  /**
  The ids Telegram accepted.
  */
  messageIds: number[];
}

export interface SendReactionResult {
  /**
  The reacted message, when Telegram returned it; `null` otherwise.
  */
  message: MessageDto | null;
}

export interface SendVoteResult {
  /**
  The poll as Telegram answered the vote: the caller's selection plus the
  counts that were visible to this account.
  */
  poll: MessagePollDto;
}

export interface PressCallbackButtonResult {
  /**
  The text the bot answered with, for a toast or alarm; null when it answered
  silently.
  */
  text: string | null;
  /**
  Whether Telegram asked for a blocking alert instead of a toast.
  */
  alert: boolean;
  /**
  A URL the bot asked the client to open, or null.
  */
  url: string | null;
}

export interface GetPollResultsResult {
  poll: MessagePollDto;
}

/**
Creates a poll (or a quiz) in a chat the account can post to.

A user account cannot send a poll to a private chat — Telegram answers
`MEDIA_INVALID` — so the SPA offers creation only in groups and channels;
the refusal still maps through the boundary when it happens anyway. A quiz
names the one correct answer (`correctIndex`, zero-based into `answers`)
and may carry the explanation shown after voting (`solution`).

`commentTo` turns the send into a comment on a channel post, exactly as it
does for uploads: `chatId` is then the channel, `commentTo` the post, and
`replyTo` a comment inside the discussion thread.
*/
/**
The poll form itself, before a caller says where it lands: what the
creation dialog collects and what the send carries besides the chat. The
composer hands this shape to whichever surface owns the chat.
*/
export interface PollDraft {
  /**
  The poll's question, 1–255 characters.
  */
  question: string;
  /**
  The answer texts, oldest choice first: 2–10 entries of 1–100 characters.
  */
  answers: string[];
  /**
  Whether several answers may be chosen at once. Always off for a quiz.
  */
  multiple?: boolean;
  /**
  Whether this is a quiz with one correct answer instead of a plain poll.
  */
  quiz?: boolean;
  /**
  Quiz only: the zero-based index of the correct answer.
  */
  correctIndex?: number;
  /**
  Quiz only: the explanation shown to a voter who answered, at most 200
  characters.
  */
  solution?: string;
  /**
  Client-chosen Telegram `random_id`, reused by a retry so an accepted poll
  is not created twice.
  */
  randomId?: string;
}

export interface SendPollParams extends PollDraft {
  chatId: PeerId;
  /**
  The forum topic to create the poll in (`1` is General). Ignored on the
  `commentTo` path, where the discussion group is the destination.
  */
  topicId?: number;
  /**
  Id of the message to reply to: in `chatId`, or a comment inside the
  discussion thread when `commentTo` is set.
  */
  replyTo?: number;
  /**
  Id of the channel post this poll comments on.
  */
  commentTo?: number;
}

export interface SendPollResult {
  /**
  The poll message as Telegram returned it.
  */
  message: MessageDto;
}
