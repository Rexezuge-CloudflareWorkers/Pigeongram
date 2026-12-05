/**
A small least-recently-used map with optional expiry.

The engine keeps four of these — opened threads, call hashes, sticker
documents, resolved media locations — and each had grown its own delete-then-
set loop with its own off-by-one at the cap. This is that loop once, with the
two rules the four actually share:

- **A read is a use.** Looking an entry up moves it to the newest position,
  so the entry evicted at the cap is the least recently used one.
- **A write replaces, not adds.** Re-inserting an existing key updates its
  value and its position instead of leaving a stale entry behind.

Expiry is optional and checked on read: an entry past its TTL is removed and
reported missing, which is what the media cache wants for a `file_reference`
Telegram may no longer accept. `now` is a parameter on both accessors so a
caller with its own clock (a test, or a cache whose time comes from the
caller) can pass it without rebuilding the instance.
*/
export class LruCache<K, V> {
  readonly #entries = new Map<K, { value: V; expiresAt: number }>();

  constructor(
    private readonly maxEntries: number,
    /**
    How long an entry stays readable. `Infinity` (the default) means never.
    */
    private readonly ttlMs = Infinity,
    private readonly now: () => number = Date.now,
  ) {}

  /**
  The entry for `key`, moved to the newest position, or `null` when it is
  absent or expired.
  */
  get(key: K, now = this.now()): V | null {
    const entry = this.#entries.get(key);
    if (entry === undefined) return null;
    if (entry.expiresAt <= now) {
      this.#entries.delete(key);
      return null;
    }
    this.#entries.delete(key);
    this.#entries.set(key, entry);
    return entry.value;
  }

  /**
  Stores a value, evicting the least recently used entries past the cap.
  */
  set(key: K, value: V, now = this.now()): void {
    this.#entries.delete(key);
    this.#entries.set(key, { value, expiresAt: now + this.ttlMs });
    while (this.#entries.size > this.maxEntries) {
      const oldest = this.#entries.keys().next();
      if (oldest.done === true) break;
      this.#entries.delete(oldest.value);
    }
  }

  delete(key: K): void {
    this.#entries.delete(key);
  }

  clear(): void {
    this.#entries.clear();
  }

  get size(): number {
    return this.#entries.size;
  }
}
