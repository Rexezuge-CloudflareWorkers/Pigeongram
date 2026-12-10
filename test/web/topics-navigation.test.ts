import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchTopics } from '../../apps/web/src/api/chats';
import { searchMessages } from '../../apps/web/src/api/search';
import { fetchChatScreen, fetchPinnedMessages, readHistory } from '../../apps/web/src/api/threads';
import type { CommentsController } from '../../apps/web/src/comments-controller';
import type { Route } from '../../apps/web/src/routes';
import type { ThreadController } from '../../apps/web/src/thread-controller';
import type { ChatDto, DialogDto, MessageDto } from '../../apps/web/src/types';
import { useChatNavigation } from '../../apps/web/src/useChatNavigation';

/**
Forum navigation: a forum chat without a topic shows the topics list instead
of opening a thread, a topic route opens the topic-filtered thread, and a
plain post link into a forum replaces itself with the topic route once the
read names the post's topic.
*/

const FORUM_ID = -100_999;

function forumChat(overrides: Partial<ChatDto> = {}): ChatDto {
  return {
    id: FORUM_ID,
    kind: 'supergroup',
    title: 'Team Forum',
    username: 'teamforum',
    photo: null,
    canSendMessages: true,
    canDeleteMessages: true,
    canPinMessages: true,
    canLeave: true,
    canBlock: false,
    canSetAutoDelete: false,
    canEditProfile: false,
    presence: null,
    ...overrides,
  };
}

function dialog(chatDto: ChatDto): DialogDto {
  return {
    chat: chatDto,
    lastMessage: null,
    unread: 0,
    readInboxMaxId: 0,
    readOutboxMaxId: 0,
    pinned: false,
    muted: false,
    archived: false,
    autoDeletePeriodSeconds: null,
  };
}

function message(id: number, overrides: Partial<MessageDto> = {}): MessageDto {
  return {
    id,
    chatId: FORUM_ID,
    groupedId: null,
    senderId: 2,
    senderName: 'Bob',
    senderPhoto: null,
    outgoing: false,
    date: 1_700_000_000_000 + id,
    pinned: false,
    editDate: null,
    text: `message ${id}`,
    entities: [],
    reactions: [],
    service: false,
    media: null,
    webPage: null,
    poll: null,
    markup: null,
    replyKeyboard: null,
    reply: null,
    forward: null,
    views: null,
    comments: null,
    ...overrides,
  };
}

interface Harness {
  apply: (route: Route) => Promise<void>;
  open: ReturnType<typeof vi.fn>;
  closeThread: ReturnType<typeof vi.fn>;
  replaceTo: ReturnType<typeof vi.fn>;
  onTopicsView: ReturnType<typeof vi.fn>;
}

function harness(chatDto: ChatDto, openedMessages: MessageDto[], listed = true): Harness {
  const open = vi.fn(async () => ({ messages: openedMessages, comments: null, commentsError: null }));
  const closeThread = vi.fn();
  const threads = {
    thread: null,
    open,
    close: closeThread,
  } as unknown as ThreadController;
  const comments = { close: vi.fn(), open: vi.fn() } as unknown as CommentsController;
  const onTopicsView = vi.fn();
  const replaceTo = vi.fn();
  const { result } = renderHook(() =>
    useChatNavigation({
      findDialog: () => dialog(chatDto),
      threads,
      comments,
      onTopicsView,
      isListed: () => listed,
      topicInfo: () => ({ title: 'News', lastReadInboxId: 4 }),
    }),
  );
  const apply = async (route: Route): Promise<void> => {
    await act(async () => {
      await result.current(route, { force: false, replaceTo });
    });
  };
  return { apply, open, closeThread, replaceTo, onTopicsView };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('forum chat navigation', () => {
  it('shows the topics list for a forum chat without a topic, and opens no thread', async () => {
    const forum = forumChat({ isForum: true });
    const nav = harness(forum, []);

    await nav.apply({ view: 'chat', chatId: FORUM_ID, postId: null, topicId: null });

    expect(nav.onTopicsView).toHaveBeenCalledWith(forum);
    expect(nav.open).not.toHaveBeenCalled();
    expect(nav.closeThread).toHaveBeenCalledTimes(1);
  });

  it('keeps an unlisted forum (a preview) on its thread instead of the topics list', async () => {
    const forum = forumChat({ isForum: true });
    const nav = harness(forum, [message(1)], false);

    await nav.apply({ view: 'chat', chatId: FORUM_ID, postId: null, topicId: null });

    expect(nav.onTopicsView).toHaveBeenCalledWith(null);
    expect(nav.open).toHaveBeenCalledTimes(1);
  });

  it('opens a plain chat route as a thread, as before', async () => {
    const plain = forumChat({ isForum: false });
    const nav = harness(plain, [message(1)]);

    await nav.apply({ view: 'chat', chatId: FORUM_ID, postId: null, topicId: null });

    expect(nav.onTopicsView).toHaveBeenCalledWith(null);
    expect(nav.open).toHaveBeenCalledTimes(1);
  });

  it('opens a topic route with its topic, title and watermark', async () => {
    const forum = forumChat({ isForum: true });
    const nav = harness(forum, [message(3, { topicId: 10 })]);

    await nav.apply({ view: 'chat', chatId: FORUM_ID, postId: null, topicId: 10 });

    expect(nav.onTopicsView).toHaveBeenCalledWith(null);
    expect(nav.open).toHaveBeenCalledWith(expect.objectContaining({ chat: forum }), {
      topicId: 10,
      topicTitle: 'News',
      topicReadInboxMaxId: 4,
    });
  });

  it('replaces a plain post route with the topic route once the read names a topic', async () => {
    const forum = forumChat({ isForum: true });
    const nav = harness(forum, [message(42, { topicId: 10 })]);

    await nav.apply({ view: 'chat', chatId: FORUM_ID, postId: 42, topicId: null });

    expect(nav.replaceTo).toHaveBeenCalledWith({ view: 'chat', chatId: FORUM_ID, postId: 42, topicId: 10 });
  });

  it('leaves a General-topic post on the plain route', async () => {
    const forum = forumChat({ isForum: true });
    const nav = harness(forum, [message(42, { topicId: 1 })]);

    await nav.apply({ view: 'chat', chatId: FORUM_ID, postId: 42, topicId: null });

    expect(nav.replaceTo).not.toHaveBeenCalled();
  });
});

describe('topics bridge client', () => {
  function sentBody(fetchMock: ReturnType<typeof vi.fn>, index = 0): { method: string; params?: Record<string, unknown> } {
    const [, init] = fetchMock.mock.calls[index] as unknown as [string, RequestInit];
    return JSON.parse(init.body as string) as { method: string; params?: Record<string, unknown> };
  }

  it('sends getTopics with its params', async () => {
    const fetchMock = vi.fn(() => Response.json({ topics: [], count: 0, nextOffset: null }, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(fetchTopics({ chatId: FORUM_ID, limit: 100, offsetDate: 1, offsetId: 2, offsetTopic: 3 })).resolves.toEqual({
      topics: [],
      count: 0,
      nextOffset: null,
    });
    expect(sentBody(fetchMock)).toEqual({
      method: 'getTopics',
      params: { chatId: FORUM_ID, limit: 100, offsetDate: 1, offsetId: 2, offsetTopic: 3 },
    });
  });

  it('passes a positive topicId into the batched history read, and omits a plain one', async () => {
    const replies = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      void init;
      return Response.json({ results: [{ ok: true, result: { messages: [] } }] }, { status: 200 });
    });
    vi.stubGlobal('fetch', replies);

    await fetchChatScreen(FORUM_ID, null, { topicId: 10, withPinned: false });
    const first = JSON.parse((replies.mock.calls[0] as [string, RequestInit])[1].body as string) as {
      method: string;
      params: { calls: { method: string; params: Record<string, unknown> }[] };
    };
    expect(first.method).toBe('batch');
    expect(first.params.calls[0]).toEqual({ method: 'getHistory', params: { chatId: FORUM_ID, topicId: 10 } });

    await fetchChatScreen(FORUM_ID, null, { withPinned: false });
    const second = JSON.parse((replies.mock.calls[1] as [string, RequestInit])[1].body as string) as {
      params: { calls: { method: string; params: Record<string, unknown> }[] };
    };
    expect(second.params.calls[0]).toEqual({ method: 'getHistory', params: { chatId: FORUM_ID } });
  });

  it('sends a topic-scoped pinned read and in-chat search, and omits General', async () => {
    const fetchMock = vi.fn(() => Response.json({ messages: [] }, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await fetchPinnedMessages(FORUM_ID, { limit: 5, topicId: 10 });
    expect(sentBody(fetchMock)).toEqual({
      method: 'getPinnedMessages',
      params: { chatId: FORUM_ID, limit: 5, topicId: 10 },
    });

    await fetchPinnedMessages(FORUM_ID, { limit: 5, topicId: 1 });
    expect(sentBody(fetchMock, 1).params).toEqual({ chatId: FORUM_ID, limit: 5 });

    await searchMessages(FORUM_ID, 'ada', { topicId: 10 });
    expect(sentBody(fetchMock, 2).params).toEqual({ chatId: FORUM_ID, query: 'ada', limit: 50, topicId: 10 });

    await searchMessages(FORUM_ID, 'ada', { topicId: 1 });
    expect(sentBody(fetchMock, 3).params).toEqual({ chatId: FORUM_ID, query: 'ada', limit: 50 });
  });

  it('batches the banner pin read with the topic, and plain at General', async () => {
    const fetchMock = vi.fn(() =>
      Response.json(
        {
          results: [
            { ok: true, result: { messages: [] } },
            { ok: true, result: { messages: [] } },
          ],
        },
        { status: 200 },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    await fetchChatScreen(FORUM_ID, null, { topicId: 10 });
    const topicCalls = (sentBody(fetchMock).params as unknown as { calls: Array<Record<string, unknown>> }).calls;
    expect(topicCalls).toContainEqual({ method: 'getPinnedMessages', params: { chatId: FORUM_ID, limit: 1, topicId: 10 } });

    await fetchChatScreen(FORUM_ID, null, { topicId: 1 });
    const generalCalls = (sentBody(fetchMock, 1).params as unknown as { calls: Array<Record<string, unknown>> }).calls;
    expect(generalCalls).toContainEqual({ method: 'getPinnedMessages', params: { chatId: FORUM_ID, limit: 1 } });
  });

  it('sends a topic read receipt with its topic and watermark, and omits General', async () => {
    const fetchMock = vi.fn(() => Response.json({}, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await readHistory(FORUM_ID, 42, 10);
    expect(sentBody(fetchMock)).toEqual({ method: 'readHistory', params: { chatId: FORUM_ID, maxId: 42, topicId: 10 } });

    await readHistory(FORUM_ID, 42, 1);
    expect(sentBody(fetchMock, 1).params).toEqual({ chatId: FORUM_ID, maxId: 42 });

    await readHistory(FORUM_ID);
    expect(sentBody(fetchMock, 2).params).toEqual({ chatId: FORUM_ID });
  });
});
