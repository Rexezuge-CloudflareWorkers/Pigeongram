import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CacheRecord } from '../../apps/web/src/cache/db';
import { cacheAll, cachePut, resetCacheDb } from '../../apps/web/src/cache/db';
import type { MediaValue } from '../../apps/web/src/cache/media';
import { DEFAULT_PREFERENCES } from '../../apps/web/src/cache/preferences';
import type { CachePreferences } from '../../apps/web/src/cache/preferences';
import { CACHE_CONFIG_MESSAGE } from '../../apps/web/src/cache/sw-bridge';
import { applyCacheConfig, handleMediaRequest } from '../../apps/web/sw/media';

/**
The service worker's media route. A hit answers from the stored Blob; a miss
streams the network's own (ranged) response and fills the cache in the
background only when the file is small enough to keep.
*/

const scope = { clients: { matchAll: async () => [] } } as unknown as ServiceWorkerGlobalScope;

/**
Collects the work the route hands to the worker's `waitUntil`.
*/
function collector(): { waitUntil: (work: Promise<unknown>) => void; pending: Promise<unknown>[] } {
  const pending: Promise<unknown>[] = [];
  return { waitUntil: (work) => void pending.push(work), pending };
}

async function configure(preferences: CachePreferences = DEFAULT_PREFERENCES): Promise<void> {
  await applyCacheConfig({ type: CACHE_CONFIG_MESSAGE, ownerId: '1', preferences }, scope);
}

function record(key: string, body: string): CacheRecord<MediaValue> {
  return {
    key,
    value: { blob: new Blob([body], { type: 'video/mp4' }), mime: 'video/mp4', etag: '"v1"' },
    size: body.length,
    savedAt: Date.now(),
    accessedAt: Date.now(),
  };
}

function reply(body: string, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  if (!headers.has('content-type')) headers.set('content-type', 'video/mp4');
  return new Response(body, { ...init, headers });
}

beforeEach(async () => {
  await resetCacheDb();
  await configure();
});

describe('the service worker media route', () => {
  it('answers a hit from the stored Blob without the network', async () => {
    const key = '/user/file?chatId=1&messageId=1';
    await cachePut('media', record(key, 'stored bytes'));
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { waitUntil, pending } = collector();

    const response = await handleMediaRequest(new Request(`https://example.test${key}`), scope, waitUntil);

    expect(response.status).toBe(200);
    expect(await response.text()).toBe('stored bytes');
    expect(fetchMock).not.toHaveBeenCalled();
    await Promise.all(pending);
    vi.unstubAllGlobals();
  });

  it('streams a ranged miss through with its range intact', async () => {
    const key = '/user/file?chatId=1&messageId=2';
    const fetchMock = vi.fn(async () => reply('ab', { status: 206, headers: { 'content-range': 'bytes 0-1/100', 'content-length': '2' } }));
    vi.stubGlobal('fetch', fetchMock);
    const { waitUntil, pending } = collector();

    const request = new Request(`https://example.test${key}`, { headers: { range: 'bytes=0-1' } });
    const response = await handleMediaRequest(request, scope, waitUntil);

    expect(response.status).toBe(206);
    const [first] = fetchMock.mock.calls[0] as unknown as [Request];
    expect(first.headers.get('range')).toBe('bytes=0-1');
    await Promise.all(pending);
    vi.unstubAllGlobals();
  });

  it('fills a small file once for concurrent range probes', async () => {
    const key = '/user/file?chatId=1&messageId=3';
    const fetchMock = vi.fn(async () => reply('0123456789', { status: 200, headers: { 'content-length': '10' } }));
    vi.stubGlobal('fetch', fetchMock);
    const { waitUntil, pending } = collector();
    const request = () => new Request(`https://example.test${key}`, { headers: { range: 'bytes=0-1' } });

    await Promise.all([handleMediaRequest(request(), scope, waitUntil), handleMediaRequest(request(), scope, waitUntil)]);
    await Promise.all(pending);

    const stored = await cacheAll('media');
    expect(stored.map((entry) => entry.key)).toEqual([key]);
    // Two ranged misses plus one background fill, not two fills.
    expect(fetchMock).toHaveBeenCalledTimes(3);
    vi.unstubAllGlobals();
  });

  it('never fills a file above the fill limit', async () => {
    const key = '/user/file?chatId=1&messageId=4';
    const fetchMock = vi.fn(async () => reply('x', { status: 200, headers: { 'content-length': String(30 * 1024 * 1024) } }));
    vi.stubGlobal('fetch', fetchMock);
    const { waitUntil, pending } = collector();

    await handleMediaRequest(new Request(`https://example.test${key}`), scope, waitUntil);
    await Promise.all(pending);

    expect(await cacheAll('media')).toEqual([]);
    vi.unstubAllGlobals();
  });

  it('does not fill a response that declares no length', async () => {
    // A chunked engine response has no `content-length`; `Number(null)` is 0,
    // so an unchecked fill would pull the whole body into the worker.
    const key = '/user/file?chatId=1&messageId=6';
    const body = 'x'.repeat(1024);
    const fetchMock = vi.fn(async () => {
      const response = reply(body);
      response.headers.delete('content-length');
      return response;
    });
    vi.stubGlobal('fetch', fetchMock);
    const { waitUntil, pending } = collector();

    await handleMediaRequest(new Request(`https://example.test${key}`), scope, waitUntil);
    await Promise.all(pending);

    expect(await cacheAll('media')).toEqual([]);
    vi.unstubAllGlobals();
  });

  it('does not store a body larger than its declared length', async () => {
    const key = '/user/file?chatId=1&messageId=7';
    const fetchMock = vi.fn(async () => reply('x'.repeat(2048), { status: 200, headers: { 'content-length': '1' } }));
    vi.stubGlobal('fetch', fetchMock);
    const { waitUntil, pending } = collector();

    await handleMediaRequest(new Request(`https://example.test${key}`), scope, waitUntil);
    await Promise.all(pending);

    expect(await cacheAll('media')).toEqual([]);
    vi.unstubAllGlobals();
  });

  it('passes through when the media cache is off', async () => {
    await configure({ ...DEFAULT_PREFERENCES, kinds: { ...DEFAULT_PREFERENCES.kinds, media: false } });
    const fetchMock = vi.fn(async () => reply('live'));
    vi.stubGlobal('fetch', fetchMock);
    const { waitUntil, pending } = collector();

    const response = await handleMediaRequest(new Request('https://example.test/user/file?chatId=1&messageId=5'), scope, waitUntil);

    expect(await response.text()).toBe('live');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await Promise.all(pending);
    vi.unstubAllGlobals();
  });
});
