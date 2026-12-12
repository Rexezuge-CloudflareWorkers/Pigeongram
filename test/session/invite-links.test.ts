import { ChatInviteLink, User } from '@mtcute/core';
import type { ChatInviteLinkMember, tl } from '@mtcute/core';
import type { TelegramClient } from '@mtcute/core/client.js';
import { describe, expect, it } from 'vitest';
import {
  answerChatJoinRequest,
  createChatInviteLink,
  editChatInviteLink,
  inviteLinkRpcMethods,
  readChatInviteLinks,
  readChatJoinRequests,
  regenerateChatInviteLink,
  revokeChatInviteLink,
  toChatInviteLinkDto,
  toChatJoinRequestDto,
} from '../../packages/backend-services/src/session/invite-links';

/**
The invite links: Telegram's exported links mapped onto the bridge DTO,
the management gate re-checked server-side before any write, the raw
create/edit calls that carry a link's name, and the validation that keeps
a malformed bridge call out of mtcute. Join requests ride the same gate.
*/

const CHAT_ID = -100_123;
const LINK = 'https://t.me/+AbCdEf123';
const USER_ID = 7;
const RESOLVED_PEER = { _: 'inputPeerSelf' };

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
  edited?: ChatInviteLink;
  revoked?: ChatInviteLink;
  regenerated?: ChatInviteLink;
  joinRequests?: ChatInviteLinkMember[];
}

function rawUser(overrides: Partial<tl.RawUser> & Pick<tl.RawUser, 'id' | 'firstName'>): tl.RawUser {
  return {
    _: 'user',
    self: false,
    contact: false,
    mutualContact: false,
    deleted: false,
    bot: false,
    botChatHistory: false,
    botNochats: false,
    verified: false,
    restricted: false,
    min: false,
    lastName: undefined,
    username: undefined,
    status: undefined,
    ...overrides,
  } as unknown as tl.RawUser;
}

interface FakeJoinRequestOptions {
  user?: User;
  date?: Date;
  bio?: string | null;
  isPendingRequest?: boolean;
}

function fakeJoinRequest(options: FakeJoinRequestOptions = {}): ChatInviteLinkMember {
  return {
    user: options.user ?? new User(rawUser({ id: USER_ID, firstName: 'Ada' })),
    date: options.date ?? new Date(1_700_000_000_000),
    bio: options.bio ?? 'please let me in',
    isPendingRequest: options.isPendingRequest ?? true,
  } as unknown as ChatInviteLinkMember;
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
    resolvePeer: async (chatId: unknown) => {
      calls.push({ method: 'resolvePeer', args: chatId });
      return RESOLVED_PEER;
    },
    call: async (params: { _: string }) => {
      calls.push({ method: 'call', args: params });
      if (params._ === 'messages.exportChatInvite') return (options.created ?? fakeLink()).raw;
      if (params._ === 'messages.editExportedChatInvite') {
        return { _: 'messages.exportedChatInvite', invite: (options.edited ?? fakeLink()).raw, users: [] };
      }
      throw new Error(`unexpected raw call ${params._}`);
    },
    getInviteLinkMembers: async (chatId: unknown, params: unknown) => {
      calls.push({ method: 'getInviteLinkMembers', args: { chatId, params } });
      return [...(options.joinRequests ?? [])];
    },
    hideJoinRequest: async (params: unknown) => {
      calls.push({ method: 'hideJoinRequest', args: params });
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
      name: null,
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

  it('carries the name Telegram holds, and reads an empty title as no name', () => {
    expect(toChatInviteLinkDto(fakeLink({ title: 'Spring Invite' })).name).toBe('Spring Invite');
    expect(toChatInviteLinkDto(fakeLink({ title: '' })).name).toBeNull();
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
  it('passes the name, term, cap and approval through to Telegram', async () => {
    const { client, calls } = fakeClient({ created: fakeLink({ link: 'https://t.me/+Made1' }) });
    const expiresAt = Date.now() + 86_400_000;

    const result = await createChatInviteLink(client, {
      chatId: CHAT_ID,
      name: '  Spring Invite  ',
      expiresAt,
      usageLimit: 25,
      approvalNeeded: true,
    });

    expect(result).toMatchObject({ chatId: CHAT_ID, link: { link: 'https://t.me/+Made1' } });
    expect(calls).toContainEqual({
      method: 'call',
      args: {
        _: 'messages.exportChatInvite',
        peer: RESOLVED_PEER,
        expireDate: Math.floor(expiresAt / 1000),
        usageLimit: 25,
        requestNeeded: true,
        title: 'Spring Invite',
      },
    });
  });

  it('creates a permanent uncapped unnamed link when nothing is named', async () => {
    const { client, calls } = fakeClient();

    await createChatInviteLink(client, { chatId: CHAT_ID, expiresAt: null, usageLimit: null });

    expect(calls).toContainEqual({
      method: 'call',
      args: {
        _: 'messages.exportChatInvite',
        peer: RESOLVED_PEER,
        expireDate: undefined,
        usageLimit: undefined,
        requestNeeded: undefined,
        title: undefined,
      },
    });
  });

  it.each([
    ['a past expiry', { expiresAt: Date.now() - 1000 }],
    ['an expiry past the horizon', { expiresAt: Date.now() + 400 * 24 * 60 * 60 * 1000 }],
    ['a non-numeric expiry', { expiresAt: 'tomorrow' }],
    ['a zero usage limit', { usageLimit: 0 }],
    ['a usage limit past Telegram’s bound', { usageLimit: 100_000 }],
    ['a fractional usage limit', { usageLimit: 1.5 }],
    ['a non-boolean approval flag', { approvalNeeded: 'yes' }],
    ['a blank name', { name: ' '.repeat(3) }],
    ['a name past Telegram’s bound', { name: 'x'.repeat(33) }],
    ['a non-string name', { name: 7 }],
  ])('rejects %s', async (_label, params) => {
    const { client, calls } = fakeClient();

    await expect(createChatInviteLink(client, { chatId: CHAT_ID, ...params })).rejects.toMatchObject({ status: 400 });
    expect(calls.some((call) => call.method === 'call')).toBe(false);
  });

  it('refuses a chat the account may not manage invite links for', async () => {
    const { client, calls } = fakeClient({ chat: fakeChat({ isCreator: false }) });

    await expect(createChatInviteLink(client, { chatId: CHAT_ID })).rejects.toMatchObject({ status: 403 });
    expect(calls.some((call) => call.method === 'call')).toBe(false);
  });
});

describe('editChatInviteLink', () => {
  it('passes the edited fields through and answers with the link as edited', async () => {
    const { client, calls } = fakeClient({
      links: [fakeLink({ link: LINK })],
      edited: fakeLink({ title: 'Renamed', expireDate: 1_800_000_000, usageLimit: 9, requestNeeded: true }),
    });
    const expiresAt = 1_800_000_000_000;

    const result = await editChatInviteLink(client, {
      chatId: CHAT_ID,
      link: LINK,
      name: 'Renamed',
      expiresAt,
      usageLimit: 9,
      approvalNeeded: true,
    });

    expect(result).toMatchObject({
      chatId: CHAT_ID,
      link: { link: LINK, name: 'Renamed', expiresAt, usageLimit: 9, approvalNeeded: true },
    });
    expect(calls).toContainEqual({
      method: 'call',
      args: {
        _: 'messages.editExportedChatInvite',
        peer: RESOLVED_PEER,
        link: LINK,
        expireDate: 1_800_000_000,
        usageLimit: 9,
        requestNeeded: true,
        title: 'Renamed',
      },
    });
  });

  it('leaves absent fields out and sends explicit nulls as Telegram’s zero', async () => {
    const { client, calls } = fakeClient({ links: [fakeLink({ link: LINK })] });

    await editChatInviteLink(client, { chatId: CHAT_ID, link: LINK });
    expect(calls).toContainEqual({
      method: 'call',
      args: {
        _: 'messages.editExportedChatInvite',
        peer: RESOLVED_PEER,
        link: LINK,
        expireDate: undefined,
        usageLimit: undefined,
        requestNeeded: undefined,
        title: undefined,
      },
    });

    calls.length = 0;
    await editChatInviteLink(client, { chatId: CHAT_ID, link: LINK, name: null, expiresAt: null, usageLimit: null });
    expect(calls).toContainEqual({
      method: 'call',
      args: {
        _: 'messages.editExportedChatInvite',
        peer: RESOLVED_PEER,
        link: LINK,
        expireDate: 0,
        usageLimit: 0,
        requestNeeded: undefined,
        title: '',
      },
    });
  });

  it('refuses to edit the primary link before the edit call', async () => {
    const { client, calls } = fakeClient({ links: [fakeLink({ link: LINK, permanent: true })] });

    await expect(editChatInviteLink(client, { chatId: CHAT_ID, link: LINK, name: 'Nope' })).rejects.toMatchObject({
      status: 400,
    });
    expect(calls.some((call) => call.method === 'call')).toBe(false);
  });

  it.each([
    ['a censored link', { link: 'https://t.me/+AbCd...' }],
    ['a non-Telegram link', { link: 'https://example.com/+AbCd' }],
    ['a past expiry', { link: LINK, expiresAt: Date.now() - 1000 }],
    ['a zero usage limit', { link: LINK, usageLimit: 0 }],
    ['a usage limit past Telegram’s bound', { link: LINK, usageLimit: 100_000 }],
    ['a non-boolean approval flag', { link: LINK, approvalNeeded: 'yes' }],
    ['a blank name', { link: LINK, name: ' '.repeat(3) }],
    ['a name past Telegram’s bound', { link: LINK, name: 'x'.repeat(33) }],
  ])('rejects %s before the edit call', async (_label, params) => {
    const { client, calls } = fakeClient({ links: [fakeLink({ link: LINK })] });

    await expect(editChatInviteLink(client, { chatId: CHAT_ID, ...params })).rejects.toMatchObject({ status: 400 });
    expect(calls.some((call) => call.method === 'call')).toBe(false);
  });

  it('refuses a chat the account may not manage invite links for', async () => {
    const { client, calls } = fakeClient({ chat: fakeChat({ isCreator: false }) });

    await expect(editChatInviteLink(client, { chatId: CHAT_ID, link: LINK })).rejects.toMatchObject({ status: 403 });
    expect(calls.some((call) => call.method === 'call')).toBe(false);
  });
});

describe('chat join requests', () => {
  it('maps a pending request onto its peer, time and bio', () => {
    const dto = toChatJoinRequestDto(fakeJoinRequest());

    expect(dto?.peer).toMatchObject({ id: USER_ID, title: 'Ada' });
    expect(dto?.requestedAt).toBe(1_700_000_000_000);
    expect(dto?.bio).toBe('please let me in');
  });

  it('drops a request that is no longer pending or whose account is deleted', () => {
    expect(toChatJoinRequestDto(fakeJoinRequest({ isPendingRequest: false }))).toBeNull();
    expect(toChatJoinRequestDto(fakeJoinRequest({ user: new User(rawUser({ id: USER_ID, firstName: 'Ada', deleted: true })) }))).toBeNull();
  });

  it('reads pending requests only, capped, through the named link when given', async () => {
    const { client, calls } = fakeClient({ joinRequests: [fakeJoinRequest()] });

    const result = await readChatJoinRequests(client, { chatId: CHAT_ID, link: LINK });

    expect(result.requests).toHaveLength(1);
    expect(calls).toContainEqual({
      method: 'getInviteLinkMembers',
      args: { chatId: CHAT_ID, params: { requested: true, limit: 100, link: LINK } },
    });
  });

  it('reads every link’s requests when no link is named', async () => {
    const { client, calls } = fakeClient();

    await readChatJoinRequests(client, { chatId: CHAT_ID });

    expect(calls).toContainEqual({
      method: 'getInviteLinkMembers',
      args: { chatId: CHAT_ID, params: { requested: true, limit: 100 } },
    });
  });

  it.each([
    ['a censored link filter', { link: 'https://t.me/+AbCd...' }],
    ['a non-Telegram link filter', { link: 'https://example.com/+AbCd' }],
  ])('rejects %s before Telegram is touched', async (_label, params) => {
    const { client, calls } = fakeClient();

    await expect(readChatJoinRequests(client, { chatId: CHAT_ID, ...params })).rejects.toMatchObject({ status: 400 });
    expect(calls.some((call) => call.method === 'getInviteLinkMembers')).toBe(false);
  });

  it('refuses a chat the account may not manage invite links for', async () => {
    const { client, calls } = fakeClient({ chat: fakeChat({ isCreator: false }) });

    await expect(readChatJoinRequests(client, { chatId: CHAT_ID })).rejects.toMatchObject({ status: 403 });
    await expect(answerChatJoinRequest(client, { chatId: CHAT_ID, userId: USER_ID, approve: true })).rejects.toMatchObject({
      status: 403,
    });
    expect(calls.some((call) => call.method === 'hideJoinRequest')).toBe(false);
  });

  it.each([
    [true, 'approve'],
    [false, 'decline'],
  ])('answers approve=%s as %s and echoes the answer', async (approve, action) => {
    const { client, calls } = fakeClient();

    const result = await answerChatJoinRequest(client, { chatId: CHAT_ID, userId: USER_ID, approve });

    expect(result).toEqual({ chatId: CHAT_ID, userId: USER_ID, approved: approve });
    expect(calls).toContainEqual({ method: 'hideJoinRequest', args: { chatId: CHAT_ID, user: USER_ID, action } });
  });

  it.each([
    ['a non-boolean approve flag', { userId: USER_ID, approve: 'yes' }],
    ['a missing approve flag', { userId: USER_ID }],
    ['a malformed user id', { userId: 'Ada', approve: true }],
  ])('rejects %s before Telegram is touched', async (_label, params) => {
    const { client, calls } = fakeClient();

    await expect(answerChatJoinRequest(client, { chatId: CHAT_ID, ...params })).rejects.toMatchObject({ status: 400 });
    expect(calls.some((call) => call.method === 'hideJoinRequest')).toBe(false);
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
  it('classifies the reads as batchable and the writes as neither', () => {
    expect(inviteLinkRpcMethods.getChatInviteLinks.readOnly).toBe(true);
    expect(inviteLinkRpcMethods.getChatJoinRequests.readOnly).toBe(true);
    expect(inviteLinkRpcMethods.createChatInviteLink.readOnly).toBe(false);
    expect(inviteLinkRpcMethods.revokeChatInviteLink.readOnly).toBe(false);
    expect(inviteLinkRpcMethods.regenerateChatInviteLink.readOnly).toBe(false);
    expect(inviteLinkRpcMethods.editChatInviteLink.readOnly).toBe(false);
    expect(inviteLinkRpcMethods.answerChatJoinRequest.readOnly).toBe(false);
  });

  it('dispatches each method to its engine function', async () => {
    const { client, calls } = fakeClient({ links: [fakeLink({ link: LINK })] });
    const context = { client } as never;

    await inviteLinkRpcMethods.getChatInviteLinks.run(context, { chatId: CHAT_ID });
    await inviteLinkRpcMethods.createChatInviteLink.run(context, { chatId: CHAT_ID });
    await inviteLinkRpcMethods.revokeChatInviteLink.run(context, { chatId: CHAT_ID, link: LINK });
    await inviteLinkRpcMethods.regenerateChatInviteLink.run(context, { chatId: CHAT_ID });
    await inviteLinkRpcMethods.editChatInviteLink.run(context, { chatId: CHAT_ID, link: LINK });
    await inviteLinkRpcMethods.getChatJoinRequests.run(context, { chatId: CHAT_ID });
    await inviteLinkRpcMethods.answerChatJoinRequest.run(context, { chatId: CHAT_ID, userId: USER_ID, approve: true });

    expect(calls.map((call) => call.method)).toEqual(
      expect.arrayContaining(['getInviteLinks', 'call', 'revokeInviteLink', 'exportInviteLink', 'getInviteLinkMembers', 'hideJoinRequest']),
    );
  });
});
