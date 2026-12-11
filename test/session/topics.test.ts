import { ForumTopic, PeersIndex } from '@mtcute/core';
import type { tl } from '@mtcute/core';
import type { TelegramClient } from '@mtcute/core/client.js';
import { describe, expect, it } from 'vitest';
import { readTopics, toTopicDto, topicsRpcMethods } from '../../packages/backend-services/src/session/rpc-topics';

/**
The topic list: Telegram's page mapped onto the bridge DTO (with the
throwing `lastMessage` getter degraded to a null preview), the forum gate
re-checked server-side before Telegram is touched, and the pagination
cursor translated in the seconds Telegram's offset speaks.
*/

const CHAT_ID = -10_031;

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
  date: 1_700_000_000,
  accessHash: 31_000,
} as unknown as tl.RawChannel;

const peers = PeersIndex.from({ users: [rawCreator], chats: [rawForum] });

function rawTopic(overrides: Partial<tl.RawForumTopic> = {}): tl.RawForumTopic {
  return {
    _: 'forumTopic',
    id: 42,
    date: 1_700_000_000,
    peer: { _: 'peerChannel', channelId: 31 },
    title: 'News',
    iconColor: 7_322_096,
    topMessage: 50,
    readInboxMaxId: 49,
    readOutboxMaxId: 48,
    unreadCount: 3,
    unreadMentionsCount: 1,
    unreadReactionsCount: 0,
    unreadPollVotesCount: 0,
    fromId: { _: 'peerUser', userId: 1 },
    notifySettings: { _: 'peerNotifySettings', silent: false },
    ...overrides,
  } as tl.RawForumTopic;
}

const rawLastMessage = {
  _: 'message',
  id: 50,
  peerId: { _: 'peerChannel', channelId: 31 },
  fromId: { _: 'peerUser', userId: 1 },
  date: 1_700_000_500,
  message: 'latest',
  out: false,
} as unknown as tl.RawMessage;

function fakeTopic(overrides: Partial<tl.RawForumTopic> = {}, withLastMessage = true): ForumTopic {
  const messages = withLastMessage ? new Map([[50, rawLastMessage as unknown as tl.TypeMessage]]) : new Map();
  return new ForumTopic(rawTopic(overrides), peers, messages as Map<number, tl.TypeMessage>);
}

interface FakeClientOptions {
  chat?: unknown;
  topics?: ForumTopic[];
  total?: number;
  next?: { date: number; id: number; topic: number };
}

function fakeClient(options: FakeClientOptions = {}): {
  client: TelegramClient;
  calls: { method: string; args: unknown }[];
} {
  const calls: { method: string; args: unknown }[] = [];
  const topics = options.topics ?? [];
  const client = {
    getChat: async (chatId: unknown) => {
      calls.push({ method: 'getChat', args: chatId });
      if (options.chat === null) throw new Error('no such chat');
      return options.chat ?? { isMin: false, isForum: true };
    },
    getForumTopics: async (chatId: unknown, params: unknown) => {
      calls.push({ method: 'getForumTopics', args: { chatId, params } });
      const page = [...topics] as ForumTopic[] & { total: number; next?: { date: number; id: number; topic: number } };
      page.total = options.total ?? topics.length;
      if (options.next !== undefined) page.next = options.next;
      return page;
    },
  } as unknown as TelegramClient;
  return { client, calls };
}

describe('toTopicDto', () => {
  it('carries the topic, its creator, its counts and its draft', () => {
    const dto = toTopicDto(
      fakeTopic({
        closed: true,
        pinned: true,
        draft: { _: 'draftMessage', message: 'half typed', date: 1_700_000_900 } as tl.RawDraftMessage,
      }),
    );

    expect(dto).toMatchObject({
      id: 42,
      title: 'News',
      iconColor: 7_322_096,
      isClosed: true,
      isPinned: true,
      creatorId: 1,
      creatorName: 'Ada Lovelace',
      // Creation in milliseconds, from the raw seconds.
      date: 1_700_000_000_000,
      // The raw inbox watermark — mtcute's getter docs swap the pair.
      lastReadInboxId: 49,
      unreadCount: 3,
      unreadMentionsCount: 1,
      draftText: 'half typed',
    });
    expect(dto.lastMessage).toMatchObject({ id: 50, text: 'latest', topicId: 1 });
  });

  it('keeps the creator id off the raw peer when the creator getter throws', () => {
    const topic = {
      raw: rawTopic(),
      date: new Date(1_700_000_000_000),
      get creator(): never {
        throw new Error('creator not in index');
      },
      get lastMessage(): never {
        throw new Error('top message not carried');
      },
      get draftMessage(): never {
        throw new Error('draft not carried');
      },
    } as unknown as ForumTopic;

    const dto = toTopicDto(topic);

    expect(dto.creatorId).toBe(1);
    expect(dto.creatorName).toBeNull();
    expect(dto.lastMessage).toBeNull();
    expect(dto.draftText).toBeNull();
  });

  it('answers null preview and draft when the top message and draft are absent', () => {
    const dto = toTopicDto(fakeTopic({}, false));

    expect(dto.lastMessage).toBeNull();
    expect(dto.draftText).toBeNull();
    expect(dto.isClosed).toBe(false);
    expect(dto.isPinned).toBe(false);
  });
});

describe('readTopics', () => {
  it('passes the query, the offset triple and the clamped limit to Telegram', async () => {
    const { client, calls } = fakeClient({ topics: [fakeTopic()] });

    const result = await readTopics(client, {
      chatId: CHAT_ID,
      query: 'news',
      offsetDate: 1_699_000_000,
      offsetId: 40,
      offsetTopic: 41,
      limit: 500,
    });

    expect(calls).toContainEqual({
      method: 'getForumTopics',
      args: { chatId: CHAT_ID, params: { query: 'news', offset: { date: 1_699_000_000, id: 40, topic: 41 }, limit: 100 } },
    });
    expect(result.count).toBe(1);
    expect(result.topics).toHaveLength(1);
  });

  it('defaults the limit and omits an un-named query and offset', async () => {
    const { client, calls } = fakeClient();

    await readTopics(client, { chatId: CHAT_ID });
    await readTopics(client, { chatId: CHAT_ID, limit: 0 });

    expect(calls.filter((call) => call.method === 'getForumTopics')).toEqual([
      { method: 'getForumTopics', args: { chatId: CHAT_ID, params: { limit: 100 } } },
      { method: 'getForumTopics', args: { chatId: CHAT_ID, params: { limit: 1 } } },
    ]);
  });

  it('carries mtcute’s next offset verbatim, in seconds', async () => {
    const { client } = fakeClient({ topics: [fakeTopic()], total: 250, next: { date: 1_700_000_500, id: 50, topic: 42 } });

    const result = await readTopics(client, { chatId: CHAT_ID });

    expect(result.count).toBe(250);
    expect(result.nextOffset).toEqual({ date: 1_700_000_500, id: 50, topic: 42 });
  });

  it('derives the next offset from the last topic when the page carries none', async () => {
    const { client } = fakeClient({ topics: [fakeTopic()] });

    const result = await readTopics(client, { chatId: CHAT_ID });

    // The last message's raw date in seconds, its id and the topic id.
    expect(result.nextOffset).toEqual({ date: 1_700_000_500, id: 50, topic: 42 });
  });

  it('falls back to the topic creation date when its last message throws', async () => {
    const { client } = fakeClient({ topics: [fakeTopic({}, false)] });

    const result = await readTopics(client, { chatId: CHAT_ID });

    expect(result.topics[0].lastMessage).toBeNull();
    expect(result.nextOffset).toEqual({ date: 1_700_000_000, id: 50, topic: 42 });
  });

  it('answers a null cursor for an empty page', async () => {
    const { client } = fakeClient({ total: 0 });

    const result = await readTopics(client, { chatId: CHAT_ID });

    expect(result).toEqual({ topics: [], count: 0, nextOffset: null });
  });

  it('refuses a resolved non-forum chat before Telegram is touched', async () => {
    const { client, calls } = fakeClient({ chat: { isMin: false, isForum: false } });

    await expect(readTopics(client, { chatId: CHAT_ID })).rejects.toMatchObject({ status: 404 });
    expect(calls.some((call) => call.method === 'getForumTopics')).toBe(false);
  });

  it('lets a min peer and an unresolved chat proceed to Telegram', async () => {
    const minPeer = fakeClient({ chat: { isMin: true, isForum: false } });
    await expect(readTopics(minPeer.client, { chatId: CHAT_ID })).resolves.toEqual({ topics: [], count: 0, nextOffset: null });

    const unknown = fakeClient({ chat: null });
    await expect(readTopics(unknown.client, { chatId: CHAT_ID })).resolves.toEqual({ topics: [], count: 0, nextOffset: null });
  });

  it('rejects a non-enum query and a negative offset before Telegram is touched', async () => {
    const { client, calls } = fakeClient();

    await expect(readTopics(client, { chatId: CHAT_ID, query: 42 })).rejects.toMatchObject({ status: 400 });
    await expect(readTopics(client, { chatId: CHAT_ID, offsetId: -1 })).rejects.toMatchObject({ status: 400 });
    expect(calls.some((call) => call.method === 'getForumTopics')).toBe(false);
  });
});

describe('RPC registration', () => {
  it('classifies the read as batchable and dispatches it', async () => {
    expect(topicsRpcMethods.getTopics.readOnly).toBe(true);

    const { client, calls } = fakeClient({ topics: [fakeTopic()] });
    const context = { client } as never;
    const result = (await topicsRpcMethods.getTopics.run(context, { chatId: CHAT_ID })) as { topics: Array<{ id: number }> };

    expect(result.topics.map((topic) => topic.id)).toEqual([42]);
    expect(calls.some((call) => call.method === 'getForumTopics')).toBe(true);
  });
});
