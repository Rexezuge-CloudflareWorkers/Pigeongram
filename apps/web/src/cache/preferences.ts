/**
The reader's cache preferences, kept free of React and `localStorage` so
both the SPA and the service worker can use the same rules.

These are device choices. They never reach the engine, and the engine stays
the truth: a cached value is only what the reader sees while a fresh read is
in flight.
*/

export type CacheSizeOption = 0 | 25 | 50 | 100 | 250 | 500;

export const CACHE_SIZE_OPTIONS: readonly CacheSizeOption[] = [0, 25, 50, 100, 250, 500];

/**
Days a projection may be painted before a fresh read is required.
*/
export type CacheTtlOption = 1 | 7 | 30 | 90;

export const CACHE_TTL_OPTIONS: readonly CacheTtlOption[] = [1, 7, 30, 90];

/**
How many messages of one chat window are kept on disk.
*/
export type CacheMessagesOption = 50 | 100 | 200 | 500 | 1000;

export const CACHE_MESSAGES_OPTIONS: readonly CacheMessagesOption[] = [50, 100, 200, 500, 1000];

/**
One switch per kind of cached content. The names are the IndexedDB store
names, so gating a read or a write is a single lookup.
*/
export type CacheKind =
  'dialogs' | 'threads' | 'pages' | 'comments' | 'pinned' | 'scheduled' | 'profiles' | 'stickers' | 'packs' | 'contacts' | 'media';

export const CACHE_KINDS: readonly CacheKind[] = [
  'dialogs',
  'threads',
  'pages',
  'comments',
  'pinned',
  'scheduled',
  'profiles',
  'stickers',
  'packs',
  'contacts',
  'media',
];

export interface CachePreferences {
  size: CacheSizeOption;
  ttl: CacheTtlOption;
  messages: CacheMessagesOption;
  kinds: Record<CacheKind, boolean>;
}

function allKinds(): Record<CacheKind, boolean> {
  const kinds = {} as Record<CacheKind, boolean>;
  for (const kind of CACHE_KINDS) kinds[kind] = true;
  return kinds;
}

export const DEFAULT_PREFERENCES: CachePreferences = {
  size: 100,
  ttl: 7,
  messages: 200,
  kinds: allKinds(),
};

function oneOf<T extends number>(value: unknown, options: readonly T[], fallback: T): T {
  return typeof value === 'number' && options.includes(value as T) ? (value as T) : fallback;
}

/**
A stored preference object may be old, hand-edited or corrupt. Anything
unrecognised falls back to the default, one field at a time.
*/
export function normalizePreferences(value: unknown): CachePreferences {
  if (typeof value !== 'object' || value === null) return { ...DEFAULT_PREFERENCES, kinds: allKinds() };
  const raw = value as Partial<CachePreferences>;
  const rawKinds = raw.kinds as Partial<Record<CacheKind, unknown>> | undefined;
  const kinds = allKinds();
  for (const kind of CACHE_KINDS) {
    const choice = rawKinds?.[kind];
    if (typeof choice === 'boolean') kinds[kind] = choice;
  }
  return {
    size: oneOf(raw.size, CACHE_SIZE_OPTIONS, DEFAULT_PREFERENCES.size),
    ttl: oneOf(raw.ttl, CACHE_TTL_OPTIONS, DEFAULT_PREFERENCES.ttl),
    messages: oneOf(raw.messages, CACHE_MESSAGES_OPTIONS, DEFAULT_PREFERENCES.messages),
    kinds,
  };
}

export function ttlMs(ttl: CacheTtlOption): number {
  return ttl * 24 * 60 * 60 * 1000;
}
