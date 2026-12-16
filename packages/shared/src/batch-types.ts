/**
The `batch` meta-method's contract, split from `rpc-types.ts` so that
module stays under the god-file cap. `rpc-types.ts` re-exports it, so a
caller importing `BatchableRpcMethod` from the shared barrel sees one
contract.
*/

import type { EngineErrorCode } from './errors';

/**
The methods a `batch` call may carry.

Deliberately the read-only half of the bridge's method union: a batch runs
its calls concurrently, so a write in it would have no defined completion
order, and Telegram's own ordering guarantees matter more than the round
trip saved. `readHistory` is excluded for the same reason it stays a
single call — it mutates the account's read watermark. `setArchived` is
excluded because it moves a chat between the chat list and the archive,
`setPinned` because it changes the dialog's pinned block, `setMuted`
because it changes the dialog's notification state, `setUnreadMarked`
because it changes the dialog's unread badge, `setAutoDelete` because it
changes the chat's history TTL, `setMessagePinned` because it changes
which message a chat holds pinned, the profile writes because they change
what the account or a chat is called and shown as, and `setBlocked`
because it changes whether the other party can reach the account at all,
and `setChatMemberRole`, `setChatMemberRestricted`, `setChatMemberBanned`
and `kickChatMember` change who may do what in a chat (or whether they are
in it at all), and `sendPoll` creates a message. `leaveChat` removes a
chat from the account altogether, as does `deleteChat` (a private chat's
history) and its optional follow-up `blockUser`. `saveDraft` writes the
account's draft — a debounced typing save has no defined place in a
concurrent batch. `getTopics` is a plain topic-list read, so it stays
whitelisted beside the member read. `getAuthorizations` is likewise a
plain read — it touches no account state — while
`terminateAuthorization` ends a session and
`resetOtherAuthorizations` ends every session but this one, so both
writes stay out. `getPrivacy` is likewise a plain read — it touches no
account state — so it stays whitelisted, while `setPrivacy` rewrites a
privacy rule and stays out like every other write. `getStories` and
`getPeerStories` are likewise plain story reads: they touch no account
state, so both stay whitelisted.
`markStoriesRead` is the exception in that family: it mutates the peer's
read watermark, so it stays out like `readHistory`.
*/
export type BatchableRpcMethod =
  | 'getMe'
  | 'getDialogs'
  | 'getHistory'
  | 'getPinnedMessages'
  | 'getScheduledMessages'
  | 'getDrafts'
  | 'searchMessages'
  | 'searchGlobal'
  | 'getPollResults'
  | 'getComments'
  | 'getBotCommands'
  | 'getProfile'
  | 'getChatMembers'
  | 'getTopics'
  | 'getStories'
  | 'getPeerStories'
  | 'getChatInviteLinks'
  | 'getChatJoinRequests'
  | 'getAuthorizations'
  | 'getPrivacy'
  | 'searchContacts'
  | 'getStickerLibrary'
  | 'getStickerSet'
  | 'resolveChat'
  | 'resolveInvite';

/**
One call inside a `batch`.
*/
export interface RpcBatchCall {
  method: BatchableRpcMethod;
  params?: Record<string, unknown>;
}

/**
The outcome of one call inside a `batch`.

A failed call is reported on its own, so one broken read (a post without a
comments section) never takes the reads beside it down with it.
*/
export interface RpcBatchOutcome {
  ok: boolean;
  /**
  The call's result, when it succeeded.
  */
  result?: unknown;
  /**
  The failure's message, when it failed.
  */
  error?: string;
  /**
  The bridge code the failure maps to (`not_found`, `conflict`, …), so the
  caller can tell a chat Telegram no longer offers from a failed read without
  matching on prose.
  */
  code?: EngineErrorCode;
}
