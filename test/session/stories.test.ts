import type { Peer, PeerStories, Photo, Story, Video } from '@mtcute/core';
import type { TelegramClient } from '@mtcute/core/client.js';
import { describe, expect, it } from 'vitest';
import type { TelegramDriver } from '../../packages/backend-services/src/session/driver';
import type { DownloadParams } from '../../packages/backend-services/src/session/media-stream';
import type { MessageMediaOptions } from '../../packages/backend-services/src/session/media';
import { streamMessageMedia } from '../../packages/backend-services/src/session/media';
import { fileResponse } from '../../packages/backend-services/src/session/media-routes';
import { MediaTargetCache } from '../../packages/backend-services/src/session/media-targets';
import { rpcErrorToEngineError } from '../../packages/backend-services/src/session/rpc-errors';
import {
  getPeerStories,
  getStories,
  markStoriesRead,
  storiesRpcMethods,
  toPeerStoriesDto,
  toStoryDto,
} from '../../packages/backend-services/src/session/stories';
import { StoryMediaRegistry } from '../../packages/backend-services/src/session/story-media-registry';

/**
The stories reads: mtcute's stories mapped onto the bridge DTOs (dates in
milliseconds, media registered and named by its minted id), the page cursor
passed through, a missing story hydrated by id, and the story-media file
streamed through the ordinary message-media path.
*/

const CHAT_ID = 42;
const SIZE = 10_000;

const fakePeer = {
  id: CHAT_ID,
  type: 'user',
  displayName: 'Ada Lovelace',
  username: 'ada',
  photo: null,
  isBot: false,
  isSelf: false,
  isMin: false,
  raw: {},
} as unknown as Peer;

const fakePhoto = {
  type: 'photo',
  width: 1080,
  height: 1350,
  fileSize: SIZE,
  thumbnails: [],
} as unknown as Photo;

const fakeVideo = {
  type: 'video',
  width: 720,
  height: 1280,
  duration: 15,
  mimeType: 'video/mp4',
  fileSize: SIZE,
  thumbnails: [{ isVideo: false, fileSize: 50 }],
} as unknown as Video;

function fakeStory(overrides: Record<string, unknown> = {}): Story {
  return {
    id: 7,
    date: new Date(1_700_000_000_000),
    expireDate: new Date(1_700_086_400_000),
    caption: 'Hello Ada',
    entities: [{ offset: 6, length: 3, kind: 'mention', params: { kind: 'mention' } }],
    media: fakePhoto,
    visibility: 'public',
    isMy: false,
    isPinned: true,
    isContentProtected: false,
    ...overrides,
  } as unknown as Story;
}

function fakePeerStories(stories: Story[], maxReadId = 5): PeerStories {
  return { peer: fakePeer, maxReadId, stories } as unknown as PeerStories;
}

interface FakeClientOptions {
  page?: { peerStories: PeerStories[]; hasMore: boolean; next: string; total: number };
  peerStories?: PeerStories;
  byId?: Story[];
  readIds?: number[];
}

function fakeClient(options: FakeClientOptions = {}): {
  client: TelegramClient;
  calls: { method: string; args: unknown }[];
} {
  const calls: { method: string; args: unknown }[] = [];
  const client = {
    getAllStories: async (params: unknown) => {
      calls.push({ method: 'getAllStories', args: params });
      return options.page ?? { peerStories: [], hasMore: false, next: '', total: 0 };
    },
    getPeerStories: async (chatId: unknown) => {
      calls.push({ method: 'getPeerStories', args: chatId });
      return options.peerStories ?? fakePeerStories([]);
    },
    getStoriesById: async (chatId: unknown, storyId: unknown) => {
      calls.push({ method: 'getStoriesById', args: { chatId, storyId } });
      return options.byId ?? [];
    },
    readStories: async (chatId: unknown, maxId: unknown) => {
      calls.push({ method: 'readStories', args: { chatId, maxId } });
      return options.readIds ?? [];
    },
    downloadAsIterable: (_location: unknown, params: DownloadParams) => {
      const start = params.offset ?? 0;
      return (async function* () {
        for (let at = start; at < SIZE; at += 1000) {
          yield Uint8Array.from({ length: Math.min(1000, SIZE - at) }, (_, index) => (at + index) % 251);
        }
      })();
    },
    getMessages: async () => {
      throw new Error('a registered story file must not read a message');
    },
  } as unknown as TelegramClient;
  return { client, calls };
}

describe('toStoryDto', () => {
  it('carries a photo story with its caption entities, flags and millisecond dates', () => {
    const registry = new StoryMediaRegistry();
    const dto = toStoryDto(fakeStory(), registry);

    expect(dto).toMatchObject({
      id: 7,
      date: 1_700_000_000_000,
      expireAt: 1_700_086_400_000,
      caption: 'Hello Ada',
      entities: [{ offset: 6, length: 3, kind: 'mention' }],
      visibility: 'public',
      isMine: false,
      isPinned: true,
      isContentProtected: false,
    });
    expect(dto.media).toMatchObject({ kind: 'photo', width: 1080, height: 1350, durationMs: null });
    expect(registry.get(dto.media.mediaId)).toBe(fakePhoto);
  });

  it('registers a video story with its duration in milliseconds', () => {
    const registry = new StoryMediaRegistry();
    const dto = toStoryDto(
      fakeStory({ id: 9, media: fakeVideo, visibility: 'close_friends', isMy: true, isPinned: false, caption: null, entities: [] }),
      registry,
    );

    expect(dto.media).toMatchObject({ kind: 'video', width: 720, height: 1280, durationMs: 15_000 });
    expect(dto.visibility).toBe('close_friends');
    expect(dto.isMine).toBe(true);
    expect(dto.caption).toBeNull();
    expect(registry.get(dto.media.mediaId)).toBe(fakeVideo);
  });

  it('answers a null expiry when Telegram sent none', () => {
    const registry = new StoryMediaRegistry();
    const dto = toStoryDto(fakeStory({ expireDate: undefined }), registry);

    expect(dto.expireAt).toBeNull();
  });
});

describe('toPeerStoriesDto', () => {
  it('carries the resolved peer, the read watermark and every story', () => {
    const registry = new StoryMediaRegistry();
    const dto = toPeerStoriesDto(fakePeerStories([fakeStory(), fakeStory({ id: 8 })], 7), registry);

    expect(dto.peer).toMatchObject({ id: CHAT_ID, title: 'Ada Lovelace', kind: 'user' });
    expect(dto.maxReadId).toBe(7);
    expect(dto.stories.map((story) => story.id)).toEqual([7, 8]);
  });
});

describe('StoryMediaRegistry', () => {
  it('mints a distinct id per registration that reads the file back', () => {
    const registry = new StoryMediaRegistry();
    const first = registry.register(fakePhoto);
    const second = registry.register(fakeVideo);

    expect(first).not.toBe(second);
    expect(registry.get(first)).toBe(fakePhoto);
    expect(registry.get(second)).toBe(fakeVideo);
    expect(registry.get('nope:1')).toBeNull();
  });

  it('keeps one instance’s ids out of another’s, as a restart would', () => {
    const before = new StoryMediaRegistry();
    const after = new StoryMediaRegistry();
    const stale = before.register(fakePhoto);

    expect(after.get(stale)).toBeNull();
    expect(after.register(fakeVideo)).not.toBe(stale);
  });

  it('clears on logout without reissuing an old id', () => {
    const registry = new StoryMediaRegistry();
    const id = registry.register(fakePhoto);
    registry.clear();

    expect(registry.get(id)).toBeNull();
    expect(registry.register(fakePhoto)).not.toBe(id);
  });

  it('evicts the oldest entry once the registry is full', () => {
    const registry = new StoryMediaRegistry();
    const ids = Array.from({ length: 601 }, () => registry.register(fakePhoto));

    expect(registry.get(ids[0])).toBeNull();
    expect(registry.get(ids[1])).toBe(fakePhoto);
    expect(registry.get(ids[600])).toBe(fakePhoto);
  });
});

describe('getStories', () => {
  it('forwards the offset and the archived flag and carries the next cursor', async () => {
    const { client, calls } = fakeClient({
      page: {
        peerStories: [fakePeerStories([fakeStory()])],
        hasMore: true,
        next: 'page-2',
        total: 3,
      },
    });

    const result = await getStories(client, { offset: 'page-1', archived: true }, new StoryMediaRegistry());

    expect(calls).toEqual([{ method: 'getAllStories', args: { offset: 'page-1', archived: true } }]);
    expect(result.nextOffset).toBe('page-2');
    expect(result.total).toBe(3);
    expect(result.peerStories[0]?.stories[0]?.id).toBe(7);
  });

  it('answers a null cursor on the last page and omits an un-named offset', async () => {
    const { client, calls } = fakeClient({
      page: { peerStories: [], hasMore: false, next: 'ignored', total: 0 },
    });

    const result = await getStories(client, {}, new StoryMediaRegistry());

    expect(calls).toEqual([{ method: 'getAllStories', args: {} }]);
    expect(result).toEqual({ peerStories: [], nextOffset: null, total: 0 });
  });

  it('rejects an oversized or non-string offset and a non-boolean flag before Telegram is touched', async () => {
    const { client, calls } = fakeClient();

    await expect(getStories(client, { offset: 'x'.repeat(1025) }, new StoryMediaRegistry())).rejects.toMatchObject({ status: 400 });
    await expect(getStories(client, { offset: 42 }, new StoryMediaRegistry())).rejects.toMatchObject({ status: 400 });
    await expect(getStories(client, { archived: 'yes' }, new StoryMediaRegistry())).rejects.toMatchObject({ status: 400 });
    expect(calls).toEqual([]);
  });
});

describe('getPeerStories', () => {
  it('reads the peer’s stories through the marked id', async () => {
    const { client, calls } = fakeClient({ peerStories: fakePeerStories([fakeStory()], 7) });

    const result = await getPeerStories(client, { chatId: CHAT_ID }, new StoryMediaRegistry());

    expect(calls).toEqual([{ method: 'getPeerStories', args: CHAT_ID }]);
    expect(result.peerStories.maxReadId).toBe(7);
    expect(result.peerStories.stories.map((story) => story.id)).toEqual([7]);
  });

  it('does not hydrate a story the list already carries', async () => {
    const { client, calls } = fakeClient({ peerStories: fakePeerStories([fakeStory()]), byId: [fakeStory()] });

    const result = await getPeerStories(client, { chatId: CHAT_ID, storyId: 7 }, new StoryMediaRegistry());

    expect(calls.some((call) => call.method === 'getStoriesById')).toBe(false);
    expect(result.peerStories.stories.map((story) => story.id)).toEqual([7]);
  });

  it('hydrates a missing story by id and prepends it', async () => {
    const { client, calls } = fakeClient({
      peerStories: fakePeerStories([fakeStory({ id: 8 })]),
      byId: [fakeStory({ id: 3 })],
    });

    const result = await getPeerStories(client, { chatId: CHAT_ID, storyId: 3 }, new StoryMediaRegistry());

    expect(calls).toContainEqual({ method: 'getStoriesById', args: { chatId: CHAT_ID, storyId: 3 } });
    expect(result.peerStories.stories.map((story) => story.id)).toEqual([3, 8]);
  });

  it('returns what was read when Telegram still does not know the story', async () => {
    const { client } = fakeClient({ peerStories: fakePeerStories([fakeStory({ id: 8 })]), byId: [] });

    const result = await getPeerStories(client, { chatId: CHAT_ID, storyId: 3 }, new StoryMediaRegistry());

    expect(result.peerStories.stories.map((story) => story.id)).toEqual([8]);
  });

  it('rejects a malformed chatId and storyId before Telegram is touched', async () => {
    const { client, calls } = fakeClient();

    for (const params of [
      { chatId: '42' },
      { chatId: 0 },
      { chatId: 1.5 },
      { chatId: CHAT_ID, storyId: '7' },
      { chatId: CHAT_ID, storyId: 0 },
      { chatId: CHAT_ID, storyId: -1 },
      { chatId: CHAT_ID, storyId: 2.5 },
    ]) {
      await expect(getPeerStories(client, params, new StoryMediaRegistry())).rejects.toMatchObject({ status: 400 });
    }
    expect(calls).toEqual([]);
  });
});

describe('markStoriesRead', () => {
  it('marks the peer’s stories read up to maxId and answers the ids Telegram reports', async () => {
    const { client, calls } = fakeClient({ readIds: [6, 7] });

    const result = await markStoriesRead(client, { chatId: CHAT_ID, maxId: 7 });

    expect(calls).toEqual([{ method: 'readStories', args: { chatId: CHAT_ID, maxId: 7 } }]);
    expect(result).toEqual({ chatId: CHAT_ID, maxId: 7, ids: [6, 7] });
  });

  it('rejects a malformed chatId and maxId before Telegram is touched', async () => {
    const { client, calls } = fakeClient();

    for (const params of [
      {},
      { chatId: '42', maxId: 7 },
      { chatId: 0, maxId: 7 },
      { chatId: 1.5, maxId: 7 },
      { chatId: CHAT_ID },
      { chatId: CHAT_ID, maxId: '7' },
      { chatId: CHAT_ID, maxId: 0 },
      { chatId: CHAT_ID, maxId: -1 },
      { chatId: CHAT_ID, maxId: 2.5 },
      { chatId: CHAT_ID, maxId: NaN },
    ]) {
      await expect(markStoriesRead(client, params)).rejects.toMatchObject({ status: 400 });
    }
    expect(calls).toEqual([]);
  });
});

describe('story media through streamMessageMedia', () => {
  it('serves a registered story file’s bytes without reading a message or filling the cache', async () => {
    const registry = new StoryMediaRegistry();
    const mediaId = registry.register(fakeVideo);
    const { client } = fakeClient();
    const cache = new MediaTargetCache();

    const download = await streamMessageMedia(client, CHAT_ID, 7, { storyMediaId: mediaId }, 1024 * 1024, cache, registry);

    expect(download).toMatchObject({ mime: 'video/mp4', size: SIZE, status: 200 });
    expect((await new Response(download.stream).arrayBuffer()).byteLength).toBe(SIZE);
    expect(cache.get(CHAT_ID, 7)).toBeNull();
  });

  it('404s an unknown story-media id', async () => {
    const { client } = fakeClient();

    await expect(
      streamMessageMedia(client, CHAT_ID, 7, { storyMediaId: 'nope:9' }, 1024 * 1024, undefined, new StoryMediaRegistry()),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe('story media through /user/file', () => {
  it('streams a registered story file with no chatId/messageId, and keeps the missing-parameter 400s without one', async () => {
    const registry = new StoryMediaRegistry();
    const mediaId = registry.register(fakeVideo);
    const { client } = fakeClient();
    const calls: { chatId: number; messageId: number; options: MessageMediaOptions }[] = [];
    const driver = {
      streamMessageMedia: async (chatId: number, messageId: number, options: MessageMediaOptions = {}) => {
        calls.push({ chatId, messageId, options });
        return streamMessageMedia(client, chatId, messageId, options, 1024 * 1024, undefined, registry);
      },
    } as unknown as TelegramDriver;
    const target = (path: string) => {
      const url = new URL(`https://session-engine.internal${path}`);
      return { request: new Request(url), url };
    };

    // No chat or message is named: the registry id alone addresses the file,
    // and the placeholders reaching the driver are the story branch's zeros.
    const noIds = target(`/user/file?storyMediaId=${mediaId}`);
    const response = await fileResponse(driver, noIds.request, noIds.url);
    expect(response.status).toBe(200);
    expect((await response.arrayBuffer()).byteLength).toBe(SIZE);
    expect(calls).toEqual([{ chatId: 0, messageId: 0, options: { storyMediaId: mediaId } }]);

    // An invalid pair falls back to the same placeholders instead of failing.
    const invalid = target(`/user/file?storyMediaId=${mediaId}&chatId=abc&messageId=-5`);
    await fileResponse(driver, invalid.request, invalid.url);
    expect(calls.at(-1)).toEqual({ chatId: 0, messageId: 0, options: { storyMediaId: mediaId } });

    // A supplied pair is ignored the same way: a story has no message to address.
    const valid = target(`/user/file?storyMediaId=${mediaId}&chatId=${CHAT_ID}&messageId=7`);
    await fileResponse(driver, valid.request, valid.url);
    expect(calls.at(-1)).toEqual({ chatId: 0, messageId: 0, options: { storyMediaId: mediaId } });

    // Without `storyMediaId` the strict addressing stands, and the driver is
    // never reached.
    const called = calls.length;
    for (const path of ['/user/file', `/user/file?chatId=${CHAT_ID}`, '/user/file?messageId=7']) {
      const missing = target(path);
      await expect(fileResponse(driver, missing.request, missing.url), path).rejects.toMatchObject({ status: 400 });
    }
    expect(calls).toHaveLength(called);
  });
});

describe('Telegram refusal mapping', () => {
  it('maps STORIES_NEVER_CREATED to a 404 not_found', () => {
    const failure = Object.assign(new Error('rpc call failed'), { text: 'STORIES_NEVER_CREATED' });

    expect(rpcErrorToEngineError(failure)).toMatchObject({ status: 404, code: 'not_found' });
  });
});

describe('RPC registration', () => {
  it('classifies both reads as batchable and dispatches them through the registry', async () => {
    expect(storiesRpcMethods.getStories.readOnly).toBe(true);
    expect(storiesRpcMethods.getPeerStories.readOnly).toBe(true);
    expect(storiesRpcMethods.markStoriesRead.readOnly).toBe(false);

    const registry = new StoryMediaRegistry();
    const { client } = fakeClient({
      peerStories: fakePeerStories([fakeStory()]),
      page: { peerStories: [fakePeerStories([fakeStory()])], hasMore: false, next: '', total: 1 },
      readIds: [7],
    });
    const context = { client, storyMedia: registry } as never;

    const page = (await storiesRpcMethods.getStories.run(context, {})) as { peerStories: unknown[] };
    const peer = (await storiesRpcMethods.getPeerStories.run(context, { chatId: CHAT_ID })) as {
      peerStories: { stories: { media: { mediaId: string } }[] };
    };
    const marked = (await storiesRpcMethods.markStoriesRead.run(context, { chatId: CHAT_ID, maxId: 7 })) as {
      chatId: number;
      maxId: number;
      ids: number[];
    };

    expect(page.peerStories).toHaveLength(1);
    expect(peer.peerStories.stories.map((story) => story.media.mediaId).every((id) => registry.get(id) !== null)).toBe(true);
    expect(marked).toEqual({ chatId: CHAT_ID, maxId: 7, ids: [7] });
  });
});
