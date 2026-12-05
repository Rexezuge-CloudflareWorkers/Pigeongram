import { LruCache } from '@pigeongram/shared';
import type { DownloadableMedia } from './media';

/**
The resolved media behind a message, remembered between byte-range requests.

Resolving a message costs Telegram a `messages.getMessages` round trip (or
`channels.getMessages`), and mtcute's `getMessages` has no cache of its own.
A `<video>` open issues several range requests and every seek issues another,
so resolving each one made the player wait for a network round trip before a
single byte moved. The location itself — file reference and access hash
included — is stable for a while, so a short-lived in-memory entry turns all
of those into a map lookup.

It is memory-only and bounded: a Durable Object restart drops it, and the TTL
keeps a `file_reference` from outliving Telegram's tolerance. A download that
fails evicts its entry through the stream's `onSourceError` hook, so a
reference Telegram has already rejected is never reused.
*/
export class MediaTargetCache {
  readonly #entries: LruCache<string, DownloadableMedia>;

  constructor(ttlMs = 5 * 60_000, maxEntries = 64, now: () => number = Date.now) {
    this.#entries = new LruCache<string, DownloadableMedia>(maxEntries, ttlMs, now);
  }

  get(chatId: number, messageId: number): DownloadableMedia | null {
    return this.#entries.get(entryKey(chatId, messageId));
  }

  set(chatId: number, messageId: number, file: DownloadableMedia): void {
    this.#entries.set(entryKey(chatId, messageId), file);
  }

  delete(chatId: number, messageId: number): void {
    this.#entries.delete(entryKey(chatId, messageId));
  }

  clear(): void {
    this.#entries.clear();
  }
}

function entryKey(chatId: number, messageId: number): string {
  return `${chatId}:${messageId}`;
}
