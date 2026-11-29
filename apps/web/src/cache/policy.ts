import type { ChatThread } from '../thread-state';
import type { DialogDto } from '../types';
import type { CacheRecord, CacheStoreName } from './db';

/**
The cache's policy, kept free of IndexedDB so the rules can be tested
directly: what is worth storing, how big an entry is, and what falls out
first when the reader's size budget is reached.
*/

/**
The default window. A reopened thread paints a window, not a whole archive;
the reader's preference may raise or lower it, but this is the baseline the
tests pin.
*/
export const MAX_THREAD_MESSAGES = 200;

export interface CacheEntryInfo {
  store: CacheStoreName;
  key: string;
  size: number;
  accessedAt: number;
}

/**
Approximate UTF-8 bytes. Exactness is not needed: this drives an LRU cap,
and the browser's own quota is the hard limit. Media records carry their
real byte count explicitly, because a Blob JSON-serialises to `{}`.
*/
export function approxSize(value: unknown): number {
  try {
    return new TextEncoder().encode(JSON.stringify(value)).length;
  } catch {
    return 0;
  }
}

/**
Drops the fields that belong to a live open, not to the stored window. An
entrance animation must not replay on a reopen and a linked-post focus is
a navigation, not a fact about the chat.
*/
export function sanitizeThread(thread: ChatThread, limit = MAX_THREAD_MESSAGES): ChatThread {
  return {
    ...thread,
    messages: thread.messages.slice(-limit),
    newMessageIds: new Set<number>(),
    focusMessageId: null,
  };
}

/**
Minimum shape checks. A record the app wrote itself is trusted apart from
being the right kind of value; anything else is dropped rather than poured
into state.
*/
export function isDialogList(value: unknown): value is DialogDto[] {
  return (
    Array.isArray(value) && value.every((dialog) => typeof dialog === 'object' && dialog !== null && typeof dialog.chat?.id === 'number')
  );
}

export function isProfile(value: unknown): boolean {
  return typeof value === 'object' && value !== null && typeof (value as { id?: unknown }).id === 'number';
}

export function isStickerLibrary(value: unknown): boolean {
  return typeof value === 'object' && value !== null && Array.isArray((value as { sets?: unknown }).sets);
}

export function isStickerSet(value: unknown): boolean {
  return typeof value === 'object' && value !== null && Array.isArray((value as { stickers?: unknown }).stickers);
}

function isMessage(value: unknown): boolean {
  return typeof value === 'object' && value !== null && typeof (value as { id?: unknown }).id === 'number';
}

export function isMessageList(value: unknown): boolean {
  return Array.isArray(value) && value.every(isMessage);
}

export function isMessageWindow(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const window = value as { chatId?: unknown; anchorId?: unknown; messages?: unknown; hasMoreOlder?: unknown };
  return (
    typeof window.chatId === 'number' &&
    typeof window.anchorId === 'number' &&
    Array.isArray(window.messages) &&
    window.messages.every(isMessage)
  );
}

export function isCommentsSnapshot(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const snapshot = value as { chatId?: unknown; postId?: unknown; comments?: unknown; count?: unknown };
  return (
    typeof snapshot.chatId === 'number' &&
    typeof snapshot.postId === 'number' &&
    Array.isArray(snapshot.comments) &&
    snapshot.comments.every(isMessage)
  );
}

export function isPinnedSnapshot(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const snapshot = value as { chatId?: unknown; messages?: unknown };
  return typeof snapshot.chatId === 'number' && Array.isArray(snapshot.messages) && snapshot.messages.every(isMessage);
}

/**
A projection older than the reader's chosen freshness window is dropped at
read time. The bridge still decides what the reader sees; this only stops a
stale paint from outliving its welcome.
*/
export function isExpired(record: Pick<CacheRecord, 'savedAt'>, ttl: number, now = Date.now()): boolean {
  return now - record.savedAt >= ttl;
}

/**
What falls out first: a pack or a contact list Telegram can hand back
cheaply, before the chat list that makes the whole shell paint. Media sits
just below the message windows — large, but expensive to fetch again.
*/
const EVICTION_PRIORITY: Record<CacheStoreName, number> = {
  packs: 0,
  contacts: 1,
  scheduled: 2,
  pinned: 3,
  comments: 4,
  pages: 5,
  stickers: 6,
  profiles: 7,
  media: 8,
  threads: 9,
  dialogs: 10,
  meta: 11,
};

export function evictionOrder(entries: readonly CacheEntryInfo[]): CacheEntryInfo[] {
  return [...entries].sort(
    (left, right) => EVICTION_PRIORITY[left.store] - EVICTION_PRIORITY[right.store] || left.accessedAt - right.accessedAt,
  );
}

/**
The oldest, cheapest entries to delete until the budget is met. The caller
deletes them; this function is pure so the ordering is unit-testable.
*/
export function evictionPlan(entries: readonly CacheEntryInfo[], totalBytes: number, limitBytes: number): CacheEntryInfo[] {
  if (totalBytes <= limitBytes) return [];
  let remaining = totalBytes;
  const plan: CacheEntryInfo[] = [];
  for (const entry of evictionOrder(entries)) {
    if (remaining <= limitBytes) break;
    plan.push(entry);
    remaining -= entry.size;
  }
  return plan;
}

export function entryInfo(store: CacheStoreName, record: CacheRecord): CacheEntryInfo {
  return { store, key: record.key, size: record.size, accessedAt: record.accessedAt };
}
