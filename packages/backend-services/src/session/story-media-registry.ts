import { LruCache } from '@pigeongram/shared';
import type { DownloadableMedia } from './media';

/**
The story media files the engine has read, addressed by minted ids.

The browser never carries a file reference: a story's photo or video is
named by the id minted here, and the location — access hash and
`file_reference` included — stays in this memory-only map, like the sticker
registry's (`sticker-registry.ts`). A Durable Object restart empties it, so
a stale page's story media is a 404 until the story is read again.

Ids are `<per-instance salt>:<counter>`: the counter alone would reissue
the same id for a different file after a restart, and a stale page would
then stream the wrong bytes; the salt (a random UUID minted with the
instance) keeps every instance's ids apart, and the counter never resets
within one, not even on `clear()`.

Bounded because the map lives in the isolate: the newest entries are kept
and the oldest evicted.
*/
const MAX_ENTRIES = 600;

export class StoryMediaRegistry {
  readonly #media = new LruCache<string, DownloadableMedia>(MAX_ENTRIES);
  readonly #salt = crypto.randomUUID();
  #counter = 0;

  /**
  Remembers a story file and answers the id the bridge will use for it.
  */
  register(media: DownloadableMedia): string {
    this.#counter += 1;
    const id = `${this.#salt}:${this.#counter}`;
    this.#media.set(id, media);
    return id;
  }

  get(mediaId: string): DownloadableMedia | null {
    return this.#media.get(mediaId);
  }

  clear(): void {
    this.#media.clear();
  }
}
