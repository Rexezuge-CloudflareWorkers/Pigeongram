import type { ChatMember } from '@mtcute/core';
import type { tl } from '@mtcute/core';
import type { ChatAdminRightsDto, ChatMemberPermissionsDto } from '../rpc-types';
import { EngineError } from './errors';
import { optionalBoolean } from './params';

/**
The rights half of the member bridge: what an administrator may do and what
a restricted member may still do, translated both ways at the bridge.

Rights travel in the client's own words — `ChatAdminRightsDto` names what an
administrator may do, `ChatMemberPermissionsDto` what a restricted member
may still do. Telegram's banned rights are the inverse spelling, inverted
here and nowhere else, with the coarser permissions fanned out over the
per-subtype flags Telegram spells separately. Split from `members.ts` so
both stay under the god-file cap; `members.ts` owns the reads, the writes
and the gate, this module owns the shapes they carry.
*/

/**
The rights a promotion grants when the caller names none: delete and pin,
the conservative pair Telegram's own clients start from.
*/
const DEFAULT_ADMIN_RIGHTS: ChatAdminRightsDto = {
  changeInfo: false,
  deleteMessages: true,
  pinMessages: true,
  banUsers: false,
  addAdmins: false,
  anonymous: false,
};
/**
Every administrator right off: the demotion's rights.
*/
export const NO_ADMIN_RIGHTS: ChatAdminRightsDto = {
  changeInfo: false,
  deleteMessages: false,
  pinMessages: false,
  banUsers: false,
  addAdmins: false,
  anonymous: false,
};
/**
What a restriction leaves when the caller names no permissions: text
muted, everything else allowed — the mute every client starts from.
*/
const DEFAULT_RESTRICTIONS: ChatMemberPermissionsDto = {
  sendMessages: false,
  sendMedia: true,
  sendStickers: true,
  sendPolls: true,
  embedLinks: true,
  changeInfo: true,
  inviteUsers: true,
  pinMessages: true,
  sendReactions: true,
};
/**
An administrator's raw rights as the bridge's DTO; absent flags read false,
which is what Telegram does with a flag it did not send.
*/
export function adminRightsOf(rights: tl.RawChatAdminRights | null): ChatAdminRightsDto | null {
  if (rights === null) return null;
  return {
    changeInfo: rights.changeInfo === true,
    deleteMessages: rights.deleteMessages === true,
    pinMessages: rights.pinMessages === true,
    banUsers: rights.banUsers === true,
    addAdmins: rights.addAdmins === true,
    anonymous: rights.anonymous === true,
  };
}
/**
A restricted member's remaining permissions, inverted from Telegram's
banned-rights spelling; null when the member carries no restrictions.
*/
export function permissionsOf(member: ChatMember): ChatMemberPermissionsDto | null {
  const restrictions = member.restrictions;
  if (restrictions === null) return null;
  return {
    sendMessages: restrictions.canSendMessages,
    sendMedia: restrictions.canSendMedia,
    sendStickers: restrictions.canSendStickers,
    sendPolls: restrictions.canSendPolls,
    embedLinks: restrictions.canAddWebPreviews,
    changeInfo: restrictions.canChangeInfo,
    inviteUsers: restrictions.canInviteUsers,
    pinMessages: restrictions.canPinMessages,
    sendReactions: restrictions.canSendReactions,
  };
}
/**
The promotion's rights off the wire: a record whose known flags are
booleans, absent flags false. Absent altogether means the defaults.
*/
export function readAdminRights(value: unknown): ChatAdminRightsDto {
  if (value === undefined || value === null) return { ...DEFAULT_ADMIN_RIGHTS };
  if (typeof value !== 'object' || Array.isArray(value)) throw new EngineError('Expected admin rights', 400);
  const record = value as Record<string, unknown>;
  return {
    changeInfo: optionalBoolean(record.changeInfo, 'changeInfo') ?? false,
    deleteMessages: optionalBoolean(record.deleteMessages, 'deleteMessages') ?? false,
    pinMessages: optionalBoolean(record.pinMessages, 'pinMessages') ?? false,
    banUsers: optionalBoolean(record.banUsers, 'banUsers') ?? false,
    addAdmins: optionalBoolean(record.addAdmins, 'addAdmins') ?? false,
    anonymous: optionalBoolean(record.anonymous, 'anonymous') ?? false,
  };
}
/**
The restriction's permissions off the wire, same shape as the rights read;
absent field names fall back to the default restriction's values rather
than silently allowing everything the caller did not mention.
*/
export function readPermissions(value: unknown): ChatMemberPermissionsDto {
  if (value === undefined || value === null) return { ...DEFAULT_RESTRICTIONS };
  if (typeof value !== 'object' || Array.isArray(value)) throw new EngineError('Expected member permissions', 400);
  const record = value as Record<string, unknown>;
  const fallback = DEFAULT_RESTRICTIONS;
  return {
    sendMessages: optionalBoolean(record.sendMessages, 'sendMessages') ?? fallback.sendMessages,
    sendMedia: optionalBoolean(record.sendMedia, 'sendMedia') ?? fallback.sendMedia,
    sendStickers: optionalBoolean(record.sendStickers, 'sendStickers') ?? fallback.sendStickers,
    sendPolls: optionalBoolean(record.sendPolls, 'sendPolls') ?? fallback.sendPolls,
    embedLinks: optionalBoolean(record.embedLinks, 'embedLinks') ?? fallback.embedLinks,
    changeInfo: optionalBoolean(record.changeInfo, 'changeInfo') ?? fallback.changeInfo,
    inviteUsers: optionalBoolean(record.inviteUsers, 'inviteUsers') ?? fallback.inviteUsers,
    pinMessages: optionalBoolean(record.pinMessages, 'pinMessages') ?? fallback.pinMessages,
    sendReactions: optionalBoolean(record.sendReactions, 'sendReactions') ?? fallback.sendReactions,
  };
}
/**
The DTO's rights as the raw admin-rights record the call carries.
*/
export function rawAdminRights(rights: ChatAdminRightsDto): Omit<tl.RawChatAdminRights, '_'> {
  return { ...rights };
}
/**
The permissions as Telegram's banned rights: each allowed permission is
the absence of its ban, and the coarser permissions fan out over the
per-subtype flags Telegram spells separately.
*/
export function rawBannedRights(permissions: ChatMemberPermissionsDto): Omit<tl.RawChatBannedRights, '_' | 'untilDate'> {
  const media = !permissions.sendMedia;
  return {
    viewMessages: false,
    sendMessages: !permissions.sendMessages,
    sendMedia: media,
    sendStickers: !permissions.sendStickers,
    sendGifs: !permissions.sendStickers,
    sendGames: media,
    sendInline: media,
    embedLinks: !permissions.embedLinks,
    sendPolls: !permissions.sendPolls,
    changeInfo: !permissions.changeInfo,
    inviteUsers: !permissions.inviteUsers,
    pinMessages: !permissions.pinMessages,
    manageTopics: false,
    sendPhotos: media,
    sendVideos: media,
    sendRoundvideos: media,
    sendAudios: media,
    sendVoices: media,
    sendDocs: media,
    sendPlain: !permissions.sendMessages,
    editRank: false,
    sendReactions: !permissions.sendReactions,
    manageLinkedPeers: false,
  };
}
