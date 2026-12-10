import type { Chat, ChatInviteLink } from '@mtcute/core';
import type { TelegramClient } from '@mtcute/core/client.js';
import type {
  ChatInviteLinkDto,
  CreateChatInviteLinkResult,
  GetChatInviteLinksResult,
  RegenerateChatInviteLinkResult,
  RevokeChatInviteLinkResult,
} from '../rpc-types';
import { canManageInviteLinks } from './dto-chat';
import { EngineError } from './errors';
import { log } from './log';
import { optionalBoolean, requirePeerId } from './params';
import type { PartialMethodTable } from './rpc-methods';

/**
The invite-link half of the bridge: the account's own links for a group or
channel it administers — list, create, revoke, regenerate.

Telegram answers a links list scoped to one administrator: a plain
administrator sees their own links (primary first among them), and only a
creator can read another administrator's, censored. This surface reads the
account's own only, which is the list its dialog manages; a censored link
is never offered as copyable or revocable, and the revoke write refuses
one outright. Every method re-checks `canManageInviteLinks` server-side
before Telegram is touched, like the member writes.

No write here echoes an update: Telegram sends none for invite links, and
the dialog re-reads on open and after its own writes, so other tabs pick
the change up on their next open without a synthetic event to fold.
*/

/**
How many of the account's links one read asks Telegram for. The dialog is
a shortlist, not a directory.
*/
const LINK_LIMIT = 100;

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
Creates an additional invite link with the term, cap and approval the
caller named; every field is optional.
*/
export async function createChatInviteLink(client: TelegramClient, params: Record<string, unknown>): Promise<CreateChatInviteLinkResult> {
  const chatId = await requireManageableInviteLinks(client, params);
  const expiresAt = readInviteExpiry(params.expiresAt);
  const usageLimit = readUsageLimit(params.usageLimit);
  const approvalNeeded = optionalBoolean(params.approvalNeeded, 'approvalNeeded') ?? false;
  log.info('chat_invite_link.create', { chatId, approvalNeeded });
  const created = await client.createInviteLink(chatId, {
    ...(expiresAt !== undefined && { expires: expiresAt }),
    ...(usageLimit !== undefined && { usageLimit }),
    ...(approvalNeeded && { withApproval: true }),
  });
  return { chatId, link: toChatInviteLinkDto(created) };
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
never expires. `now` is a parameter so the bounds can be asserted without
depending on the clock, like the scheduled-send validator.
*/
function readInviteExpiry(value: unknown, now = Date.now()): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new EngineError('expiresAt must be unix milliseconds', 400);
  }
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
} as const satisfies PartialMethodTable;
