import { ChatMember, getMarkedPeerId } from '@mtcute/core';
import type { Chat, PeersIndex, tl } from '@mtcute/core';
import type { TelegramClient } from '@mtcute/core/client.js';
import type {
  ChatMemberDto,
  ChatMemberFilter,
  GetChatMembersResult,
  KickChatMemberResult,
  SetChatMemberBannedResult,
  SetChatMemberRestrictedResult,
  SetChatMemberRoleResult,
} from '../rpc-types';
import type { UpdateEvent } from '../types';
import { canManageMembers, toChatDto } from './dto-chat';
import { EngineError } from './errors';
import { clampInt, optionalInt, requirePeerId } from './params';
import { log } from './log';
import {
  adminRightsOf,
  NO_ADMIN_RIGHTS,
  permissionsOf,
  rawAdminRights,
  rawBannedRights,
  readAdminRights,
  readPermissions,
} from './member-rights';
import type { PartialMethodTable } from './rpc-methods';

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
The `chat_member` event a raw `updateChannelParticipant` implies.

A supergroup/channel participant change names the member whole: the new
participant object is the row after the change, and its absence (or a
`left` standing) is the member gone. Basic groups ride
`updateChatParticipants`, a whole-list versioned update this client does
not fold live — the member list reads fresh on open instead. The peer
index may not carry the changed user (a kicked member is often absent
from it, and mtcute's `ChatMember.user` getter throws there); the event
still names the change with `member: null`, and the SPA refetches its
list rather than trusting this row.
*/
export function chatMemberUpdateEvent(update: tl.RawUpdateChannelParticipant, peers: PeersIndex): UpdateEvent {
  let member: ChatMemberDto | null = null;
  if (update.newParticipant) {
    try {
      member = toChatMemberDto(new ChatMember(update.newParticipant, peers));
    } catch {
      member = null;
    }
  }
  return { type: 'chat_member', chatId: getMarkedPeerId(update.channelId, 'channel'), userId: update.userId, member };
}

/**
The member methods' place in the bridge table. Split out of
`rpc-dialogs.ts` so both stay under the god-file cap; `rpc-methods.ts`
spreads the dialogs half in, and the read/write classification lives here
with the functions it names.
*/
export const memberRpcMethods = {
  getChatMembers: {
    // The participant list is a read like the profile: it touches no account
    // state, so it may ride a batch beside the profile it hangs off.
    readOnly: true,
    run: async (context, params) => readChatMembers(context.client, params),
  },

  setChatMemberRole: {
    // Promoting or demoting changes who may administer the chat, so the
    // write stays out of a batch like every other chat write.
    readOnly: false,
    run: async (context, params) => setChatMemberRole(context.client, params),
  },

  setChatMemberRestricted: {
    readOnly: false,
    run: async (context, params) => setChatMemberRestricted(context.client, params),
  },

  setChatMemberBanned: {
    readOnly: false,
    run: async (context, params) => setChatMemberBanned(context.client, params),
  },

  kickChatMember: {
    readOnly: false,
    run: async (context, params) => kickChatMemberFromChat(context.client, params),
  },
} as const satisfies PartialMethodTable;
