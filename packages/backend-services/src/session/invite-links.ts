import { ChatInviteLink } from '@mtcute/core';
import type { Chat, ChatInviteLinkMember } from '@mtcute/core';
import type { TelegramClient } from '@mtcute/core/client.js';
import type {
  AnswerChatJoinRequestResult,
  ChatInviteLinkDto,
  ChatJoinRequestDto,
  CreateChatInviteLinkResult,
  EditChatInviteLinkResult,
  GetChatInviteLinksResult,
  GetChatJoinRequestsResult,
  RegenerateChatInviteLinkResult,
  RevokeChatInviteLinkResult,
} from '../rpc-types';
import { canManageInviteLinks, toChatDto } from './dto-chat';
import { EngineError } from './errors';
import { log } from './log';
import { optionalBoolean, requireBoolean, requirePeerId } from './params';
import type { PartialMethodTable } from './rpc-methods';

/**
The invite-link half of the bridge: the account's own links for a group or
channel it administers — list, create, edit, revoke, regenerate — and the
join requests an approval-gated link collects.

Telegram answers a links list scoped to one administrator: a plain
administrator sees their own links (primary first among them), and only a
creator can read another administrator's, censored. This surface reads the
account's own only, which is the list its dialog manages; a censored link
is never offered as copyable, editable or revocable, and the writes refuse
one outright. Every method re-checks `canManageInviteLinks` server-side
before Telegram is touched, like the member writes.

Create and edit are raw TL calls — the same calls mtcute's own wrappers
make — because both carry a link title mtcute's wrappers do not pass: the
name an administrator gives a link so their own links can be told apart.
Clearing a field on edit sends Telegram's zero (`expireDate`/`usageLimit`
0, an empty `title`): that reading is unverified against a live account
until M1, like the forum reads.

No write here echoes an update: Telegram sends none for invite links or
for a user account's join-request answers, and the dialog re-reads on open
and after its own writes, so other tabs pick the change up on their next
open without a synthetic event to fold.
*/

/**
How many of the account's links one read asks Telegram for. The dialog is
a shortlist, not a directory.
*/
const LINK_LIMIT = 100;

/**
How many pending join requests one read asks Telegram for, same reasoning
as the links shortlist above.
*/
const JOIN_REQUEST_LIMIT = 100;

/**
The longest name Telegram allows on a link, in characters.
*/
const LINK_NAME_MAX = 32;

/**
The most joins one link may admit: Telegram's own bound for a usage limit.
*/
const USAGE_LIMIT_MAX = 99_999;

/**
The longest term the bridge accepts for a created link: a little over a
year, counted from the validating call.
*/
const EXPIRY_MAX_LEAD_MS = 366 * 24 * 60 * 60 * 1000;

/**
One invite link as the bridge carries it.

`isMine` comes from mtcute's own reading, guarded: its creator lookup can
throw when the response's peer index does not carry the creator, and the
censored tail Telegram itself puts on another administrator's link is the
same answer. An uncapped link's infinite limit reads as null.
*/
export function toChatInviteLinkDto(link: ChatInviteLink): ChatInviteLinkDto {
  let isMine = false;
  try {
    isMine = link.isMyLink;
  } catch {
    isMine = !link.link.endsWith('...');
  }
  const adminId = link.raw.adminId;
  return {
    link: link.link,
    // The raw flags, not the getters: mtcute types them boolean but an
    // absent flag reads back undefined at runtime.
    isPrimary: link.raw.permanent === true,
    // An empty title is no name: Telegram holds a cleared name as the
    // empty string the clear was sent with.
    name: link.raw.title ? link.raw.title : null,
    isMine,
    creatorId: typeof adminId === 'number' && adminId > 0 ? adminId : null,
    createdAt: link.date.getTime(),
    expiresAt: link.endDate?.getTime() ?? null,
    usageLimit: Number.isFinite(link.usageLimit) ? link.usageLimit : null,
    usage: link.usage,
    approvalNeeded: link.raw.requestNeeded === true,
    pendingApprovals: link.pendingApprovals,
    revoked: link.raw.revoked === true,
  };
}

/**
Reads the account's own links, the primary first. Revoked links are not
read: a revoked link is gone, and the dialog manages only live ones.
*/
export async function readChatInviteLinks(client: TelegramClient, params: Record<string, unknown>): Promise<GetChatInviteLinksResult> {
  const chatId = await requireManageableInviteLinks(client, params);
  const page = await client.getInviteLinks(chatId, { limit: LINK_LIMIT });
  const links = [...page].map(toChatInviteLinkDto);
  return {
    links: [...links.filter((link) => link.isPrimary), ...links.filter((link) => !link.isPrimary)],
  };
}

/**
Creates an additional invite link with the name, term, cap and approval
the caller named; every field is optional. A raw `messages.exportChatInvite`
— mtcute's own create call plus the title its wrapper does not pass.
*/
export async function createChatInviteLink(client: TelegramClient, params: Record<string, unknown>): Promise<CreateChatInviteLinkResult> {
  const chatId = await requireManageableInviteLinks(client, params);
  const expiresAt = readInviteExpiry(params.expiresAt);
  const usageLimit = readUsageLimit(params.usageLimit);
  const approvalNeeded = optionalBoolean(params.approvalNeeded, 'approvalNeeded') ?? false;
  const title = readLinkTitle(params.name, false);
  log.info('chat_invite_link.create', { chatId, approvalNeeded });
  const created = await client.call({
    _: 'messages.exportChatInvite',
    peer: await client.resolvePeer(chatId),
    expireDate: expiresAt === undefined ? undefined : Math.floor(expiresAt / 1000),
    usageLimit,
    requestNeeded: approvalNeeded ? true : undefined,
    title,
  });
  return { chatId, link: toChatInviteLinkDto(new ChatInviteLink(created)) };
}

/**
Edits one of the account's own additional links. Only the fields present
change — an absent field keeps the link's current value, an explicit null
clears it — because the edit form this feeds always shows the link as it
stands. The primary link is refused here, before the edit call: Telegram
edits additional links only, and the dialog offers Edit nowhere else.
*/
export async function editChatInviteLink(client: TelegramClient, params: Record<string, unknown>): Promise<EditChatInviteLinkResult> {
  const chatId = await requireManageableInviteLinks(client, params);
  const link = readInviteLink(params.link);
  const title = readLinkTitle(params.name, true);
  const approvalNeeded = optionalBoolean(params.approvalNeeded, 'approvalNeeded');
  const expiresAt = readInviteExpiry(params.expiresAt);
  const expireDate = params.expiresAt === null ? 0 : expiresAt === undefined ? undefined : Math.floor(expiresAt / 1000);
  const usageLimit = params.usageLimit === null ? 0 : readUsageLimit(params.usageLimit);
  log.info('chat_invite_link.edit', { chatId });
  const page = await client.getInviteLinks(chatId, { limit: LINK_LIMIT });
  if ([...page].some((candidate) => candidate.link === link && candidate.isPrimary)) {
    throw new EngineError('The primary invite link cannot be edited', 400);
  }
  const edited = await client.call({
    _: 'messages.editExportedChatInvite',
    peer: await client.resolvePeer(chatId),
    link,
    expireDate,
    usageLimit,
    requestNeeded: approvalNeeded,
    title,
  });
  return { chatId, link: toChatInviteLinkDto(new ChatInviteLink(edited.invite)) };
}

/**
Revokes a link by its full address. Revoking the primary link makes
Telegram mint a replacement, which the answer carries.
*/
export async function revokeChatInviteLink(client: TelegramClient, params: Record<string, unknown>): Promise<RevokeChatInviteLinkResult> {
  const chatId = await requireManageableInviteLinks(client, params);
  const link = readInviteLink(params.link);
  log.info('chat_invite_link.revoke', { chatId });
  const revoked = toChatInviteLinkDto(await client.revokeInviteLink(chatId, link));
  return { chatId, link: revoked, primaryReplaced: revoked.isPrimary && revoked.link !== link };
}

/**
Regenerates the primary link: the current one stops working and Telegram
mints its replacement, which is the answer.
*/
export async function regenerateChatInviteLink(
  client: TelegramClient,
  params: Record<string, unknown>,
): Promise<RegenerateChatInviteLinkResult> {
  const chatId = await requireManageableInviteLinks(client, params);
  log.info('chat_invite_link.regenerate', { chatId });
  const created = await client.exportInviteLink(chatId);
  return { chatId, link: toChatInviteLinkDto(created) };
}

/**
One pending join request as the bridge carries it, or null when there is
nothing to answer: an importer who is no longer pending, or a deleted
account (a row nobody could approve into the chat, dropped exactly as the
member list drops it).
*/
export function toChatJoinRequestDto(member: ChatInviteLinkMember): ChatJoinRequestDto | null {
  if (!member.isPendingRequest) return null;
  const user = member.user;
  if (user.isDeleted) return null;
  return {
    peer: toChatDto(user),
    requestedAt: member.date.getTime(),
    bio: member.bio,
  };
}

/**
Reads the chat's pending join requests — through one link when the caller
named it, across every approval-gated link otherwise. The importer
Telegram returns names no link, so the rows answer by user alone.
*/
export async function readChatJoinRequests(client: TelegramClient, params: Record<string, unknown>): Promise<GetChatJoinRequestsResult> {
  const chatId = await requireManageableInviteLinks(client, params);
  const link = params.link === undefined ? undefined : readInviteLink(params.link);
  const page = await client.getInviteLinkMembers(chatId, {
    requested: true,
    limit: JOIN_REQUEST_LIMIT,
    ...(link !== undefined && { link }),
  });
  const requests = page.map(toChatJoinRequestDto).filter((request): request is ChatJoinRequestDto => request !== null);
  return { requests };
}

/**
Answers one join request: approve admits the requester, decline turns
them away. Telegram confirms nothing back beyond the call itself, so the
answer echoes the caller's own word and the dialog re-reads the list.
*/
export async function answerChatJoinRequest(client: TelegramClient, params: Record<string, unknown>): Promise<AnswerChatJoinRequestResult> {
  const chatId = await requireManageableInviteLinks(client, params);
  const userId = requirePeerId(params.userId);
  const approve = requireBoolean(params.approve, 'approve');
  log.info('chat_join_request.answer', { chatId, userId, approve });
  await client.hideJoinRequest({ chatId, user: userId, action: approve ? 'approve' : 'decline' });
  return { chatId, userId, approved: approve };
}

/**
The write gate, before any parameter past the chat id is trusted: the chat
must resolve, and the account must be allowed to manage its invite links.
A chat Telegram no longer offers is a 404; one it may not manage is a 403
— both surfaced here instead of as a refusal after the call.
*/
async function requireManageableInviteLinks(client: TelegramClient, params: Record<string, unknown>): Promise<number> {
  const chatId = requirePeerId(params.chatId);
  const chat: Chat = await client.getChat(chatId).catch(() => {
    throw new EngineError('Chat not found', 404);
  });
  if (!canManageInviteLinks(chat)) {
    throw new EngineError("The account may not manage this chat's invite links", 403);
  }
  return chatId;
}

/**
A created link's expiry in unix milliseconds, or undefined for a link that
never expires.
*/
function readInviteExpiry(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new EngineError('expiresAt must be unix milliseconds', 400);
  }
  const now = Date.now();
  if (value <= now) throw new EngineError('expiresAt must be in the future', 400);
  if (value > now + EXPIRY_MAX_LEAD_MS) throw new EngineError('expiresAt is too far in the future', 400);
  return value;
}

/**
A created link's use cap: a whole number inside Telegram's own bound, or
undefined for no cap.
*/
function readUsageLimit(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1 || value > USAGE_LIMIT_MAX) {
    throw new EngineError('usageLimit must be an integer between 1 and 99999', 400);
  }
  return value;
}

/**
A link's name as the bridge accepts it, trimmed. Absent (and, on create,
null) means no title is sent — unnamed on create, unchanged on edit; on
edit an explicit null sends the empty title that clears the name.
*/
function readLinkTitle(value: unknown, clearOnNull: boolean): string | undefined {
  if (value === undefined || (value === null && !clearOnNull)) return undefined;
  if (value === null) return '';
  if (typeof value !== 'string') {
    throw new EngineError('name must be a string', 400);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > LINK_NAME_MAX) {
    throw new EngineError(`name must be between 1 and ${LINK_NAME_MAX} characters`, 400);
  }
  return trimmed;
}

/**
The address a revoke names: a full Telegram invite link. A censored link
(another administrator's, its tail replaced by `...`) names nothing
Telegram could revoke, so it is a validation error here rather than a
refusal from Telegram.
*/
function readInviteLink(value: unknown): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new EngineError('link must be a non-empty string', 400);
  }
  const link = value.trim();
  if (link.length > 512) {
    throw new EngineError('link must be at most 512 characters', 400);
  }
  if (link.endsWith('...')) {
    throw new EngineError('A censored invite link cannot be revoked', 400);
  }
  if (!link.startsWith('https://t.me/+') && !link.startsWith('https://t.me/joinchat/')) {
    throw new EngineError('link must be a Telegram invite link', 400);
  }
  return link;
}

/**
The invite-link methods' place in the bridge table, in the members'
shape: the read may ride a batch, the writes never do.
*/
export const inviteLinkRpcMethods = {
  getChatInviteLinks: {
    readOnly: true,
    run: async (context, params) => readChatInviteLinks(context.client, params),
  },

  createChatInviteLink: {
    readOnly: false,
    run: async (context, params) => createChatInviteLink(context.client, params),
  },

  revokeChatInviteLink: {
    readOnly: false,
    run: async (context, params) => revokeChatInviteLink(context.client, params),
  },

  regenerateChatInviteLink: {
    readOnly: false,
    run: async (context, params) => regenerateChatInviteLink(context.client, params),
  },

  editChatInviteLink: {
    readOnly: false,
    run: async (context, params) => editChatInviteLink(context.client, params),
  },

  getChatJoinRequests: {
    readOnly: true,
    run: async (context, params) => readChatJoinRequests(context.client, params),
  },

  answerChatJoinRequest: {
    readOnly: false,
    run: async (context, params) => answerChatJoinRequest(context.client, params),
  },
} as const satisfies PartialMethodTable;
