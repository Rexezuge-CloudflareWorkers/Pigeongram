import { cacheableThread } from '../thread-cache';
import { chatThreadKey } from '../thread-state';
import type { ChatThread } from '../thread-state';
import type { DialogDto, MeDto, PeerId, ProfileDto, StickerLibraryDto } from '../types';
import { cacheAll, cacheClear, cacheDelete, cacheGet, cachePut, META_KEY, OWNER_KEY, resetCacheDb } from './db';
import type { CacheMeta, CacheRecord, DataStore } from './db';
import { CACHE_KINDS } from './preferences';
import type { CacheKind } from './preferences';
import { approxSize, entryInfo, evictionPlan, isDialogList, isExpired, isProfile, isStickerLibrary, sanitizeThread } from './policy';
import { cacheLimitBytes, cacheTtlMs, isCacheKindEnabled, setCacheOwner, threadMessageLimit } from './settings';
import { postCachePurge } from './sw-bridge';

/**
The app's browser cache: structured data painted before the network answer,
never used as the answer itself. The engine remains the truth; a cached
value is only what the reader sees while a fresh read is in flight.

Writes are best-effort everywhere. A quota error, a private window or a
corrupt record only costs the faster paint.
*/

const SCHEMA = 2;

export interface DialogSnapshot {
  dialogs: DialogDto[];
  archived: DialogDto[];
  me: MeDto | null;
  savedAt: number;
}

export interface CacheStats {
  used: number;
  limit: number;
  entries: Record<CacheKind, { count: number; bytes: number }>;
}

let initialized: Promise<void> | null = null;
let totalBytes = 0;
const usageListeners = new Set<() => void>();

/**
The stores this side owns the bytes of. `media` is excluded on purpose: the
service worker writes that store and adds its size to `meta.totalBytes`
itself, so counting it here too would double it — and evict about twice the
media the cap allows. See `meta.totalBytes` below.
*/
const STRUCTURED_KINDS = CACHE_KINDS.filter((kind) => kind !== 'media');

/**
Test seam: drops the stored projections and the module's running total.
*/
export async function resetCache(): Promise<void> {
  initialized = null;
  totalBytes = 0;
  announceUsage();
  await resetCacheDb();
}

function announceUsage(): void {
  for (const listener of usageListeners) listener();
}

export function getCacheUsage(): number {
  return totalBytes;
}

export function subscribeCacheUsage(listener: () => void): () => void {
  usageListeners.add(listener);
  return () => {
    usageListeners.delete(listener);
  };
}

/**
Reads the stored sizes once, then keeps the running total in memory. A
reload recomputes it, so two tabs racing on `meta` cannot drift forever. A
schema mismatch drops everything rather than interpreting an old record.
*/
async function refreshUsage(force = false): Promise<void> {
  if (force) initialized = null;
  if (initialized === null) {
    initialized = (async () => {
      const stored = await cacheGet<CacheMeta>('meta', META_KEY);
      if (stored !== null && stored.value.schema !== SCHEMA) await cacheClear();
      const entries = await allEntries();
      totalBytes = entries.reduce((sum, entry) => sum + entry.record.size, 0);
      if (stored === null || stored.value.schema !== SCHEMA) await persistMeta();
      announceUsage();
    })();
  }
  await initialized;
}

async function allEntries(): Promise<Array<{ store: DataStore; record: CacheRecord }>> {
  const entries: Array<{ store: DataStore; record: CacheRecord }> = [];
  for (const store of STRUCTURED_KINDS) {
    for (const record of await cacheAll(store)) entries.push({ store, record });
  }
  return entries;
}

/**
`meta.totalBytes` is the structured half only.

The worker owns the `media` store, and its eviction adds the stored media to
this figure. If this side counted media as well, the worker would see a total
close to twice the real one and evict pictures that still fit. Every reader
of the figure — the page's Storage screen included — adds media once.
*/

async function persistMeta(): Promise<void> {
  const now = Date.now();
  const meta: CacheRecord<CacheMeta> = {
    key: META_KEY,
    value: { totalBytes, schema: SCHEMA },
    size: 0,
    savedAt: now,
    accessedAt: now,
  };
  await cachePut('meta', meta);
}

async function prune(): Promise<void> {
  if (cacheLimitBytes() === 0) return;
  const entries = await allEntries();
  // The cap covers both halves. Media is evicted before a message window or
  // the chat list (see `EVICTION_PRIORITY`), and it is read from its own
  // store because `totalBytes` deliberately excludes it.
  const media = await cacheAll('media');
  const combined = [...entries.map(({ store, record }) => entryInfo(store, record)), ...media.map((record) => entryInfo('media', record))];
  const combinedBytes = totalBytes + media.reduce((sum, record) => sum + record.size, 0);
  const plan = evictionPlan(combined, combinedBytes, cacheLimitBytes());
  if (plan.length === 0) return;
  for (const entry of plan) {
    if (!(await cacheDelete(entry.store, entry.key)) || entry.store === 'media') continue;
    totalBytes -= entry.size;
  }
  await persistMeta();
  announceUsage();
}

/**
`size` is supplied for byte blobs, whose JSON form is `{}`. Everything else
is measured from its serialised shape.
*/
export async function write<T>(store: DataStore, key: string, value: T, valid: (value: unknown) => boolean, size?: number): Promise<void> {
  if (cacheLimitBytes() === 0 || !isCacheKindEnabled(store)) return;
  await refreshUsage();
  if (!valid(value)) return;
  const old = await cacheGet(store, key);
  const now = Date.now();
  const record: CacheRecord<T> = { key, value, size: size ?? approxSize(value), savedAt: now, accessedAt: now };
  if (!(await cachePut(store, record))) return;
  totalBytes += record.size - (old?.size ?? 0);
  await persistMeta();
  announceUsage();
  await prune();
}

export async function read<T>(store: DataStore, key: string, valid: (value: unknown) => boolean): Promise<T | null> {
  if (cacheLimitBytes() === 0 || !isCacheKindEnabled(store)) return null;
  await refreshUsage();
  const record = await cacheGet<T>(store, key);
  if (record === null || !valid(record.value) || isExpired(record, cacheTtlMs())) {
    if (record !== null) await cacheDelete(store, key);
    return null;
  }
  // Touching the access time is what makes eviction least-recently-used. The
  // size is unchanged, so the running total does not move.
  await cachePut(store, { ...record, accessedAt: Date.now() });
  return record.value;
}

export async function forget(store: DataStore, key: string): Promise<void> {
  await refreshUsage();
  const old = await cacheGet(store, key);
  if (old === null || !(await cacheDelete(store, key))) {
    return;
  }

  totalBytes = Math.max(0, totalBytes - old.size);
  await persistMeta();
  announceUsage();
}

export async function purgeKind(kind: CacheKind): Promise<void> {
  await refreshUsage();
  await cacheClear([kind]);
  if (kind === 'media') postCachePurge();
  initialized = null;
  await refreshUsage();
  announceUsage();
}

/**
Sign-out, an account change or a schema bump drops every local projection.
The engine's push subscription is account state, not cache state, and is
deliberately left alone.
*/
export async function purgeAll(): Promise<void> {
  await refreshUsage();
  await cacheClear();
  totalBytes = 0;
  await persistMeta();
  announceUsage();
  postCachePurge();
}

/**
Claims the cache for the account that just booted. A store written by a
different account is purged before anything paints from it: the dialog
snapshot checks its owner, but threads, profiles and contacts are keyed by
chat alone, and a session revoked elsewhere never runs the Log Out purge.
*/
export async function claimCacheOwner(id: string): Promise<void> {
  try {
    const stored = await cacheGet<string>('meta', OWNER_KEY);
    if (stored !== null && stored.value !== null && stored.value !== id) await purgeAll();
  } catch {
    // The cache is best-effort; an unreadable store paints nothing anyway.
  }
  setCacheOwner(id);
}

/**
Applies a smaller budget immediately. Off is handled by the caller with a
purge, because a zero limit must not leave any entry behind.
*/
export async function pruneToLimit(): Promise<void> {
  await refreshUsage();
  await prune();
}

/**
The Storage screen's per-kind counts and bytes. Recomputed on demand so
writes the service worker made to the `media` store are visible too.
*/
export async function getCacheStats(): Promise<CacheStats> {
  await refreshUsage(true);
  const entries = await allEntries();
  const media = await cacheAll('media');
  const byKind = {} as CacheStats['entries'];
  for (const kind of CACHE_KINDS) byKind[kind] = { count: 0, bytes: 0 };
  for (const { store, record } of entries) {
    byKind[store].count += 1;
    byKind[store].bytes += record.size;
  }
  for (const record of media) {
    byKind.media.count += 1;
    byKind.media.bytes += record.size;
  }
  // `totalBytes` is structured only; media is read from its own store.
  return { used: totalBytes + byKind.media.bytes, limit: cacheLimitBytes(), entries: byKind };
}

function isDialogSnapshot(value: unknown): value is DialogSnapshot {
  if (typeof value !== 'object' || value === null) return false;
  const snapshot = value as Partial<DialogSnapshot>;
  return isDialogList(snapshot.dialogs) && isDialogList(snapshot.archived);
}

function isThread(value: unknown): value is ChatThread {
  if (typeof value !== 'object' || value === null) return false;
  const thread = value as Partial<ChatThread>;
  return typeof thread.chat?.id === 'number' && Array.isArray(thread.messages);
}

/**
The chat list and the account that owned it, painted before the boot read.
*/
export const readDialogs = (): Promise<DialogSnapshot | null> => read<DialogSnapshot>('dialogs', 'snapshot', isDialogSnapshot);

export const writeDialogs = (dialogs: DialogDto[], archived: DialogDto[], me: MeDto | null): Promise<void> =>
  write('dialogs', 'snapshot', { dialogs, archived, me, savedAt: Date.now() }, isDialogSnapshot);

/**
The window a reopen can paint, or null when there is nothing worth keeping.

Keyed by chat and topic (`chatThreadKey`): a plain chat is `:0`, General
`:1`, each named topic its own. A plain read (null topic) that misses its
new key falls back to the legacy plain `String(chatId)` key written before
topics existed; writes only ever go to the new key, and the returned paint
has its topic normalized so an older record reads as the plain chat.
*/
export async function readThread(chatId: PeerId, topic: number | null = null): Promise<ChatThread | null> {
  let thread = await read<ChatThread>('threads', chatThreadKey(chatId, topic), isThread);
  if (thread === null && topic === null) {
    thread = await read<ChatThread>('threads', String(chatId), isThread);
  }
  if (thread === null || !cacheableThread(thread)) return null;
  return { ...thread, topicId: thread.topicId ?? null };
}

export async function writeThread(thread: ChatThread): Promise<void> {
  if (!cacheableThread(thread)) return;
  const stored = sanitizeThread(thread, threadMessageLimit());
  await write('threads', chatThreadKey(thread.chat.id, thread.topicId ?? null), { ...stored, topicId: thread.topicId ?? null }, isThread);
}

export const readProfile = (chatId: PeerId): Promise<ProfileDto | null> => read<ProfileDto>('profiles', String(chatId), isProfile);

export const writeProfile = (profile: ProfileDto): Promise<void> => write('profiles', String(profile.id), profile, isProfile);

export const readStickerLibrary = (): Promise<StickerLibraryDto | null> => read<StickerLibraryDto>('stickers', 'library', isStickerLibrary);

export const writeStickerLibrary = (library: StickerLibraryDto): Promise<void> => write('stickers', 'library', library, isStickerLibrary);
