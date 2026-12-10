import { User } from '@mtcute/core';
import type { ChatMember, tl } from '@mtcute/core';
import type { TelegramClient } from '@mtcute/core/client.js';
import { describe, expect, it } from 'vitest';
import {
  kickChatMemberFromChat,
  readChatMembers,
  setChatMemberBanned,
  setChatMemberRestricted,
  setChatMemberRole,
  toChatMemberDto,
} from '../../packages/backend-services/src/session/members';
import { dialogsRpcMethods } from '../../packages/backend-services/src/session/rpc-dialogs';

/**
The participant list and its writes: Telegram's page mapped onto chat
summaries, the management gate re-checked server-side, and every write
answered with the member read back.

The clamp matters because Telegram answers at most 200 participants a
call; the gate matters because a refused promotion must never reach
Telegram dressed as done.
*/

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

interface FakeMemberOptions {
  status?: ChatMember['status'];
  user?: tl.RawUser;
  title?: string | null;
  joinedDate?: Date | null;
  permissions?: tl.RawChatAdminRights | null;
  restrictions?: {
    canSendMessages?: boolean;
    canSendMedia?: boolean;
    canSendStickers?: boolean;
    canSendPolls?: boolean;
    canAddWebPreviews?: boolean;
    canChangeInfo?: boolean;
    canInviteUsers?: boolean;
    canPinMessages?: boolean;
    canSendReactions?: boolean;
  } | null;
}

function fakeMember(options: FakeMemberOptions = {}): ChatMember {
  const restrictions = options.restrictions ?? null;
  return {
    status: options.status ?? 'member',
    user: new User(options.user ?? rawUser({ id: 7, firstName: 'Bob', username: 'bob' })),
    title: options.title ?? null,
    joinedDate: options.joinedDate ?? null,
    permissions: options.permissions ?? null,
    restrictions:
      restrictions === null
        ? null
        : {
            canSendMessages: restrictions.canSendMessages ?? true,
            canSendMedia: restrictions.canSendMedia ?? true,
            canSendStickers: restrictions.canSendStickers ?? true,
            canSendPolls: restrictions.canSendPolls ?? true,
            canAddWebPreviews: restrictions.canAddWebPreviews ?? true,
            canChangeInfo: restrictions.canChangeInfo ?? true,
            canInviteUsers: restrictions.canInviteUsers ?? true,
            canPinMessages: restrictions.canPinMessages ?? true,
            canSendReactions: restrictions.canSendReactions ?? true,
          },
  } as unknown as ChatMember;
}

interface FakeChatOptions {
  chatType?: string;
  isMember?: boolean;
  isMin?: boolean;
  isCreator?: boolean;
  isAdmin?: boolean;
  banUsers?: boolean;
  addAdmins?: boolean;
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
    adminRights:
      options.banUsers === undefined && options.addAdmins === undefined
        ? null
        : { banUsers: options.banUsers ?? false, addAdmins: options.addAdmins ?? false },
  };
}

interface FakeClientOptions {
  members?: ChatMember[];
  total?: number;
  chat?: unknown;
  readBack?: ChatMember | null;
  readBackFails?: boolean;
}

function fakeClient(options: FakeClientOptions = {}): {
  client: TelegramClient;
  calls: { method: string; args: unknown }[];
} {
  const calls: { method: string; args: unknown }[] = [];
  const record = (method: string) => async (args: unknown) => {
    calls.push({ method, args });
  };
  const members = options.members ?? [];
  const client = {
    getChatMembers: async (chatId: unknown, params: unknown) => {
      calls.push({ method: 'getChatMembers', args: { chatId, params } });
      const page = [...members] as ChatMember[] & { total: number };
      page.total = options.total ?? members.length;
      return page;
    },
    getChat: async (chatId: unknown) => {
      calls.push({ method: 'getChat', args: chatId });
      if (options.chat === null) throw new Error('no such chat');
      return options.chat ?? fakeChat();
    },
    editAdminRights: record('editAdminRights'),
    restrictChatMember: record('restrictChatMember'),
    banChatMember: record('banChatMember'),
    unbanChatMember: record('unbanChatMember'),
    kickChatMember: record('kickChatMember'),
    getChatMember: async (args: unknown) => {
      calls.push({ method: 'getChatMember', args });
      if (options.readBackFails) throw new Error('read-back failed');
      return options.readBack ?? null;
    },
  } as unknown as TelegramClient;
  return { client, calls };
}

const CHAT_ID = -100_123;
const USER_ID = 7;

describe('toChatMemberDto', () => {
  it('carries the peer summary, the role, the rank and the join date', () => {
    const dto = toChatMemberDto(fakeMember({ title: 'Boss', joinedDate: new Date(1_700_000_000_000) }));

    expect(dto?.peer.title).toBe('Bob');
    expect(dto?.peer.username).toBe('bob');
    expect(dto?.role).toBe('member');
    expect(dto?.rank).toBe('Boss');
    expect(dto?.joinedAt).toBe(1_700_000_000_000);
    expect(dto?.adminRights).toBeNull();
    expect(dto?.permissions).toBeNull();
  });

  it('maps an administrator rights record field by field, absent flags false', () => {
    const dto = toChatMemberDto(
      fakeMember({
        status: 'admin',
        permissions: { _: 'chatAdminRights', deleteMessages: true, anonymous: true },
      }),
    );

    expect(dto?.adminRights).toEqual({
      changeInfo: false,
      deleteMessages: true,
      pinMessages: false,
      banUsers: false,
      addAdmins: false,
      anonymous: true,
    });
  });

  it('inverts a restricted member banned rights into permissions', () => {
    const dto = toChatMemberDto(fakeMember({ status: 'restricted', restrictions: { canSendMessages: false, canPinMessages: false } }));

    expect(dto?.permissions).toEqual({
      sendMessages: false,
      sendMedia: true,
      sendStickers: true,
      sendPolls: true,
      embedLinks: true,
      changeInfo: true,
      inviteUsers: true,
      pinMessages: false,
      sendReactions: true,
    });
  });

  it('drops members who have left and deleted accounts', () => {
    expect(toChatMemberDto(fakeMember({ status: 'left' }))).toBeNull();
    expect(toChatMemberDto(fakeMember({ user: rawUser({ id: 8, firstName: 'Gone', deleted: true }) }))).toBeNull();
  });
});

describe('readChatMembers', () => {
  it('reads a page with the search, filter and paging the caller named', async () => {
    const { client, calls } = fakeClient({ members: [fakeMember()], total: 250 });

    const result = await readChatMembers(client, {
      chatId: CHAT_ID,
      query: ' bob ',
      filter: 'admins',
      offset: 100,
      limit: 50,
    });

    expect(calls).toEqual([
      { method: 'getChatMembers', args: { chatId: CHAT_ID, params: { query: 'bob', type: 'admins', offset: 100, limit: 50 } } },
    ]);
    expect(result.members).toHaveLength(1);
    expect(result.total).toBe(250);
    expect(result.nextOffset).toBe(101);
  });

  it('clamps the limit to the 200 Telegram answers at most', async () => {
    const { client, calls } = fakeClient();

    await readChatMembers(client, { chatId: CHAT_ID, limit: 500 });
    expect(calls[0]?.args).toMatchObject({ params: { limit: 200 } });

    await readChatMembers(client, { chatId: CHAT_ID, limit: 0 });
    expect(calls[1]?.args).toMatchObject({ params: { limit: 1 } });
  });

  it('omits the next offset on the last page and reads a blank query as none', async () => {
    const { client, calls } = fakeClient({ members: [fakeMember()], total: 1 });

    const result = await readChatMembers(client, { chatId: CHAT_ID, query: '  ' });

    expect(result.nextOffset).toBeUndefined();
    expect(calls[0]?.args).toMatchObject({ params: { query: undefined, type: undefined, offset: 0, limit: 100 } });
  });

  it('rejects a non-string or over-long query, an unknown filter and a negative offset', async () => {
    const { client } = fakeClient();

    await expect(readChatMembers(client, { chatId: CHAT_ID, query: 42 })).rejects.toMatchObject({ status: 400 });
    await expect(readChatMembers(client, { chatId: CHAT_ID, query: 'x'.repeat(257) })).rejects.toMatchObject({ status: 400 });
    await expect(readChatMembers(client, { chatId: CHAT_ID, filter: 'everyone' })).rejects.toMatchObject({ status: 400 });
    await expect(readChatMembers(client, { chatId: CHAT_ID, offset: -1 })).rejects.toMatchObject({ status: 400 });
  });
});

describe('setChatMemberRole', () => {
  it('promotes with the named rights and rank, then reads the member back', async () => {
    const readBack = fakeMember({ status: 'admin', permissions: { _: 'chatAdminRights', banUsers: true } });
    const { client, calls } = fakeClient({ readBack });

    const result = await setChatMemberRole(client, {
      chatId: CHAT_ID,
      userId: USER_ID,
      admin: true,
      rights: { banUsers: true, pinMessages: true },
      rank: 'Boss',
    });

    const edit = calls.find((call) => call.method === 'editAdminRights');
    expect(edit?.args).toEqual({
      chatId: CHAT_ID,
      userId: USER_ID,
      rights: {
        changeInfo: false,
        deleteMessages: false,
        pinMessages: true,
        banUsers: true,
        addAdmins: false,
        anonymous: false,
      },
      rank: 'Boss',
    });
    expect(result.chatMember).toBe(true);
    expect(result.member?.role).toBe('admin');
    expect(result.member?.adminRights?.banUsers).toBe(true);
  });

  it('promotes with the default rights when none are named', async () => {
    const { client, calls } = fakeClient();

    await setChatMemberRole(client, { chatId: CHAT_ID, userId: USER_ID, admin: true });

    const edit = calls.find((call) => call.method === 'editAdminRights');
    expect(edit?.args).toMatchObject({
      rights: { changeInfo: false, deleteMessages: true, pinMessages: true, banUsers: false, addAdmins: false, anonymous: false },
    });
    expect(edit?.args).not.toMatchObject({ rank: expect.anything() });
  });

  it('demotes with every right off', async () => {
    const { client, calls } = fakeClient();

    await setChatMemberRole(client, { chatId: CHAT_ID, userId: USER_ID, admin: false, rights: { banUsers: true } });

    const edit = calls.find((call) => call.method === 'editAdminRights');
    expect(edit?.args).toMatchObject({
      rights: { changeInfo: false, deleteMessages: false, pinMessages: false, banUsers: false, addAdmins: false, anonymous: false },
    });
  });

  it('answers member null when the read-back fails, without failing the write', async () => {
    const { client } = fakeClient({ readBackFails: true });

    const result = await setChatMemberRole(client, { chatId: CHAT_ID, userId: USER_ID, admin: true });

    expect(result.member).toBeNull();
  });

  it('refuses the write before Telegram when the account may not manage members', async () => {
    const { client, calls } = fakeClient({ chat: fakeChat({ isCreator: false }) });

    await expect(setChatMemberRole(client, { chatId: CHAT_ID, userId: USER_ID, admin: true })).rejects.toMatchObject({
      status: 403,
    });
    expect(calls.some((call) => call.method === 'editAdminRights')).toBe(false);
  });

  it('answers 404 for a chat Telegram no longer offers', async () => {
    const { client } = fakeClient({ chat: null });

    await expect(setChatMemberRole(client, { chatId: CHAT_ID, userId: USER_ID, admin: true })).rejects.toMatchObject({
      status: 404,
    });
  });

  it('rejects a chat id handed over as the member and an over-long rank', async () => {
    const { client } = fakeClient();

    await expect(setChatMemberRole(client, { chatId: CHAT_ID, userId: CHAT_ID, admin: true })).rejects.toMatchObject({
      status: 400,
    });
    await expect(setChatMemberRole(client, { chatId: CHAT_ID, userId: USER_ID, admin: true, rank: 'x'.repeat(17) })).rejects.toMatchObject({
      status: 400,
    });
    await expect(setChatMemberRole(client, { chatId: CHAT_ID, userId: USER_ID, admin: true, rights: 'all' })).rejects.toMatchObject({
      status: 400,
    });
    await expect(
      setChatMemberRole(client, { chatId: CHAT_ID, userId: USER_ID, admin: true, rights: { banUsers: 'yes' } }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(setChatMemberRole(client, { chatId: CHAT_ID, userId: USER_ID, admin: true, rights: [] })).rejects.toMatchObject({
      status: 400,
    });
  });
});

describe('the management gate', () => {
  it('admits a banUsers administrator and a basic group administrator', async () => {
    const byRight = fakeClient({ chat: fakeChat({ isCreator: false, banUsers: true }) });
    await expect(setChatMemberBanned(byRight.client, { chatId: CHAT_ID, userId: USER_ID, banned: true })).resolves.toBeDefined();

    const basic = fakeClient({ chat: fakeChat({ chatType: 'group', isCreator: false, isAdmin: true }) });
    await expect(setChatMemberBanned(basic.client, { chatId: CHAT_ID, userId: USER_ID, banned: true })).resolves.toBeDefined();
  });

  it('refuses a plain member and a min peer', async () => {
    const plain = fakeClient({ chat: fakeChat({ isCreator: false }) });
    await expect(setChatMemberBanned(plain.client, { chatId: CHAT_ID, userId: USER_ID, banned: true })).rejects.toMatchObject({
      status: 403,
    });

    const min = fakeClient({ chat: fakeChat({ isMin: true }) });
    await expect(setChatMemberBanned(min.client, { chatId: CHAT_ID, userId: USER_ID, banned: true })).rejects.toMatchObject({
      status: 403,
    });

    const outsider = fakeClient({ chat: fakeChat({ isCreator: false, isMember: false, banUsers: true }) });
    await expect(setChatMemberBanned(outsider.client, { chatId: CHAT_ID, userId: USER_ID, banned: true })).rejects.toMatchObject({
      status: 403,
    });
  });
});

describe('setChatMemberRestricted', () => {
  it('restricts with the default mute when no permissions are named', async () => {
    const { client, calls } = fakeClient();

    await setChatMemberRestricted(client, { chatId: CHAT_ID, userId: USER_ID, restricted: true });

    const restrict = calls.find((call) => call.method === 'restrictChatMember');
    expect(restrict?.args).toMatchObject({
      chatId: CHAT_ID,
      userId: USER_ID,
      restrictions: { sendMessages: true, sendPlain: true, sendMedia: false, viewMessages: false },
    });
  });

  it('fans the named permissions out over the per-subtype banned rights', async () => {
    const { client, calls } = fakeClient();

    await setChatMemberRestricted(client, {
      chatId: CHAT_ID,
      userId: USER_ID,
      restricted: true,
      permissions: { sendMessages: true, sendMedia: false, sendStickers: false, sendReactions: false },
    });

    const restrict = calls.find((call) => call.method === 'restrictChatMember');
    expect(restrict?.args).toMatchObject({
      restrictions: {
        sendMessages: false,
        sendPlain: false,
        sendMedia: true,
        sendPhotos: true,
        sendVoices: true,
        sendStickers: true,
        sendGifs: true,
        sendReactions: true,
        embedLinks: false,
        inviteUsers: false,
      },
    });
  });

  it('lifts every restriction with an empty record when unrestricting', async () => {
    const { client, calls } = fakeClient();

    await setChatMemberRestricted(client, { chatId: CHAT_ID, userId: USER_ID, restricted: false });

    const restrict = calls.find((call) => call.method === 'restrictChatMember');
    expect(restrict?.args).toEqual({ chatId: CHAT_ID, userId: USER_ID, restrictions: {} });
  });

  it('rejects a permissions record that is not an object', async () => {
    const { client } = fakeClient();

    await expect(
      setChatMemberRestricted(client, { chatId: CHAT_ID, userId: USER_ID, restricted: true, permissions: 7 }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      setChatMemberRestricted(client, {
        chatId: CHAT_ID,
        userId: USER_ID,
        restricted: true,
        permissions: { sendMessages: 'yes' },
      }),
    ).rejects.toMatchObject({ status: 400 });
  });
});

describe('RPC registration', () => {
  it('dispatches each member method to its engine function', async () => {
    const { client, calls } = fakeClient({ members: [fakeMember()], readBack: fakeMember({ status: 'admin' }) });
    const context = { client } as never;

    const list = await dialogsRpcMethods.getChatMembers.run(context, { chatId: CHAT_ID });
    expect(list).toMatchObject({ members: [{ role: 'member' }], total: 1 });

    await dialogsRpcMethods.setChatMemberRole.run(context, { chatId: CHAT_ID, userId: USER_ID, admin: true });
    await dialogsRpcMethods.setChatMemberRestricted.run(context, { chatId: CHAT_ID, userId: USER_ID, restricted: true });
    await dialogsRpcMethods.setChatMemberBanned.run(context, { chatId: CHAT_ID, userId: USER_ID, banned: true });
    await dialogsRpcMethods.kickChatMember.run(context, { chatId: CHAT_ID, userId: USER_ID });

    expect(calls.map((call) => call.method)).toEqual(
      expect.arrayContaining(['editAdminRights', 'restrictChatMember', 'banChatMember', 'kickChatMember']),
    );
  });
});

describe('setChatMemberBanned and kickChatMemberFromChat', () => {
  it('bans and unbans through the participant calls', async () => {
    const { client, calls } = fakeClient();

    await setChatMemberBanned(client, { chatId: CHAT_ID, userId: USER_ID, banned: true });
    await setChatMemberBanned(client, { chatId: CHAT_ID, userId: USER_ID, banned: false });

    expect(calls.filter((call) => call.method === 'banChatMember')).toEqual([
      { method: 'banChatMember', args: { chatId: CHAT_ID, participantId: USER_ID } },
    ]);
    expect(calls.filter((call) => call.method === 'unbanChatMember')).toEqual([
      { method: 'unbanChatMember', args: { chatId: CHAT_ID, participantId: USER_ID } },
    ]);
  });

  it('kicks and answers the read-back member', async () => {
    const { client, calls } = fakeClient({ readBack: fakeMember({ status: 'left' }) });

    const result = await kickChatMemberFromChat(client, { chatId: CHAT_ID, userId: USER_ID });

    expect(calls.some((call) => call.method === 'kickChatMember')).toBe(true);
    expect(result.member).toBeNull();
  });
});
