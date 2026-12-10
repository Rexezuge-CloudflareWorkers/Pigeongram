import 'fake-indexeddb/auto';
import { act, renderHook } from '@testing-library/react';
import { createElement } from 'react';
import type { ReactNode } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  dropChat,
  dropComments,
  dropDeletedMessages,
  dropPinned,
  dropScheduled,
  getCacheStats,
  claimCacheOwner,
  purgeAll,
  purgeKind,
  pruneToLimit,
  readComments,
  readContacts,
  readDialogs,
  readPage,
  readPinned,
  readScheduled,
  readProfile,
  readStickerLibrary,
  readThread,
  readPack,
  resetCache,
  useCacheUsage,
  writeComments,
  writeContacts,
  writeDialogs,
  writePack,
  writePage,
  writePinned,
  writeScheduled,
  writeProfile,
  writeStickerLibrary,
  writeThread,
} from '../../apps/web/src/cache';
import { cacheAll, cacheClear, cacheDelete, cacheGet, cachePut, openCacheDb, OWNER_KEY, resetCacheDb } from '../../apps/web/src/cache/db';
import {
  approxSize,
  entryInfo,
  evictionOrder,
  evictionPlan,
  isDialogList,
  isProfile,
  isStickerLibrary,
  MAX_THREAD_MESSAGES,
  sanitizeThread,
} from '../../apps/web/src/cache/policy';
import { DEFAULT_PREFERENCES, normalizePreferences, ttlMs } from '../../apps/web/src/cache/preferences';
import {
  CACHE_SIZE_OPTIONS,
  cacheLimitBytes,
  formatCacheSize,
  getCacheSize,
  setCacheKind,
  setCacheOwner,
  setCachePreference,
  setCacheSize,
  subscribeCacheSize,
  useCacheSize,
} from '../../apps/web/src/cache/settings';
import { CACHE_CONFIG_MESSAGE, CACHE_PURGE_MESSAGE, cacheOwner, postCacheConfig, postCachePurge } from '../../apps/web/src/cache/sw-bridge';
import { useDialogCache } from '../../apps/web/src/useDialogCache';
import type { ChatThread } from '../../apps/web/src/thread-state';
import type { ChatDto, DialogDto, MeDto, MessageDto, ProfileDto, StickerLibraryDto } from '../../apps/web/src/types';

const CHAT: ChatDto = {
  id: 2,
  kind: 'user',
  title: 'Bob',
  username: 'bob',
  photo: null,
  canSendMessages: true,
  canDeleteMessages: true,
  canPinMessages: true,
  canLeave: false,
  canBlock: false,
  canSetAutoDelete: false,
  canEditProfile: false,
  presence: null,
};

const ME: MeDto = { id: 1, firstName: 'Me', lastName: null, username: null, phone: null, photo: null };

function message(id: number): MessageDto {
  return {
    id,
    chatId: 2,
    groupedId: null,
    senderId: 1,
    senderName: 'Me',
    senderPhoto: null,
    outgoing: true,
    date: 1000 + id,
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
  };
}

function thread(): ChatThread {
  return {
    chat: CHAT,
    topicId: null,
    messages: [message(1), message(2), message(3)],
    readInboxMaxId: 3,
    readOutboxMaxId: 3,
    unreadDividerId: null,
    focusMessageId: null,
    hasMoreOlder: false,
    windowEndId: 3,
    latestMessageId: 3,
    newMessageIds: new Set([2]),
    pinnedMessage: null,
  };
}

function dialog(): DialogDto {
  return {
    chat: CHAT,
    lastMessage: null,
    unread: 0,
    readInboxMaxId: 3,
    readOutboxMaxId: 3,
    pinned: false,
    muted: false,
    archived: false,
    autoDeletePeriodSeconds: null,
  };
}

function profile(): ProfileDto {
  return {
    id: 2,
    kind: 'user',
    title: 'Bob',
    username: 'bob',
    about: 'Hi',
    photo: null,
    membersCount: null,
    autoDeletePeriodSeconds: null,
  };
}

function library(): StickerLibraryDto {
  return { recent: [], faved: [], sets: [] };
}

beforeEach(async () => {
  localStorage.clear();
  setCacheSize(100);
  await resetCache();
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await resetCache();
  localStorage.clear();
});

describe('cache policy', () => {
  it('measures UTF-8 bytes and survives values JSON cannot serialise', () => {
    expect(approxSize({ text: 'hello' })).toBeGreaterThan(0);
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(approxSize(circular)).toBe(0);
  });

  it('keeps only the newest messages and drops live-only fields', () => {
    const many = thread();
    many.messages = Array.from({ length: MAX_THREAD_MESSAGES + 10 }, (_, index) => message(index + 1));
    many.focusMessageId = 9;
    const stored = sanitizeThread(many);
    expect(stored.messages).toHaveLength(MAX_THREAD_MESSAGES);
    expect(stored.messages[0].id).toBe(11);
    expect(stored.focusMessageId).toBeNull();
    expect(stored.newMessageIds.size).toBe(0);
  });

  it('validates the shapes it stores', () => {
    expect(isDialogList([dialog()])).toBe(true);
    expect(isDialogList({})).toBe(false);
    expect(isDialogList([{}])).toBe(false);
    expect(isProfile(profile())).toBe(true);
    expect(isProfile({})).toBe(false);
    expect(isStickerLibrary(library())).toBe(true);
    expect(isStickerLibrary({})).toBe(false);
  });

  it('evicts cheap entries first and the least recently used within a kind', () => {
    const entries = [
      entryInfo('dialogs', { key: 'snapshot', value: null, size: 10, savedAt: 0, accessedAt: 5 }),
      entryInfo('threads', { key: '2', value: null, size: 10, savedAt: 0, accessedAt: 9 }),
      entryInfo('threads', { key: '3', value: null, size: 10, savedAt: 0, accessedAt: 2 }),
      entryInfo('stickers', { key: 'library', value: null, size: 10, savedAt: 0, accessedAt: 99 }),
    ];
    expect(evictionOrder(entries).map((entry) => `${entry.store}:${entry.key}`)).toEqual([
      'stickers:library',
      'threads:3',
      'threads:2',
      'dialogs:snapshot',
    ]);
    expect(evictionPlan(entries, 40, 40)).toEqual([]);
    expect(evictionPlan(entries, 40, 20).map((entry) => entry.key)).toEqual(['library', '3']);
  });
});

describe('cache adapter', () => {
  it('writes, reads and deletes one record', async () => {
    expect(await openCacheDb()).not.toBeNull();
    const record = { key: 'k', value: { hello: 'world' }, size: 5, savedAt: 1, accessedAt: 1 };
    expect(await cachePut('profiles', record)).toBe(true);
    expect(await cacheGet('profiles', 'k')).toEqual(record);
    expect(await cacheAll('profiles')).toHaveLength(1);
    expect(await cacheDelete('profiles', 'k')).toBe(true);
    expect(await cacheGet('profiles', 'k')).toBeNull();
  });

  it('clears every store and drops the connection on reset', async () => {
    await cachePut('profiles', { key: 'k', value: profile(), size: 5, savedAt: 1, accessedAt: 1 });
    await cachePut('meta', { key: 'meta', value: { totalBytes: 5, schema: 1 }, size: 0, savedAt: 1, accessedAt: 1 });
    await cacheClear();
    expect(await cacheAll('profiles')).toEqual([]);
    expect(await cacheAll('meta')).toEqual([]);
    await resetCacheDb();
    expect(await cacheGet('profiles', 'k')).toBeNull();
  });
});

describe('cache store', () => {
  it('purges a store another account wrote before the first paint', async () => {
    const now = Date.now();
    await cachePut('meta', { key: OWNER_KEY, value: '1', size: 0, savedAt: now, accessedAt: now });
    await writeThread(thread());

    await claimCacheOwner('2');

    expect(await readThread(2)).toBeNull();
    expect((await cacheGet<string>('meta', OWNER_KEY))?.value).toBe('2');
  });

  it('keeps the store when the same account boots again', async () => {
    const now = Date.now();
    await cachePut('meta', { key: OWNER_KEY, value: '1', size: 0, savedAt: now, accessedAt: now });
    await writeThread(thread());

    await claimCacheOwner('1');

    expect(await readThread(2)).not.toBeNull();
    expect((await cacheGet<string>('meta', OWNER_KEY))?.value).toBe('1');
  });

  it('round-trips the dialog snapshot with its owner', async () => {
    expect(await readDialogs()).toBeNull();
    await writeDialogs([dialog()], [], ME);
    const stored = await readDialogs();
    expect(stored?.dialogs).toHaveLength(1);
    expect(stored?.me).toEqual(ME);
  });

  it('stores a sanitised thread window and refuses one that cannot paint', async () => {
    await writeThread(thread());
    const stored = await readThread(2);
    expect(stored?.messages.map((entry) => entry.id)).toEqual([1, 2, 3]);
    expect(stored?.newMessageIds.size).toBe(0);

    await writeThread({ ...thread(), focusMessageId: 42 });
    expect(await readThread(2)).not.toBeNull(); // the older, cacheable entry survives
    await resetCache();
    await writeThread({ ...thread(), focusMessageId: 42 });
    expect(await readThread(2)).toBeNull();
  });

  it('keys thread windows by topic and falls back to the legacy plain key', async () => {
    // A topic window lives under its composite key only.
    await writeThread({ ...thread(), topicId: 5 });
    expect((await readThread(2, 5))?.topicId).toBe(5);
    expect(await readThread(2, null)).toBeNull();
    expect(await readThread(2, 6)).toBeNull();
    expect(await cacheGet('threads', '2:5')).not.toBeNull();

    // A plain write goes to the new `:0` key, never the legacy plain key.
    await resetCache();
    await writeThread(thread());
    expect(await cacheGet('threads', '2:0')).not.toBeNull();
    expect(await cacheGet('threads', '2')).toBeNull();

    // A legacy record under the plain key still paints a plain reopen.
    await resetCache();
    const now = Date.now();
    await cachePut('threads', { key: '2', value: { ...thread(), topicId: undefined }, size: 10, savedAt: now, accessedAt: now });
    const legacy = await readThread(2);
    expect(legacy?.messages.map((entry) => entry.id)).toEqual([1, 2, 3]);
    expect(legacy?.topicId).toBeNull();
    // ...but never a topic reopen.
    expect(await readThread(2, 5)).toBeNull();
  });

  it('forgets every topic window of a chat on drop and prunes deleted ids across topics', async () => {
    await writeThread({ ...thread(), topicId: 5 });
    await writeThread(thread());
    await dropDeletedMessages(2, [2]);
    expect((await readThread(2, 5))?.messages.map((entry) => entry.id)).toEqual([1, 3]);
    expect((await readThread(2))?.messages.map((entry) => entry.id)).toEqual([1, 3]);

    await dropChat(2);
    expect(await readThread(2, 5)).toBeNull();
    expect(await readThread(2)).toBeNull();
  });

  it('drops corrupt profile and sticker entries instead of serving them', async () => {
    await writeProfile(profile());
    expect(await readProfile(2)).toEqual(profile());
    await cachePut('profiles', { key: '2', value: {}, size: 2, savedAt: 1, accessedAt: 1 });
    expect(await readProfile(2)).toBeNull();
    expect(await cacheGet('profiles', '2')).toBeNull();

    await writeStickerLibrary(library());
    expect(await readStickerLibrary()).toEqual(library());
    await cachePut('stickers', { key: 'library', value: {}, size: 2, savedAt: 1, accessedAt: 1 });
    expect(await readStickerLibrary()).toBeNull();
  });

  it('stops reading and writing when the size is off', async () => {
    await writeDialogs([dialog()], [], ME);
    setCacheSize(0);
    expect(await readDialogs()).toBeNull();
    await writeDialogs([dialog(), dialog()], [], ME);
    expect(cacheLimitBytes()).toBe(0);
    setCacheSize(100);
    expect(await readDialogs()).not.toBeNull();
  });

  it('evicts the cheapest entries when the cap shrinks', async () => {
    await cachePut('stickers', {
      key: 'library',
      value: library(),
      size: 30 * 1024 * 1024,
      savedAt: 1,
      accessedAt: 1,
    });
    setCacheSize(25);
    await pruneToLimit();
    expect(await cacheGet('stickers', 'library')).toBeNull();
    setCacheSize(100);
  });

  it('counts stored media once, against the same cap', async () => {
    // The service worker writes the media half and adds it to the shared
    // total. The page must not count it again, or the worker evicts about
    // twice the media the reader allowed.
    await cachePut('media', {
      key: '/user/file?chatId=2&messageId=3',
      value: { blob: new Blob(['video']), mime: 'video/mp4', etag: null },
      size: 20 * 1024 * 1024,
      savedAt: Date.now(),
      accessedAt: Date.now(),
    });
    await writeProfile(profile());

    const stats = await getCacheStats();
    expect(stats.entries.media.bytes).toBe(20 * 1024 * 1024);
    expect(stats.used).toBe(stats.entries.media.bytes + stats.entries.profiles.bytes);

    // Pruning must know about the media too: a smaller cap drops it first,
    // and the message window it sits under stays.
    setCacheSize(25);
    await pruneToLimit();
    expect(await cacheGet('media', '/user/file?chatId=2&messageId=3')).not.toBeNull();
    expect(await readProfile(2)).toEqual(profile());
    setCacheSize(100);
  });

  it('evicts stored media before the structured projections when the cap shrinks', async () => {
    await cachePut('media', {
      key: '/user/file?chatId=2&messageId=4',
      value: { blob: new Blob(['video']), mime: 'video/mp4', etag: null },
      size: 30 * 1024 * 1024,
      savedAt: Date.now(),
      accessedAt: Date.now(),
    });
    // The chat list outranks media in the eviction order, so the media goes
    // first even though it is the smaller half of the stored bytes here.
    await writeDialogs([dialog()], [], ME);
    setCacheSize(25);
    await pruneToLimit();
    expect(await cacheGet('media', '/user/file?chatId=2&messageId=4')).toBeNull();
    expect(await readDialogs()).not.toBeNull();
    setCacheSize(100);
  });

  it('purges everything and reports the new usage', async () => {
    const { result } = renderHook(() => useCacheUsage());
    await act(async () => {
      await writeProfile(profile());
    });
    await vi.waitFor(() => expect(result.current).toBeGreaterThan(0));
    await act(async () => {
      await purgeAll();
    });
    expect(result.current).toBe(0);
    expect(await readProfile(2)).toBeNull();
  });
});

describe('cache failures', () => {
  it('falls back to no cache when IndexedDB refuses to open', async () => {
    vi.stubGlobal('indexedDB', {
      open: () => {
        throw new Error('blocked');
      },
      deleteDatabase: () => {
        throw new Error('blocked');
      },
    });
    await resetCacheDb();
    expect(await openCacheDb()).toBeNull();
    expect(await cacheGet('profiles', 'k')).toBeNull();
    expect(await cacheAll('profiles')).toEqual([]);
    expect(await cachePut('profiles', { key: 'k', value: profile(), size: 1, savedAt: 1, accessedAt: 1 })).toBe(false);
    expect(await cacheDelete('profiles', 'k')).toBe(false);
    await cacheClear();
  });

  it('reports a failed transaction instead of throwing', async () => {
    const bad = { key: 'bad', value: { nope: () => {} }, size: 1, savedAt: 1, accessedAt: 1 };
    expect(await cachePut('profiles', bad as never)).toBe(false);
    expect(await cacheGet('missing' as never, 'k')).toBeNull();
    expect(await cacheDelete('missing' as never, 'k')).toBe(false);
    await expect(cacheClear(['missing'] as never)).resolves.toBeUndefined();
  });

  it('takes the no-cache path when IndexedDB is absent', async () => {
    await resetCacheDb();
    vi.stubGlobal('indexedDB', undefined);
    expect(await openCacheDb()).toBeNull();
    expect(await cacheGet('profiles', 'k')).toBeNull();
    expect(await cacheAll('profiles')).toEqual([]);
    expect(await cachePut('profiles', { key: 'k', value: profile(), size: 1, savedAt: 1, accessedAt: 1 })).toBe(false);
    expect(await cacheDelete('profiles', 'k')).toBe(false);
    await cacheClear();
  });
});

describe('dialog cache hook', () => {
  it('paints a snapshot owned by this account and refuses another one', async () => {
    await writeDialogs([dialog()], [], ME);
    const commit = vi.fn();
    const onHydrated = vi.fn();
    const ready = { current: false };
    const { result } = renderHook(() => useDialogCache({ me: ME, main: [], archived: [], readyRef: ready, commit, onHydrated }));

    await act(async () => {
      await result.current.hydrate(2);
    });
    expect(commit).not.toHaveBeenCalled();
    await act(async () => {
      await result.current.hydrate(1);
    });
    expect(commit).toHaveBeenCalledWith([dialog()], []);
    expect(onHydrated).toHaveBeenCalledOnce();
    expect(ready.current).toBe(true);
  });
});

describe('cache settings', () => {
  it('persists the choice and rejects a value outside the options', () => {
    expect(CACHE_SIZE_OPTIONS).toContain(100);
    setCacheSize(50);
    expect(getCacheSize()).toBe(50);
    expect(localStorage.getItem('pigeongram-cache-size')).toBe('50');
    expect(cacheLimitBytes()).toBe(50 * 1024 * 1024);
    localStorage.setItem('pigeongram-cache-size', '999');
    setCacheSize(100);
    // A fresh module read would fall back; the live value only changes by API.
    expect(getCacheSize()).toBe(100);
  });

  it('announces changes to subscribers and drives the hook', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeCacheSize(listener);
    const { result } = renderHook(() => useCacheSize());
    act(() => setCacheSize(25));
    expect(listener).toHaveBeenCalledOnce();
    expect(result.current).toBe(25);
    unsubscribe();
    act(() => setCacheSize(100));
    expect(listener).toHaveBeenCalledOnce();
  });

  it('formats bytes for the usage row', () => {
    expect(formatCacheSize(512)).toBe('1 KB');
    expect(formatCacheSize(2 * 1024 * 1024)).toBe('2.0 MB');
  });

  it('reads a stored choice at startup and falls back when storage throws', async () => {
    localStorage.setItem('pigeongram-cache-size', '25');
    vi.resetModules();
    const fresh = await import('../../apps/web/src/cache/settings');
    expect(fresh.getCacheSize()).toBe(25);

    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {},
    });
    vi.resetModules();
    const fallback = await import('../../apps/web/src/cache/settings');
    expect(fallback.getCacheSize()).toBe(100);
  });

  it('persists the whole preference object and keeps the legacy size key', () => {
    setCachePreference('ttl', 30);
    setCacheKind('media', false);
    const stored = JSON.parse(localStorage.getItem('pigeongram-cache-preferences') ?? '{}') as {
      ttl?: number;
      size?: number;
      kinds?: { media?: boolean };
    };
    expect(stored.ttl).toBe(30);
    expect(stored.size).toBe(100);
    expect(stored.kinds?.media).toBe(false);
    expect(localStorage.getItem('pigeongram-cache-size')).toBe('100');
    setCachePreference('ttl', 7);
    setCacheKind('media', true);
  });
});

describe('cache usage hook', () => {
  it('has a server snapshot for a render without a store', () => {
    const Reader = (): ReactNode => {
      const bytes = useCacheUsage();
      return createElement('span', null, bytes);
    };
    expect(renderToString(createElement(Reader))).toContain('0');
  });
});

describe('expanded cache projections', () => {
  it('round-trips older pages, comments, pins, scheduled messages, packs and contacts', async () => {
    await writePage({ chatId: 2, anchorId: 10, messages: [message(8), message(9)], hasMoreOlder: true });
    expect((await readPage(2, 10))?.messages.map((entry) => entry.id)).toEqual([8, 9]);

    await writeComments({
      chatId: 2,
      postId: 9,
      comments: [message(11)],
      count: 1,
      nextOffset: null,
      discussionChatId: null,
      discussionMessageId: null,
      commands: [],
    });
    expect((await readComments(2, 9))?.comments.map((entry) => entry.id)).toEqual([11]);

    await writePinned({ chatId: 2, messages: [message(12)], nextOffsetId: 13 });
    expect((await readPinned(2))?.nextOffsetId).toBe(13);

    await writeScheduled(2, [message(14)]);
    expect((await readScheduled(2))?.map((entry) => entry.id)).toEqual([14]);

    const set = {
      id: '42',
      accessHash: '7',
      shortName: 'pigeons',
      title: 'Pigeons',
      kind: 'sticker' as const,
      count: 1,
      installed: true,
      thumb: null,
      stickers: [],
    };
    await writePack(set);
    expect((await readPack(set))?.title).toBe('Pigeons');

    await writeContacts([CHAT]);
    expect((await readContacts())?.map((chat) => chat.id)).toEqual([2]);
  });

  it('keeps a topic pinned list beside the whole chat list', async () => {
    await writePinned({ chatId: 2, topicId: 9, messages: [message(12)], nextOffsetId: 13 });
    expect((await readPinned(2, 9))?.nextOffsetId).toBe(13);
    expect(await readPinned(2)).toBeNull();
    expect(await readPinned(2, 1)).toBeNull();
    expect(await readPinned(2, 10)).toBeNull();

    // General is the whole chat, so it shares the plain key and paint.
    await writePinned({ chatId: 2, messages: [message(3)], nextOffsetId: null });
    expect((await readPinned(2, 1))?.messages.map((entry) => entry.id)).toEqual([3]);

    await dropPinned(2);
    expect(await readPinned(2, 9)).toBeNull();
    expect(await readPinned(2)).toBeNull();
  });

  it('drops one projection at a time', async () => {
    await dropComments(2, 9);
    await dropPinned(2);
    await dropScheduled(2);
    expect(await getCacheStats()).toEqual(
      expect.objectContaining({ entries: expect.objectContaining({ comments: { count: 0, bytes: 0 } }) }),
    );
  });

  it('drops a projection whose kind is switched off and restores it later', async () => {
    await writeProfile(profile());
    expect(await readProfile(2)).toEqual(profile());
    setCacheKind('profiles', false);
    expect(await readProfile(2)).toBeNull();
    await purgeKind('profiles');
    await writeProfile(profile());
    setCacheKind('profiles', true);
    expect(await readProfile(2)).toBeNull();
    await writeProfile(profile());
    expect(await readProfile(2)).toEqual(profile());
  });

  it('expires an entry past the chosen freshness window', async () => {
    await writeProfile(profile());
    await cachePut('profiles', {
      key: '2',
      value: profile(),
      size: 2,
      savedAt: Date.now() - 8 * 24 * 60 * 60 * 1000,
      accessedAt: Date.now(),
    });
    expect(await readProfile(2)).toBeNull();
    expect(await cacheGet('profiles', '2')).toBeNull();
  });

  it('drops stale projections when the schema changes', async () => {
    await writeProfile(profile());
    await cachePut('meta', { key: 'meta', value: { totalBytes: 1, schema: 1 }, size: 0, savedAt: 1, accessedAt: 1 });
    const stats = await getCacheStats();
    expect(stats.used).toBe(0);
    expect(await readProfile(2)).toBeNull();
  });

  it('reports per-kind counts and clears one kind on request', async () => {
    await writeProfile(profile());
    await writePinned({ chatId: 2, messages: [message(3)], nextOffsetId: null });
    const stats = await getCacheStats();
    expect(stats.entries.profiles.count).toBe(1);
    expect(stats.entries.pinned.count).toBe(1);
    expect(stats.limit).toBe(100 * 1024 * 1024);
    await purgeKind('pinned');
    expect((await getCacheStats()).entries.pinned.count).toBe(0);
    expect(await readProfile(2)).toEqual(profile());
  });

  it('prunes deleted ids from the stored window and its older pages', async () => {
    await writeThread(thread());
    await writePage({ chatId: 2, anchorId: 1, messages: [message(1)], hasMoreOlder: false });
    await dropDeletedMessages(2, [2]);
    expect((await readThread(2))?.messages.map((entry) => entry.id)).toEqual([1, 3]);
    await dropDeletedMessages(2, [1, 2, 3]);
    expect(await readThread(2)).toBeNull();
    expect(await readPage(2, 1)).toBeNull();
  });

  it('tolerates an empty deletion and a page that is not a window', async () => {
    await writeThread(thread());
    await cachePut('pages', { key: '2:99', value: { nope: true }, size: 1, savedAt: 1, accessedAt: 1 });
    await dropDeletedMessages(2, []);
    expect((await readThread(2))?.messages).toHaveLength(3);
    await dropDeletedMessages(2, [5]);
    expect((await readThread(2))?.messages).toHaveLength(3);
    expect(await cacheGet('pages', '2:99')).not.toBeNull();

    await resetCache();
    await writePage({ chatId: 2, anchorId: 4, messages: [message(1), message(2)], hasMoreOlder: false });
    await dropDeletedMessages(2, [2]);
    expect((await readPage(2, 4))?.messages.map((entry) => entry.id)).toEqual([1]);
  });

  it('drops every projection of a chat whose history was deleted', async () => {
    await writeThread(thread());
    await writePage({ chatId: 2, anchorId: 1, messages: [message(1)], hasMoreOlder: false });
    await writeComments({
      chatId: 2,
      postId: 9,
      comments: [message(1)],
      count: 1,
      nextOffset: null,
      discussionChatId: null,
      discussionMessageId: null,
      commands: [],
    });
    await writePinned({ chatId: 2, messages: [message(1)], nextOffsetId: null });
    await writeScheduled(2, [message(1)]);
    await writeProfile(profile());
    await writeDialogs([dialog()], [], ME);
    await writeContacts([CHAT]);

    await dropChat(2);

    expect(await readThread(2)).toBeNull();
    expect(await readPage(2, 1)).toBeNull();
    expect(await readComments(2, 9)).toBeNull();
    expect(await readPinned(2)).toBeNull();
    expect(await readScheduled(2)).toBeNull();
    expect(await readProfile(2)).toBeNull();
    expect((await readDialogs())?.dialogs).toEqual([]);
    expect(await readContacts()).toEqual([]);
  });
});

describe('cache preference normalization', () => {
  it('keeps each valid field and falls back on the rest', () => {
    expect(normalizePreferences(null)).toEqual(DEFAULT_PREFERENCES);
    const result = normalizePreferences({
      size: 25,
      ttl: 999,
      messages: 50,
      kinds: { media: false, dialogs: 'not a boolean' },
    });
    expect(result.size).toBe(25);
    expect(result.ttl).toBe(DEFAULT_PREFERENCES.ttl);
    expect(result.messages).toBe(50);
    expect(result.kinds.media).toBe(false);
    expect(result.kinds.dialogs).toBe(true);
    expect(ttlMs(1)).toBe(24 * 60 * 60 * 1000);
  });

  it('falls back when the stored preference document is malformed', async () => {
    localStorage.setItem('pigeongram-cache-preferences', '{not json');
    vi.resetModules();
    const fresh = await import('../../apps/web/src/cache/settings');
    expect(fresh.getCacheSize()).toBe(100);
    localStorage.removeItem('pigeongram-cache-preferences');
  });

  it('hands the identity and the choices to the active worker', () => {
    const postMessage = vi.fn();
    vi.stubGlobal('navigator', { serviceWorker: { controller: { postMessage } } });
    postCacheConfig({ ...DEFAULT_PREFERENCES }, '7');
    expect(cacheOwner()).toBe('7');
    expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: CACHE_CONFIG_MESSAGE, ownerId: '7' }));
    postCachePurge();
    expect(postMessage).toHaveBeenCalledWith({ type: CACHE_PURGE_MESSAGE });
    setCacheOwner('9');
    setCacheOwner(null);
    expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({ ownerId: null }));
  });
});
