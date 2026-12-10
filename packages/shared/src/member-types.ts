/**
The chat-member half of the RPC contract, split from `rpc-types.ts` so the
contract module stays under the god-file cap. `rpc-types.ts` re-exports it,
so the method union and its parameters and results still come from one place.

A member is a peer twice over: the chat summary the rest of the client
already renders (`ChatDto` — title, handle, photo token, presence) plus what
only the participant list knows — the member's role, custom title (rank),
join date, and, for an administrator or a restricted member, the rights that
say what they may do in the chat.
*/

import type { ChatDto, PeerId } from './types';

/**
One participant's standing in a group or channel, as the bridge carries it.
`left` never lists: a member who has gone is not a member to show.
*/
export type ChatMemberRole = 'creator' | 'admin' | 'member' | 'restricted' | 'banned';

/**
An administrator's rights — the subset the promote dialog offers, named in
the client's own words. Every field is the plain permission ("may delete
messages"), never Telegram's inverted banned-rights spelling.
*/
export interface ChatAdminRightsDto {
  /**
  May change the chat's title, photo and description.
  */
  changeInfo: boolean;
  /**
  May delete other people's messages.
  */
  deleteMessages: boolean;
  /**
  May pin messages.
  */
  pinMessages: boolean;
  /**
  May ban and restrict other members.
  */
  banUsers: boolean;
  /**
  May promote other members to administrators.
  */
  addAdmins: boolean;
  /**
  Posts as the chat itself, hiding the member's name.
  */
  anonymous: boolean;
}

/**
What a restricted member may still do — the readable half of Telegram's
banned rights, which name what is *forbidden* instead. The engine inverts
these onto the raw rights at the bridge; a field left allowed here is a
permission, checked on the wire.
*/
export interface ChatMemberPermissionsDto {
  /**
  May send text messages.
  */
  sendMessages: boolean;
  /**
  May send media messages.
  */
  sendMedia: boolean;
  /**
  May send stickers and GIFs.
  */
  sendStickers: boolean;
  /**
  May send polls.
  */
  sendPolls: boolean;
  /**
  May embed links in messages.
  */
  embedLinks: boolean;
  /**
  May change the chat's title, photo and description.
  */
  changeInfo: boolean;
  /**
  May invite other users to the chat.
  */
  inviteUsers: boolean;
  /**
  May pin messages.
  */
  pinMessages: boolean;
  /**
  May react to messages.
  */
  sendReactions: boolean;
}

/**
One row of a chat's participant list: the member as a chat summary, and
what the list alone knows about them.
*/
export interface ChatMemberDto {
  /**
  The member as the chat list would describe them — a user or a bot, with
  presence where Telegram carries it. Opening the row opens this peer.
  */
  peer: ChatDto;
  /**
  The member's standing in the chat.
  */
  role: ChatMemberRole;
  /**
  The custom title (rank) an administrator gave them, or null.
  */
  rank: string | null;
  /**
  When they joined, in unix milliseconds, or null when Telegram did not say.
  */
  joinedAt: number | null;
  /**
  Their administrator rights, when they are an administrator. Null for
  everyone else: a creator's rights are not editable, and a plain member
  has none.
  */
  adminRights: ChatAdminRightsDto | null;
  /**
  What a restricted or banned member may still do, when Telegram carries
  restrictions for them. Null for an unrestricted member.
  */
  permissions: ChatMemberPermissionsDto | null;
}

/**
Which slice of the participant list a read asks for — Telegram's own
participant filters, narrowed to the ones the picker offers.
*/
export type ChatMemberFilter = 'recent' | 'all' | 'admins' | 'banned' | 'restricted';

/**
Reads one page of a chat's participants. A read, so it may ride a batch.
Telegram returns at most 200 participants per call regardless of the limit
asked for, which the engine carries into its clamp.
*/
export interface GetChatMembersParams {
  chatId: PeerId;
  /**
  Telegram-side name/handle search; absent reads the unfiltered page.
  */
  query?: string;
  /**
  Which slice to read; absent reads the recently-active order.
  */
  filter?: ChatMemberFilter;
  /**
  Zero-based offset into the filtered list.
  */
  offset?: number;
  /**
  Page size, 1..200; the engine clamps and defaults it.
  */
  limit?: number;
}

/**
One page of participants, the full filtered count, and the offset the next
page starts at (absent when the list is exhausted).
*/
export interface GetChatMembersResult {
  members: ChatMemberDto[];
  total: number;
  nextOffset?: number;
}

/**
Promotes a member to administrator with the given rights, or demotes an
administrator back to a plain member. A write, so it stays out of a batch.
The `chatMember` flag marks the answer for the echo builder, exactly like
`autoDelete` on the timer write.
*/
export interface SetChatMemberRoleParams {
  chatId: PeerId;
  userId: PeerId;
  /**
  True promotes, false demotes.
  */
  admin: boolean;
  /**
  The rights a promotion grants. Absent (and on a demotion, ignored) uses
  the engine's defaults: delete and pin, nothing more.
  */
  rights?: ChatAdminRightsDto;
  /**
  The custom title to set with the change, at most 16 characters; `''`
  clears it. Absent leaves Telegram's rank handling to the call.
  */
  rank?: string;
}

/**
Answers a role write with the member as Telegram now holds them — read
back after the write, so the echo other tabs fold is the server's state,
not the request's claim. Null when the member no longer reads back (a
demoted member of a chat the account can no longer address, say).
*/
export interface SetChatMemberRoleResult {
  chatId: PeerId;
  userId: PeerId;
  member: ChatMemberDto | null;
  chatMember: true;
}

/**
Restricts a member to the given permissions, or lifts every restriction.
A write, so it stays out of a batch.
*/
export interface SetChatMemberRestrictedParams {
  chatId: PeerId;
  userId: PeerId;
  /**
  True restricts with `permissions`; false lifts all restrictions.
  */
  restricted: boolean;
  /**
  What the member may still do while restricted. Absent means the engine's
  default restriction: text muted, everything else allowed.
  */
  permissions?: ChatMemberPermissionsDto;
}

/**
The member write's answer, as {@link SetChatMemberRoleResult}.
*/
export type SetChatMemberRestrictedResult = SetChatMemberRoleResult;

/**
Bans a member — they leave and cannot rejoin until unbanned — or lifts a
ban, which does not re-add them. A write, so it stays out of a batch.
Removing a member without the permanent bar is `kickChatMember`.
*/
export interface SetChatMemberBannedParams {
  chatId: PeerId;
  userId: PeerId;
  banned: boolean;
}

/**
The member write's answer, as {@link SetChatMemberRoleResult}.
*/
export type SetChatMemberBannedResult = SetChatMemberRoleResult;

/**
Removes a member from the chat: Telegram's kick, a ban immediately lifted,
so they may rejoin through the front door. Only meaningful for a member
who is in; a banned member is unbanned with `setChatMemberBanned`.
*/
export interface KickChatMemberParams {
  chatId: PeerId;
  userId: PeerId;
}

/**
The member write's answer, as {@link SetChatMemberRoleResult}.
*/
export type KickChatMemberResult = SetChatMemberRoleResult;
