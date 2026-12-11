import { Chat, ForumTopic, PeersIndex } from '@mtcute/core';
import type { Message, tl } from '@mtcute/core';
import type { TelegramClient } from '@mtcute/core/client.js';
import { describe, expect, it } from 'vitest';
import { toChatDto } from '../../packages/backend-services/src/session/dto-chat';
import { toTopicDto, topicsRpcMethods } from '../../packages/backend-services/src/session/rpc-topics';
import {
  createTopic,
  deleteTopicHistory,
  editTopic,
  reorderPinnedTopics,
  setGeneralTopicHidden,
  setTopicClosed,
  setTopicPinned,
  topicWriteRpcMethods,
} from '../../packages/backend-services/src/session/rpc-topic-writes';

/**
The forum-topic writes: the `canManageTopics` gate answered before Telegram
is touched, the parameter bounds, each write's mtcute call, and the
create/edit answers read back by id (with the minimal fallback when the
read-back comes back empty).
*/

const CHAT_ID = -10_031;
const CREATED_AT = 1_700_000_000;

const rawCreator = {
  _: 'user',
  id: 1,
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
  firstName: 'Ada',
  lastName: 'Lovelace',
} as unknown as tl.RawUser;

const rawForum = {
  _: 'channel',
  id: 31,
  title: 'Forum Team',
  megagroup: true,
  forum: true,
  broadcast: false,
  date: CREATED_AT,
  accessHash: 31_000,
} as unknown as tl.RawChannel;

const peers = PeersIndex.from({ users: [rawCreator], chats: [rawForum] });

function rawTopic(overrides: Partial<tl.RawForumTopic> = {}): tl.RawForumTopic {
  return {
    _: 'forumTopic',
    id: 42,
    date: CREATED_AT,
    peer: { _: 'peerChannel', channelId: 31 },
    title: 'News',
    iconColor: 7_322_096,
    topMessage: 50,
    readInboxMaxId: 49,
    readOutboxMaxId: 48,
    unreadCount: 0,
    unreadMentionsCount: 0,
    unreadReactionsCount: 0,
    unreadPollVotesCount: 0,
    fromId: { _: 'peerUser', userId: 1 },
    notifySettings: { _: 'peerNotifySettings', silent: false },
    ...overrides,
  } as tl.RawForumTopic;
}

function fakeTopic(overrides: Partial<tl.RawForumTopic> = {}): ForumTopic {
  return new ForumTopic(rawTopic(overrides), peers, new Map());
}

function serviceMessage(overrides: Record<string, unknown> = {}): Message {
  return { id: 77, date: new Date(CREATED_AT * 1000), replyToMessage: null, ...overrides } as unknown as Message;
}

interface FakeClientOptions {
  chat?: unknown;
  byId?: (ForumTopic | null)[];
  byIdThrows?: boolean;
  created?: Message;
}

function fakeClient(options: FakeClientOptions = {}): {
  client: TelegramClient;
  calls: { method: string; args: unknown }[];
} {
  const calls: { method: string; args: unknown }[] = [];
  const record =
    (method: string, answer: unknown) =>
    async (...args: unknown[]): Promise<unknown> => {
      calls.push({ method, args });
      return answer;
    };
  const client = {
    getChat: async (chatId: unknown) => {
      calls.push({ method: 'getChat', args: chatId });
      if (options.chat === null) throw new Error('no such chat');
      return options.chat ?? new Chat({ ...rawForum, creator: true } as unknown as tl.RawChannel);
    },
    createForumTopic: record('createForumTopic', options.created ?? serviceMessage()),
    editForumTopic: record('editForumTopic', serviceMessage()),
    toggleForumTopicClosed: record('toggleForumTopicClosed', serviceMessage()),
    toggleForumTopicPinned: record('toggleForumTopicPinned', undefined),
    reorderPinnedForumTopics: record('reorderPinnedForumTopics', undefined),
    deleteForumTopicHistory: record('deleteForumTopicHistory', undefined),
    toggleGeneralTopicHidden: record('toggleGeneralTopicHidden', serviceMessage()),
    getForumTopicsById: options.byIdThrows
      ? async (...args: unknown[]): Promise<unknown> => {
          calls.push({ method: 'getForumTopicsById', args });
          throw new Error('read-back failed');
        }
      : record('getForumTopicsById', options.byId ?? [fakeTopic({ id: 77, title: 'Fresh Topic' })]),
  } as unknown as TelegramClient;
  return { client, calls };
}

function chatWith(overrides: Record<string, unknown>): Chat {
  return new Chat({ ...rawForum, ...overrides } as unknown as tl.RawChannel);
}

describe('canManageTopics', () => {
  it('answers true for the creator and a manageTopics administrator of a forum supergroup', () => {
    expect(toChatDto(chatWith({ creator: true })).canManageTopics).toBe(true);
    expect(toChatDto(chatWith({ adminRights: { _: 'chatAdminRights', manageTopics: true } })).canManageTopics).toBe(true);
  });

  it('answers false for a plain member, an administrator without the right, and a non-member', () => {
    expect(toChatDto(chatWith({})).canManageTopics).toBe(false);
    expect(toChatDto(chatWith({ adminRights: { _: 'chatAdminRights', pinMessages: true } })).canManageTopics).toBe(false);
    expect(toChatDto(chatWith({ creator: true, left: true })).canManageTopics).toBe(false);
  });

  it('answers false for a min peer, a monoforum, and a non-forum supergroup', () => {
    expect(toChatDto(chatWith({ creator: true, min: true })).canManageTopics).toBe(false);
    expect(toChatDto(chatWith({ creator: true, monoforum: true })).canManageTopics).toBe(false);
    expect(toChatDto(chatWith({ creator: true, forum: false })).canManageTopics).toBe(false);
  });
});

describe('toTopicDto isGeneralHidden', () => {
  it('carries the raw hidden flag, defaulting false when Telegram sent none', () => {
    expect(toTopicDto(fakeTopic({ id: 1, hidden: true })).isGeneralHidden).toBe(true);
    expect(toTopicDto(fakeTopic({})).isGeneralHidden).toBe(false);
  });
});

describe('the write gate', () => {
  it('refuses 403 before any write call when the account may not manage topics', async () => {
    const { client, calls } = fakeClient({ chat: chatWith({}) });

    await expect(createTopic(client, { chatId: CHAT_ID, title: 'News' })).rejects.toMatchObject({ status: 403 });
    await expect(setTopicPinned(client, { chatId: CHAT_ID, topicId: 42, pinned: true })).rejects.toMatchObject({
      status: 403,
    });
    expect(calls.map((call) => call.method)).toEqual(['getChat', 'getChat']);
  });

  it('answers 404 for a chat Telegram no longer offers, before any write call', async () => {
    const { client, calls } = fakeClient({ chat: null });

    await expect(deleteTopicHistory(client, { chatId: CHAT_ID, topicId: 42 })).rejects.toMatchObject({ status: 404 });
    expect(calls.map((call) => call.method)).toEqual(['getChat']);
  });
});

describe('parameter validation', () => {
  it('bounds the title: required, trimmed, at most 128 characters', async () => {
    const { client, calls } = fakeClient();

    await expect(createTopic(client, { chatId: CHAT_ID, title: ' '.repeat(3) })).rejects.toMatchObject({ status: 400 });
    await expect(createTopic(client, { chatId: CHAT_ID, title: 'x'.repeat(129) })).rejects.toMatchObject({ status: 400 });
    await expect(editTopic(client, { chatId: CHAT_ID, topicId: 42 })).rejects.toMatchObject({ status: 400 });
    expect(calls.some((call) => call.method === 'createForumTopic' || call.method === 'editForumTopic')).toBe(false);

    await createTopic(client, { chatId: CHAT_ID, title: '  News  ' });
    expect(calls).toContainEqual({ method: 'createForumTopic', args: [{ chatId: CHAT_ID, title: 'News' }] });
  });

  it('bounds the icon colour to the RGB palette values', async () => {
    const { client, calls } = fakeClient();

    // A small integer (an old bridge constant, never a wire colour) is refused.
    await expect(createTopic(client, { chatId: CHAT_ID, title: 'News', iconColor: 6 })).rejects.toMatchObject({
      status: 400,
    });
    // ForumTopic.COLOR_RED verbatim, as mtcute forwards it to `icon_color`.
    await createTopic(client, { chatId: CHAT_ID, title: 'News', iconColor: 16_478_047 });
    expect(calls).toContainEqual({
      method: 'createForumTopic',
      args: [{ chatId: CHAT_ID, title: 'News', icon: 16_478_047 }],
    });
  });

  it('requires a positive topic id and boolean flags', async () => {
    const { client, calls } = fakeClient();

    await expect(editTopic(client, { chatId: CHAT_ID, topicId: 0, title: 'News' })).rejects.toMatchObject({ status: 400 });
    await expect(setTopicClosed(client, { chatId: CHAT_ID, topicId: 42, closed: 'yes' })).rejects.toMatchObject({
      status: 400,
    });
    expect(calls.some((call) => call.method !== 'getChat')).toBe(false);
  });

  it('de-duplicates a reorder keeping first occurrence, and caps it at 100', async () => {
    const { client, calls } = fakeClient();

    await expect(reorderPinnedTopics(client, { chatId: CHAT_ID, topicIds: [] })).rejects.toMatchObject({ status: 400 });
    await expect(reorderPinnedTopics(client, { chatId: CHAT_ID, topicIds: [0] })).rejects.toMatchObject({ status: 400 });
    await expect(
      reorderPinnedTopics(client, { chatId: CHAT_ID, topicIds: Array.from({ length: 101 }, (_, index) => index + 1) }),
    ).rejects.toMatchObject({ status: 400 });

    await reorderPinnedTopics(client, { chatId: CHAT_ID, topicIds: [3, 1, 3, 2, 1] });
    expect(calls).toContainEqual({
      method: 'reorderPinnedForumTopics',
      args: [{ chatId: CHAT_ID, order: [3, 1, 2] }],
    });
  });
});

describe('the writes', () => {
  it('creates through mtcute and answers the topic read back by id', async () => {
    const { client, calls } = fakeClient();

    const result = await createTopic(client, { chatId: CHAT_ID, title: 'Fresh Topic', iconColor: 7_322_096 });

    expect(calls).toContainEqual({
      method: 'createForumTopic',
      args: [{ chatId: CHAT_ID, title: 'Fresh Topic', icon: 7_322_096 }],
    });
    expect(calls).toContainEqual({ method: 'getForumTopicsById', args: [CHAT_ID, [77]] });
    expect(result.topic).toMatchObject({ id: 77, title: 'Fresh Topic' });
  });

  it('falls back to a minimal topic when the create read-back is empty', async () => {
    const { client } = fakeClient({ byId: [null] });

    const result = await createTopic(client, { chatId: CHAT_ID, title: 'Fresh Topic', iconColor: 7_322_096 });

    expect(result.topic).toEqual({
      id: 77,
      title: 'Fresh Topic',
      iconColor: 7_322_096,
      isClosed: false,
      isPinned: false,
      isGeneralHidden: false,
      creatorId: null,
      creatorName: null,
      date: CREATED_AT * 1000,
      lastMessage: null,
      lastReadInboxId: 0,
      unreadCount: 0,
      unreadMentionsCount: 0,
      draftText: null,
    });
  });

  it('falls back to a minimal topic when the create read-back throws', async () => {
    const { client, calls } = fakeClient({ byIdThrows: true });

    const result = await createTopic(client, { chatId: CHAT_ID, title: 'Fresh Topic', iconColor: 7_322_096 });

    expect(calls).toContainEqual({ method: 'getForumTopicsById', args: [CHAT_ID, [77]] });
    expect(result.topic).toMatchObject({ id: 77, title: 'Fresh Topic', iconColor: 7_322_096, lastMessage: null });
  });

  it('prefers the service message reply thread id for the created topic', async () => {
    const { client, calls } = fakeClient({
      byId: [fakeTopic({ id: 99 })],
      created: serviceMessage({ replyToMessage: { threadId: 99 } }),
    });

    const result = await createTopic(client, { chatId: CHAT_ID, title: 'Threaded' });

    expect(calls).toContainEqual({ method: 'getForumTopicsById', args: [CHAT_ID, [99]] });
    expect(result.topic.id).toBe(99);
  });

  it('edits the title and answers the topic read back', async () => {
    const { client, calls } = fakeClient({ byId: [fakeTopic({ id: 42, title: 'Renamed' })] });

    const result = await editTopic(client, { chatId: CHAT_ID, topicId: 42, title: 'Renamed' });

    expect(calls).toContainEqual({
      method: 'editForumTopic',
      args: [{ chatId: CHAT_ID, topicId: 42, title: 'Renamed' }],
    });
    expect(result.topic).toMatchObject({ id: 42, title: 'Renamed' });
  });

  it('falls back to a minimal topic when the edit read-back is empty', async () => {
    const { client } = fakeClient({ byId: [null] });

    const result = await editTopic(client, { chatId: CHAT_ID, topicId: 42, title: 'Renamed' });

    expect(result.topic).toEqual({
      id: 42,
      title: 'Renamed',
      iconColor: null,
      isClosed: false,
      isPinned: false,
      isGeneralHidden: false,
      creatorId: null,
      creatorName: null,
      date: CREATED_AT * 1000,
      lastMessage: null,
      lastReadInboxId: 0,
      unreadCount: 0,
      unreadMentionsCount: 0,
      draftText: null,
    });
  });

  it('closes, pins, deletes and hides General through their mtcute calls', async () => {
    const { client, calls } = fakeClient();

    await expect(setTopicClosed(client, { chatId: CHAT_ID, topicId: 42, closed: true })).resolves.toEqual({ ok: true });
    await expect(setTopicPinned(client, { chatId: CHAT_ID, topicId: 42, pinned: false })).resolves.toEqual({ ok: true });
    await expect(deleteTopicHistory(client, { chatId: CHAT_ID, topicId: 42 })).resolves.toEqual({ ok: true });
    await expect(setGeneralTopicHidden(client, { chatId: CHAT_ID, hidden: true })).resolves.toEqual({ ok: true });

    expect(calls).toContainEqual({
      method: 'toggleForumTopicClosed',
      args: [{ chatId: CHAT_ID, topicId: 42, closed: true }],
    });
    expect(calls).toContainEqual({
      method: 'toggleForumTopicPinned',
      args: [{ chatId: CHAT_ID, topicId: 42, pinned: false }],
    });
    expect(calls).toContainEqual({ method: 'deleteForumTopicHistory', args: [CHAT_ID, 42] });
    expect(calls).toContainEqual({ method: 'toggleGeneralTopicHidden', args: [{ chatId: CHAT_ID, hidden: true }] });
  });
});

describe('RPC registration', () => {
  it('classifies every write as non-batchable beside the batchable read', () => {
    expect(topicsRpcMethods.getTopics.readOnly).toBe(true);
    for (const method of Object.values(topicWriteRpcMethods)) {
      expect(method.readOnly).toBe(false);
    }
    expect(Object.keys(topicWriteRpcMethods).sort()).toEqual([
      'createTopic',
      'deleteTopicHistory',
      'editTopic',
      'reorderPinnedTopics',
      'setGeneralTopicHidden',
      'setTopicClosed',
      'setTopicPinned',
    ]);
  });

  it('dispatches each write method to its engine function', async () => {
    const { client, calls } = fakeClient();
    const context = { client } as never;

    await expect(topicWriteRpcMethods.createTopic.run(context, { chatId: CHAT_ID, title: 'News' })).resolves.toMatchObject({
      topic: { id: 77 },
    });
    await expect(topicWriteRpcMethods.editTopic.run(context, { chatId: CHAT_ID, topicId: 42, title: 'Renamed' })).resolves.toMatchObject({
      topic: { id: 77 },
    });
    await expect(topicWriteRpcMethods.setTopicClosed.run(context, { chatId: CHAT_ID, topicId: 42, closed: true })).resolves.toEqual({
      ok: true,
    });
    await expect(topicWriteRpcMethods.setTopicPinned.run(context, { chatId: CHAT_ID, topicId: 42, pinned: true })).resolves.toEqual({
      ok: true,
    });
    await expect(topicWriteRpcMethods.reorderPinnedTopics.run(context, { chatId: CHAT_ID, topicIds: [42] })).resolves.toEqual({
      ok: true,
    });
    await expect(topicWriteRpcMethods.deleteTopicHistory.run(context, { chatId: CHAT_ID, topicId: 42 })).resolves.toEqual({ ok: true });
    await expect(topicWriteRpcMethods.setGeneralTopicHidden.run(context, { chatId: CHAT_ID, hidden: true })).resolves.toEqual({
      ok: true,
    });

    expect(calls.map((call) => call.method)).toEqual(
      expect.arrayContaining([
        'createForumTopic',
        'editForumTopic',
        'toggleForumTopicClosed',
        'toggleForumTopicPinned',
        'reorderPinnedForumTopics',
        'deleteForumTopicHistory',
        'toggleGeneralTopicHidden',
      ]),
    );
  });
});
