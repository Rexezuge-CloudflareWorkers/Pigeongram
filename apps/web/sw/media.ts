/// <reference lib="webworker" />

import { cacheAll, cacheClear, cacheDelete, cacheGet, cachePut, META_KEY, OWNER_KEY, PREFERENCES_KEY } from '../src/cache/db';
import type { CacheMeta, CacheRecord } from '../src/cache/db';
import type { MediaValue } from '../src/cache/media';
import { mediaResponse } from '../src/cache/media';
import { DEFAULT_PREFERENCES, normalizePreferences, ttlMs } from '../src/cache/preferences';
import type { CachePreferences } from '../src/cache/preferences';
import { CACHE_CONFIG_MESSAGE, CACHE_PURGE_MESSAGE, CACHE_USAGE_MESSAGE } from '../src/cache/sw-bridge';

/**
The service worker's one cache of account data: the bytes behind three
media routes. Everything else under `/user` still goes to the Access edge.

The bytes live in the page's IndexedDB rather than the Cache Storage API so
the cap, the freshness window, the account scope and the Storage screen's
counters are one set of rules. The worker only holds the preferences in
memory for the duration of a worker lifetime, falling back to the copy the
page wrote into `meta`.
*/

interface MediaConfig {
  ownerId: string | null;
  preferences: CachePreferences;
}

let config: MediaConfig | null = null;

async function preferences(): Promise<CachePreferences> {
  if (config !== null) return config.preferences;
  const stored = await cacheGet<CachePreferences>('meta', PREFERENCES_KEY);
  return stored === null ? DEFAULT_PREFERENCES : normalizePreferences(stored.value);
}

async function owner(): Promise<string | null> {
  if (config !== null) return config.ownerId;
  const stored = await cacheGet<string>('meta', OWNER_KEY);
  return stored?.value ?? null;
}

async function notifyUsage(scope: ServiceWorkerGlobalScope): Promise<void> {
  const clients = await scope.clients.matchAll({ type: 'window', includeUncontrolled: false });
  for (const client of clients) client.postMessage({ type: CACHE_USAGE_MESSAGE });
}

async function saveOwner(id: string | null): Promise<void> {
  const now = Date.now();
  await cachePut('meta', { key: OWNER_KEY, value: id, size: 0, savedAt: now, accessedAt: now });
}

/**
Keeps the combined structured + media bytes under one cap. The page owns
the structured total in `meta`; the worker sums the media records and drops
the least recently used ones until the budget is met again.
*/
async function evict(prefs: CachePreferences): Promise<void> {
  const meta = await cacheGet<CacheMeta>('meta', META_KEY);
  const media = await cacheAll('media');
  let total = (meta?.value.totalBytes ?? 0) + media.reduce((sum, record) => sum + record.size, 0);
  const limit = prefs.size * 1024 * 1024;
  if (total <= limit) return;
  for (const record of media.toSorted((left, right) => left.accessedAt - right.accessedAt)) {
    if (total <= limit) break;
    if (await cacheDelete('media', record.key)) total -= record.size;
  }
}

function stripRange(request: Request): Request {
  const headers = new Headers(request.headers);
  headers.delete('range');
  headers.delete('if-range');
  return new Request(request.url, { headers });
}

/**
Cache-first for media bytes. A miss fetches the whole file rather than the
requested range, so one fill serves later seeks too; a hit answers a range
by slicing the stored Blob.
*/
export async function handleMediaRequest(request: Request, scope: ServiceWorkerGlobalScope): Promise<Response> {
  const url = new URL(request.url);
  const key = `${url.pathname}${url.search}`;
  const prefs = await preferences();
  if (!prefs.kinds.media || prefs.size === 0) return fetch(request);

  const storedOwner = await owner();
  if (config?.ownerId != null && storedOwner !== null && config.ownerId !== storedOwner) await cacheClear(['media']);
  if (config?.ownerId != null && storedOwner !== config.ownerId) await saveOwner(config.ownerId);

  const cached = await cacheGet<MediaValue>('media', key);
  if (cached !== null && Date.now() - cached.savedAt < ttlMs(prefs.ttl)) {
    await cachePut('media', { ...cached, accessedAt: Date.now() });
    return mediaResponse(cached, request);
  }

  const response = await fetch(stripRange(request));
  if (!response.ok) return response;
  const blob = await response.blob();
  const record: CacheRecord<MediaValue> = {
    key,
    value: {
      blob,
      mime: response.headers.get('content-type') ?? 'application/octet-stream',
      etag: response.headers.get('etag'),
    },
    size: blob.size,
    savedAt: Date.now(),
    accessedAt: Date.now(),
  };
  try {
    await cachePut('media', record);
    await evict(prefs);
    await notifyUsage(scope);
  } catch {
    // A quota refusal costs the faster paint, never the response.
  }
  return mediaResponse(record, request);
}

/**
Messages from the page carry the device preferences and the account id.
*/
export async function applyCacheConfig(data: unknown, scope: ServiceWorkerGlobalScope): Promise<void> {
  if (typeof data !== 'object' || data === null) return;
  const message = data as { type?: unknown; ownerId?: unknown; preferences?: unknown };
  if (message.type !== CACHE_CONFIG_MESSAGE) return;
  const ownerId = typeof message.ownerId === 'string' || message.ownerId === null ? message.ownerId : null;
  const previous = await owner();
  config = { ownerId, preferences: normalizePreferences(message.preferences) };
  const now = Date.now();
  await cachePut('meta', { key: PREFERENCES_KEY, value: config.preferences, size: 0, savedAt: now, accessedAt: now });
  if (previous !== null && previous !== ownerId) await cacheClear(['media']);
  if (ownerId !== null) await saveOwner(ownerId);
  await notifyUsage(scope);
}

export async function purgeMedia(scope: ServiceWorkerGlobalScope): Promise<void> {
  await cacheClear(['media']);
  await notifyUsage(scope);
}

export function isCacheMessage(type: unknown): boolean {
  return type === CACHE_CONFIG_MESSAGE || type === CACHE_PURGE_MESSAGE;
}
