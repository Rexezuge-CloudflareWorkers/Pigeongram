import type { Chat, ChatMember } from '@mtcute/core';
import type { tl } from '@mtcute/core';
import type { TelegramClient } from '@mtcute/core/client.js';
import type {
  ChatAdminRightsDto,
  ChatMemberDto,
  ChatMemberFilter,
  ChatMemberPermissionsDto,
  GetChatMembersResult,
  KickChatMemberResult,
  SetChatMemberBannedResult,
  SetChatMemberRestrictedResult,
  SetChatMemberRoleResult,
} from '../rpc-types';
import { canManageMembers, toChatDto } from './dto-chat';
import { EngineError } from './errors';
import { clampInt, optionalBoolean, optionalInt, requirePeerId } from './params';
import { log } from './log';

/**
The participant-list half of the bridge: who is in a group or channel, and
what an administrator may change about them.

The read is a page of Telegram's participant list, mapped onto the chat
summaries the rest of the client already renders plus the role the list
alone knows. Telegram answers at most 200 participants per call whatever
limit is asked for, so the bridge clamps to that instead of discovering it.

The writes re-check the account's standing server-side before Telegram is
touched: the resolved chat must say the account may manage members
(`canManageMembers`, the same matrix `ChatDto.canManageMembers` gates the
SPA on), and anything else is a 403 here rather than a Telegram refusal
after the fact. Each write answers with the member read back, because the
echo other tabs fold should carry the server's state, not the request's
claim — and the read-back degrades to `member: null` when the member no
longer reads (kicked, or gone from view).

Rights travel in the client's own words both ways: `ChatAdminRightsDto`
names what an administrator may do, `ChatMemberPermissionsDto` what a
restricted member may still do. Telegram's banned rights are the inverse
spelling, inverted here at the bridge and nowhere else.
*/

/**
The participant filters the bridge accepts, Telegram's own names.
*/
const MEMBER_FILTERS: ReadonlySet<string> = new Set(['recent', 'all', 'admins', 'banned', 'restricted']);

/**
A member search query is Telegram's own search box; the bridge caps it.
*/
const QUERY_MAX = 256;

/**
Telegram's participant page cap, whatever limit the caller asks for.
*/
const MEMBER_LIMIT_MAX = 200;
const MEMBER_LIMIT_DEFAULT = 100;

/**
The custom title (rank) Telegram allows, in characters.
*/
const RANK_MAX = 16;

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
const NO_ADMIN_RIGHTS: ChatAdminRightsDto = {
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
One participant as the bridge carries it, or null when there is nothing to
carry: a member who has left, or a deleted account (a row nobody can open,
dropped exactly as the contacts picker drops it).
*/
export function toChatMemberDto(member: ChatMember): ChatMemberDto | null {
  if (member.status === 'left') return null;
  const user = member.user;
  if (user.isDeleted) return null;
  return {
    peer: toChatDto(user),
    role: member.status,
    rank: member.title,
    joinedAt: member.joinedDate?.getTime() ?? null,
    adminRights: member.status === 'admin' ? adminRightsOf(member.permissions) : null,
    permissions: permissionsOf(member),
  };
}

/**
An administrator's raw rights as the bridge's DTO; absent flags read false,
which is what Telegram does with a flag it did not send.
*/
function adminRightsOf(rights: tl.RawChatAdminRights | null): ChatAdminRightsDto | null {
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
function permissionsOf(member: ChatMember): ChatMemberPermissionsDto | null {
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
Reads one page of a chat's participants. The peer is healed by the
dispatcher's retry like every peer-addressed call; a chat Telegram no
longer offers answers through the refusal mapping at the boundary.
*/
export async function readChatMembers(client: TelegramClient, params: Record<string, unknown>): Promise<GetChatMembersResult> {
  const chatId = requirePeerId(params.chatId);
  const query = readQuery(params.query);
  const filter = readFilter(params.filter);
  const offset = optionalInt(params.offset) ?? 0;
  const limit = clampInt(params.limit, 1, MEMBER_LIMIT_MAX, MEMBER_LIMIT_DEFAULT);
  const page = await client.getChatMembers(chatId, { query, type: filter, offset, limit });
  const members = page.map(toChatMemberDto).filter((member): member is ChatMemberDto => member !== null);
  const nextOffset = offset + page.length < page.total ? offset + page.length : undefined;
  return { members, total: page.total, ...(nextOffset !== undefined && { nextOffset }) };
}

/**
Promotes or demotes a member, then reads them back for the answer.
*/
export async function setChatMemberRole(client: TelegramClient, params: Record<string, unknown>): Promise<SetChatMemberRoleResult> {
  const { chatId, userId } = await requireManageableMember(client, params);
  const admin = params.admin === true;
  const rights = admin ? readAdminRights(params.rights) : NO_ADMIN_RIGHTS;
  const rank = readRank(params.rank);
  log.info('chat_member.role', { chatId, userId, admin });
  await client.editAdminRights({
    chatId,
    userId,
    rights: rawAdminRights(rights),
    ...(rank !== undefined && { rank }),
  });
  return memberWriteAnswer(client, chatId, userId);
}

/**
Restricts a member to the named permissions, or lifts every restriction.
The raw banned rights are spelled per media subtype, so the bridge's
coarser permissions fan out: no media means no photos, videos, voices,
docs, games or inline either; no stickers means no GIFs either.
*/
export async function setChatMemberRestricted(
  client: TelegramClient,
  params: Record<string, unknown>,
): Promise<SetChatMemberRestrictedResult> {
  const { chatId, userId } = await requireManageableMember(client, params);
  const restricted = params.restricted === true;
  log.info('chat_member.restrict', { chatId, userId, restricted });
  if (restricted) {
    await client.restrictChatMember({ chatId, userId, restrictions: rawBannedRights(readPermissions(params.permissions)) });
  } else {
    // An empty restriction record lifts every ban Telegram holds.
    await client.restrictChatMember({ chatId, userId, restrictions: {} });
  }
  return memberWriteAnswer(client, chatId, userId);
}

/**
Bans a member from the chat (or lifts the ban, which does not re-add them).
*/
export async function setChatMemberBanned(client: TelegramClient, params: Record<string, unknown>): Promise<SetChatMemberBannedResult> {
  const { chatId, userId } = await requireManageableMember(client, params);
  const banned = params.banned === true;
  log.info('chat_member.ban', { chatId, userId, banned });
  if (banned) {
    await client.banChatMember({ chatId, participantId: userId });
  } else {
    await client.unbanChatMember({ chatId, participantId: userId });
  }
  return memberWriteAnswer(client, chatId, userId);
}

/**
Removes a member the kicking way: Telegram bans and immediately unbans, so
the door back in stays open without an administrator's say.
*/
export async function kickChatMemberFromChat(client: TelegramClient, params: Record<string, unknown>): Promise<KickChatMemberResult> {
  const { chatId, userId } = await requireManageableMember(client, params);
  log.info('chat_member.kick', { chatId, userId });
  await client.kickChatMember({ chatId, userId });
  return memberWriteAnswer(client, chatId, userId);
}

/**
The answer every member write carries: the chat and the member named, the
member read back fresh, and the flag the echo builder keys on. A read-back
that fails or comes back empty is `member: null`, never an error — the
write already happened, and other tabs fold the removal either way.
*/
async function memberWriteAnswer(client: TelegramClient, chatId: number, userId: number): Promise<SetChatMemberRoleResult> {
  const member = await client
    .getChatMember({ chatId, userId })
    .then((fresh) => (fresh === null ? null : toChatMemberDto(fresh)))
    .catch(() => null);
  return { chatId, userId, member, chatMember: true };
}

/**
The write gate, before any parameter past the ids is trusted: the chat
must resolve, and the account must be allowed to manage its members. A
chat Telegram no longer offers is a 404; a chat it may not manage is a
403 — both surfaced here instead of as a refusal after a destructive call.
*/
async function requireManageableMember(
  client: TelegramClient,
  params: Record<string, unknown>,
): Promise<{ chatId: number; userId: number }> {
  const chatId = requirePeerId(params.chatId);
  const userId = requireUserId(params.userId);
  const chat: Chat = await client.getChat(chatId).catch(() => {
    throw new EngineError('Chat not found', 404);
  });
  if (!canManageMembers(chat)) {
    throw new EngineError("The account may not manage this chat's members", 403);
  }
  return { chatId, userId };
}

/**
A member write names a user, and a marked chat id is never one.
*/
function requireUserId(value: unknown): number {
  const userId = requirePeerId(value);
  if (userId <= 0) throw new EngineError('Expected a user id', 400);
  return userId;
}

/**
The search-box query: absent or blank reads the unfiltered page.
*/
function readQuery(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') throw new EngineError('Expected a string query', 400);
  const query = value.trim();
  if (query.length === 0) return undefined;
  if (query.length > QUERY_MAX) throw new EngineError(`Query must be at most ${QUERY_MAX} characters`, 400);
  return query;
}

/**
The participant filter, validated against the bridge's own list rather
than passed through to Telegram unchecked.
*/
function readFilter(value: unknown): ChatMemberFilter | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string' || !MEMBER_FILTERS.has(value)) {
    throw new EngineError('Unknown member filter', 400);
  }
  return value as ChatMemberFilter;
}

/**
The custom title a role write carries: absent leaves the rank alone, `''`
clears it, anything past Telegram's cap is a validation error.
*/
function readRank(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') throw new EngineError('Rank must be a string', 400);
  if (value.length > RANK_MAX) throw new EngineError(`Rank must be at most ${RANK_MAX} characters`, 400);
  return value;
}

/**
The promotion's rights off the wire: a record whose known flags are
booleans, absent flags false. Absent altogether means the defaults.
*/
function readAdminRights(value: unknown): ChatAdminRightsDto {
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
function readPermissions(value: unknown): ChatMemberPermissionsDto {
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
function rawAdminRights(rights: ChatAdminRightsDto): Omit<tl.RawChatAdminRights, '_'> {
  return { ...rights };
}

/**
The permissions as Telegram's banned rights: each allowed permission is
the absence of its ban, and the coarser permissions fan out over the
per-subtype flags Telegram spells separately.
*/
function rawBannedRights(permissions: ChatMemberPermissionsDto): Omit<tl.RawChatBannedRights, '_' | 'untilDate'> {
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
