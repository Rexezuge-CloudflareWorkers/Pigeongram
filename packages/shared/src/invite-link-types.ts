/**
The chat invite-link half of the RPC contract, split from `rpc-types.ts` so
that module stays under the god-file cap: reading the account's own invite
links for a group or channel it administers, and creating, revoking and
regenerating them. Split out like `member-types.ts`; `rpc-types.ts`
re-exports it, so the method union and its shapes still come from one place.

Only the account's own links cross the bridge: Telegram answers a
non-creator administrator's links list with their own links alone, and a
link another administrator created arrives censored (`link` ending in
`...`), which the mapper flags through `isMine` rather than offering as
copyable. The primary link is the permanent one every administrator holds;
revoking it makes Telegram mint a replacement instead.
*/

import type { PeerId } from './types';

/**
One invite link as the bridge carries it. Times are unix milliseconds UTC,
the bridge's clock everywhere else; a permanent link's expiry is null.
*/
export interface ChatInviteLinkDto {
  /**
  The join address. A link created by another administrator is censored by
  Telegram itself (its tail is `...`), so it names no usable join path.
  */
  link: string;
  /**
  Whether this is the chat's permanent (primary) link.
  */
  isPrimary: boolean;
  /**
  Whether the account created this link. Only the account's own links are
  copied or revoked in the dialog; a censored link is neither.
  */
  isMine: boolean;
  /**
  The marked id of the administrator who created the link, or null when
  Telegram did not name one.
  */
  creatorId: PeerId | null;
  /**
  When the link was created, in unix milliseconds.
  */
  createdAt: number;
  /**
  When the link stops working, in unix milliseconds; null when it never
  expires (the primary link, or one created without a term).
  */
  expiresAt: number | null;
  /**
  The most joins this link admits, or null for no cap.
  */
  usageLimit: number | null;
  /**
  How many members joined through this link so far.
  */
  usage: number;
  /**
  Whether a join through this link waits for an administrator's approval.
  */
  approvalNeeded: boolean;
  /**
  How many join requests through this link await approval. The count rides
  the link; acting on the requests is not part of this surface.
  */
  pendingApprovals: number;
  /**
  Whether Telegram already revoked the link. Revoked links are not listed,
  so this is false on every row the dialog paints; it stays on the shape
  because a revoke write answers with the link as Telegram now holds it.
  */
  revoked: boolean;
}

/**
Reads the account's own invite links for a chat: the primary link first,
then the additional ones it created. A read, so it may ride a batch — but
only where the account may manage invite links, which the engine checks
before Telegram is touched.
*/
export interface GetChatInviteLinksParams {
  chatId: PeerId;
}

export interface GetChatInviteLinksResult {
  links: ChatInviteLinkDto[];
}

/**
Creates an additional invite link. A write, so it stays out of a batch.
Every field is optional: absent expiry is permanent, absent usage limit
is uncapped, and approval is not required.
*/
export interface CreateChatInviteLinkParams {
  chatId: PeerId;
  /**
  When the link stops working, in unix milliseconds UTC. Absent or null
  creates a link that never expires.
  */
  expiresAt?: number | null;
  /**
  The most joins this link admits, 1..99999. Absent or null is uncapped.
  */
  usageLimit?: number | null;
  /**
  Whether a join through this link waits for an administrator's approval.
  Absent reads as false.
  */
  approvalNeeded?: boolean;
}

export interface CreateChatInviteLinkResult {
  chatId: PeerId;
  link: ChatInviteLinkDto;
}

/**
Revokes an invite link by its full address. A write. Censored links are
refused at the bridge: they name no link Telegram could revoke.
*/
export interface RevokeChatInviteLinkParams {
  chatId: PeerId;
  link: string;
}

export interface RevokeChatInviteLinkResult {
  chatId: PeerId;
  /**
  The link as Telegram now holds it: the revoked link itself, or — when
  the revoked link was the primary — the replacement Telegram minted.
  */
  link: ChatInviteLinkDto;
  /**
  Whether the revoked link was the primary one, so `link` is its
  replacement rather than the revoked link.
  */
  primaryReplaced: boolean;
}

/**
Regenerates the primary invite link: the current primary stops working and
Telegram mints a new one in its place. A write.
*/
export interface RegenerateChatInviteLinkParams {
  chatId: PeerId;
}

export interface RegenerateChatInviteLinkResult {
  chatId: PeerId;
  link: ChatInviteLinkDto;
}
