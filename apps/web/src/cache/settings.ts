import { useSyncExternalStore } from 'react';
import { t } from '../i18n';
import { cachePut, PREFERENCES_KEY, OWNER_KEY } from './db';
import { CACHE_SIZE_OPTIONS, DEFAULT_PREFERENCES, normalizePreferences, ttlMs as preferenceTtlMs } from './preferences';
import type { CacheKind, CachePreferences, CacheSizeOption } from './preferences';
import { cacheOwner, postCacheConfig, postCachePurge } from './sw-bridge';

/**
The reader's local-data choices. They are device preferences, like the
theme and the data-saver switches, so they live in `localStorage` and never
reach the engine. Zero turns the persistent cache off; the in-memory thread
cache still works, because that costs no disk and disappears with the tab.

The old size-only key is still written and read, so a reader upgrading from
the first version of the cache keeps their cap.
*/

const STORAGE_KEY = 'pigeongram-cache-preferences';
const LEGACY_KEY = 'pigeongram-cache-size';
const BYTES_PER_MB = 1024 * 1024;

function read(): CachePreferences {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored !== null) return normalizePreferences(JSON.parse(stored) as unknown);
    const legacy = localStorage.getItem(LEGACY_KEY);
    if (legacy === null) return { ...DEFAULT_PREFERENCES, kinds: { ...DEFAULT_PREFERENCES.kinds } };
    const size = Number(legacy);
    const cap = CACHE_SIZE_OPTIONS.find((option) => option === size);
    return { ...DEFAULT_PREFERENCES, kinds: { ...DEFAULT_PREFERENCES.kinds }, ...(cap !== undefined && { size: cap }) };
  } catch {
    return { ...DEFAULT_PREFERENCES, kinds: { ...DEFAULT_PREFERENCES.kinds } };
  }
}

let current: CachePreferences = read();
const listeners = new Set<() => void>();

function announce(): void {
  for (const listener of listeners) listener();
}

/**
The service worker reads the same preferences from IndexedDB after a
restart, so a changed TTL or Media switch survives it.
*/
function persist(): void {
  const now = Date.now();
  void cachePut('meta', { key: PREFERENCES_KEY, value: current, size: 0, savedAt: now, accessedAt: now });
}

function publish(): void {
  persist();
  postCacheConfig(current);
  announce();
}

function getCachePreferences(): CachePreferences {
  return current;
}

export function setCachePreferences(next: CachePreferences): void {
  current = normalizePreferences(next);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
    localStorage.setItem(LEGACY_KEY, String(current.size));
  } catch {
    // A private window may refuse storage; the in-memory choice still holds.
  }
  publish();
}

export type CachePreferenceKey = keyof Omit<CachePreferences, 'kinds'> | 'kinds';

/**
Patches one field and announces it. The Storage section applies the
consequence — purge at zero, prune when the cap shrinks, clear a switched
off kind — so this module stays a plain preference with no store dependency.
*/
export function setCachePreference<K extends CachePreferenceKey>(key: K, value: CachePreferences[K]): void {
  setCachePreferences({ ...current, [key]: value });
}

export function setCacheKind(kind: CacheKind, enabled: boolean): void {
  setCachePreferences({ ...current, kinds: { ...current.kinds, [kind]: enabled } });
}

function subscribeCachePreferences(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useCachePreferences(): CachePreferences {
  return useSyncExternalStore(subscribeCachePreferences, getCachePreferences, () => DEFAULT_PREFERENCES);
}

/**
Names the account whose projections these are. A change purges the media
cache in the worker, so a second Access identity never sees the first one's
pixels.
*/
export function setCacheOwner(id: string | null): void {
  const previous = cacheOwner();
  if (id !== null) {
    const now = Date.now();
    void cachePut('meta', { key: OWNER_KEY, value: id, size: 0, savedAt: now, accessedAt: now });
  }
  postCacheConfig(current, id);
  if (previous !== null && id !== null && previous !== id) postCachePurge();
}

export function cacheLimitBytes(): number {
  return current.size * BYTES_PER_MB;
}

export function cacheTtlMs(): number {
  return preferenceTtlMs(current.ttl);
}

export function threadMessageLimit(): number {
  return current.messages;
}

export function isCacheKindEnabled(kind: CacheKind): boolean {
  return current.kinds[kind];
}

// The original helpers stay part of the API: the dialog cache, the Storage
// section and the existing tests all call them.
export function getCacheSize(): CacheSizeOption {
  return current.size;
}

export function setCacheSize(size: CacheSizeOption): void {
  if (size === current.size) return;
  setCachePreference('size', size);
}

export function subscribeCacheSize(listener: () => void): () => void {
  return subscribeCachePreferences(listener);
}

export function useCacheSize(): CacheSizeOption {
  return useSyncExternalStore(subscribeCachePreferences, getCacheSize, () => DEFAULT_PREFERENCES.size);
}

/**
Formats a cache size for the usage row. The raw values are dynamic, so they
keep their own casing; the units are catalogue copy so a language can spell
them out.
*/
export function formatCacheSize(bytes: number): string {
  if (bytes < BYTES_PER_MB) return `${Math.max(0, Math.round(bytes / 1024))} ${t('format.bytes.kilobyte', 'KB')}`;
  return `${(bytes / BYTES_PER_MB).toFixed(1)} ${t('format.bytes.megabyte', 'MB')}`;
}

export {
  CACHE_TTL_OPTIONS,
  type CacheMessagesOption,
  CACHE_MESSAGES_OPTIONS,
  type CacheTtlOption,
  CACHE_SIZE_OPTIONS,
  type CacheKind,
  type CacheSizeOption,
} from './preferences';
