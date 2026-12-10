import { ChatInviteLink } from '@mtcute/core';
import type { tl } from '@mtcute/core';
import type { TelegramClient } from '@mtcute/core/client.js';
import { describe, expect, it } from 'vitest';
import {
  createChatInviteLink,
  inviteLinkRpcMethods,
  readChatInviteLinks,
  regenerateChatInviteLink,
  revokeChatInviteLink,
  toChatInviteLinkDto,
} from '../../packages/backend-services/src/session/invite-links';

/**
The invite links: Telegram's exported links mapped onto the bridge DTO,
the management gate re-checked server-side before any write, and the
validation that keeps a malformed bridge call out of mtcute.
*/

const CHAT_ID = -100_123;
const LINK = 'https://t.me/+AbCdEf123';

function fakeLink(overrides: Partial<tl.RawChatInviteExported> = {}): ChatInviteLink {
  return new ChatInviteLink({
    _: 'chatInviteExported',
    link: LINK,
    adminId: 99,
    date: 1_700_000_000,
    ...overrides,
  } as tl.RawChatInviteExported);
}

interface FakeChatOptions {
  chatType?: string;
  isMember?: boolean;
  isMin?: boolean;
  isCreator?: boolean;
  isAdmin?: boolean;
  inviteUsers?: boolean;
}

/**
A creator-owned supergroup unless the options say otherwise.
*/
function fakeChat(options: FakeChatOptions = {}): unknown {
  return {
    chatType: options.chatType ?? 'supergroup',
    isMember: options.isMember ?? true,
    isMin: options.isMin ?? false,
    isCreator: options.isCreator ?? true,
    isAdmin: options.isAdmin ?? false,
    adminRights: options.inviteUsers === undefined ? null : { inviteUsers: options.inviteUsers },
  };
}

interface FakeClientOptions {
  chat?: unknown;
  links?: ChatInviteLink[];
  created?: ChatInviteLink;
  revoked?: ChatInviteLink;
  regenerated?: ChatInviteLink;
}

function fakeClient(options: FakeClientOptions = {}): {
  client: TelegramClient;
  calls: { method: string; args: unknown }[];
} {
  const calls: { method: string; args: unknown }[] = [];
  const links = options.links ?? [];
  const client = {
    getChat: async (chatId: unknown) => {
      calls.push({ method: 'getChat', args: chatId });
      if (options.chat === null) throw new Error('no such chat');
      return options.chat ?? fakeChat();
    },
    getInviteLinks: async (chatId: unknown, params: unknown) => {
      calls.push({ method: 'getInviteLinks', args: { chatId, params } });
      const page = [...links] as ChatInviteLink[] & { total: number };
      page.total = links.length;
      return page;
    },
    createInviteLink: async (chatId: unknown, params: unknown) => {
      calls.push({ method: 'createInviteLink', args: { chatId, params } });
      return options.created ?? fakeLink();
    },
    revokeInviteLink: async (chatId: unknown, link: unknown) => {
      calls.push({ method: 'revokeInviteLink', args: { chatId, link } });
      return options.revoked ?? fakeLink({ revoked: true });
    },
    exportInviteLink: async (chatId: unknown) => {
      calls.push({ method: 'exportInviteLink', args: chatId });
      return options.regenerated ?? fakeLink({ link: 'https://t.me/+NewPrimary1', permanent: true });
    },
  } as unknown as TelegramClient;
  return { client, calls };
}

describe('toChatInviteLinkDto', () => {
  it('carries the link, its creator and its creation time, uncapped by default', () => {
    const dto = toChatInviteLinkDto(fakeLink());

    expect(dto).toEqual({
      link: LINK,
      isPrimary: false,
      isMine: true,
      creatorId: 99,
      createdAt: 1_700_000_000_000,
      expiresAt: null,
      usageLimit: null,
      usage: 0,
      approvalNeeded: false,
      pendingApprovals: 0,
      revoked: false,
    });
  });

  it('carries the term, the cap, the use count and the approval state', () => {
    const dto = toChatInviteLinkDto(
      fakeLink({
        permanent: true,
        expireDate: 1_800_000_000,
        usageLimit: 5,
        usage: 2,
        requestNeeded: true,
        requested: 3,
        revoked: true,
      }),
    );

    expect(dto.isPrimary).toBe(true);
    expect(dto.expiresAt).toBe(1_800_000_000_000);
    expect(dto.usageLimit).toBe(5);
    expect(dto.usage).toBe(2);
    expect(dto.approvalNeeded).toBe(true);
    expect(dto.pendingApprovals).toBe(3);
    expect(dto.revoked).toBe(true);
  });

  it('reads a censored link as not the account’s own', () => {
    const dto = toChatInviteLinkDto(fakeLink({ link: 'https://t.me/+AbCd...' }));

    expect(dto.isMine).toBe(false);
  });
});

describe('readChatInviteLinks', () => {
  it('reads the capped list and puts the primary link first', async () => {
    const { client, calls } = fakeClient({
      links: [fakeLink({ link: 'https://t.me/+Extra1' }), fakeLink({ link: 'https://t.me/+Primary1', permanent: true })],
    });

    const result = await readChatInviteLinks(client, { chatId: CHAT_ID });

    expect(result.links.map((link) => link.link)).toEqual(['https://t.me/+Primary1', 'https://t.me/+Extra1']);
    expect(calls).toContainEqual({ method: 'getInviteLinks', args: { chatId: CHAT_ID, params: { limit: 100 } } });
  });

  it('answers 404 for a chat Telegram no longer offers', async () => {
    const { client } = fakeClient({ chat: null });

    await expect(readChatInviteLinks(client, { chatId: CHAT_ID })).rejects.toMatchObject({ status: 404 });
  });

  it.each([
    ['a plain supergroup member', { isCreator: false }],
    ['an administrator without the invite right', { isCreator: false, inviteUsers: false }],
    ['a non-member', { isCreator: false, isMember: false }],
    ['a min peer', { isMin: true }],
    ['a monoforum creator', { chatType: 'monoforum' }],
    ['a basic-group member', { chatType: 'group', isCreator: false }],
  ])('refuses %s before Telegram is touched', async (_label, chat) => {
    const { client, calls } = fakeClient({ chat: fakeChat(chat) });

    await expect(readChatInviteLinks(client, { chatId: CHAT_ID })).rejects.toMatchObject({ status: 403 });
    expect(calls.some((call) => call.method === 'getInviteLinks')).toBe(false);
  });

  it.each([
    ['an invite-right administrator', { isCreator: false, inviteUsers: true }],
    ['a basic-group administrator', { chatType: 'group', isCreator: false, isAdmin: true }],
    ['a channel creator', { chatType: 'channel' }],
  ])('allows %s', async (_label, chat) => {
    const { client } = fakeClient({ chat: fakeChat(chat), links: [] });

    await expect(readChatInviteLinks(client, { chatId: CHAT_ID })).resolves.toEqual({ links: [] });
  });
});

describe('createChatInviteLink', () => {
  it('passes the term, the cap and approval through to Telegram', async () => {
    const { client, calls } = fakeClient({ created: fakeLink({ link: 'https://t.me/+Made1' }) });
    const expiresAt = Date.now() + 86_400_000;

    const result = await createChatInviteLink(client, { chatId: CHAT_ID, expiresAt, usageLimit: 25, approvalNeeded: true });

    expect(result).toMatchObject({ chatId: CHAT_ID, link: { link: 'https://t.me/+Made1' } });
    expect(calls).toContainEqual({
      method: 'createInviteLink',
      args: { chatId: CHAT_ID, params: { expires: expiresAt, usageLimit: 25, withApproval: true } },
    });
  });

  it('creates a permanent uncapped link when nothing is named', async () => {
    const { client, calls } = fakeClient();

    await createChatInviteLink(client, { chatId: CHAT_ID, expiresAt: null, usageLimit: null });

    expect(calls).toContainEqual({ method: 'createInviteLink', args: { chatId: CHAT_ID, params: {} } });
  });

  it.each([
    ['a past expiry', { expiresAt: Date.now() - 1000 }],
    ['an expiry past the horizon', { expiresAt: Date.now() + 400 * 24 * 60 * 60 * 1000 }],
    ['a non-numeric expiry', { expiresAt: 'tomorrow' }],
    ['a zero usage limit', { usageLimit: 0 }],
    ['a usage limit past Telegram’s bound', { usageLimit: 100_000 }],
    ['a fractional usage limit', { usageLimit: 1.5 }],
    ['a non-boolean approval flag', { approvalNeeded: 'yes' }],
  ])('rejects %s', async (_label, params) => {
    const { client, calls } = fakeClient();

    await expect(createChatInviteLink(client, { chatId: CHAT_ID, ...params })).rejects.toMatchObject({ status: 400 });
    expect(calls.some((call) => call.method === 'createInviteLink')).toBe(false);
  });

  it('refuses a chat the account may not manage invite links for', async () => {
    const { client, calls } = fakeClient({ chat: fakeChat({ isCreator: false }) });

    await expect(createChatInviteLink(client, { chatId: CHAT_ID })).rejects.toMatchObject({ status: 403 });
    expect(calls.some((call) => call.method === 'createInviteLink')).toBe(false);
  });
});

describe('revokeChatInviteLink', () => {
  it('answers with the revoked link when an additional link dies', async () => {
    const { client, calls } = fakeClient();

    const result = await revokeChatInviteLink(client, { chatId: CHAT_ID, link: LINK });

    expect(result.chatId).toBe(CHAT_ID);
    expect(result.link).toMatchObject({ link: LINK, revoked: true });
    expect(result.primaryReplaced).toBe(false);
    expect(calls).toContainEqual({ method: 'revokeInviteLink', args: { chatId: CHAT_ID, link: LINK } });
  });

  it('answers with the replacement when the primary link is revoked', async () => {
    const { client } = fakeClient({ revoked: fakeLink({ link: 'https://t.me/+Replacement1', permanent: true }) });

    const result = await revokeChatInviteLink(client, { chatId: CHAT_ID, link: LINK });

    expect(result.primaryReplaced).toBe(true);
    expect(result.link).toMatchObject({ link: 'https://t.me/+Replacement1', isPrimary: true });
  });

  it.each([
    ['a censored link', 'https://t.me/+AbCd...'],
    ['a non-Telegram link', 'https://example.com/+AbCd'],
    ['an empty link', '  '],
    ['an over-long link', `https://t.me/+${'a'.repeat(600)}`],
    ['a non-string link', 7],
  ])('rejects %s before Telegram is touched', async (_label, link) => {
    const { client, calls } = fakeClient();

    await expect(revokeChatInviteLink(client, { chatId: CHAT_ID, link })).rejects.toMatchObject({ status: 400 });
    expect(calls.some((call) => call.method === 'revokeInviteLink')).toBe(false);
  });
});

describe('regenerateChatInviteLink', () => {
  it('mints a new primary link and answers with it', async () => {
    const { client, calls } = fakeClient();

    const result = await regenerateChatInviteLink(client, { chatId: CHAT_ID });

    expect(result).toMatchObject({ chatId: CHAT_ID, link: { link: 'https://t.me/+NewPrimary1', isPrimary: true } });
    expect(calls).toContainEqual({ method: 'exportInviteLink', args: CHAT_ID });
  });
});

describe('RPC registration', () => {
  it('classifies the read as batchable and the writes as neither', () => {
    expect(inviteLinkRpcMethods.getChatInviteLinks.readOnly).toBe(true);
    expect(inviteLinkRpcMethods.createChatInviteLink.readOnly).toBe(false);
    expect(inviteLinkRpcMethods.revokeChatInviteLink.readOnly).toBe(false);
    expect(inviteLinkRpcMethods.regenerateChatInviteLink.readOnly).toBe(false);
  });

  it('dispatches each method to its engine function', async () => {
    const { client, calls } = fakeClient();
    const context = { client } as never;

    await inviteLinkRpcMethods.getChatInviteLinks.run(context, { chatId: CHAT_ID });
    await inviteLinkRpcMethods.createChatInviteLink.run(context, { chatId: CHAT_ID });
    await inviteLinkRpcMethods.revokeChatInviteLink.run(context, { chatId: CHAT_ID, link: LINK });
    await inviteLinkRpcMethods.regenerateChatInviteLink.run(context, { chatId: CHAT_ID });

    expect(calls.map((call) => call.method)).toEqual(
      expect.arrayContaining(['getInviteLinks', 'createInviteLink', 'revokeInviteLink', 'exportInviteLink']),
    );
  });
});
