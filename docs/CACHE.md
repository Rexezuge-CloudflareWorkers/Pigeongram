# The browser cache

The SPA keeps a small, disposable projection of account data in IndexedDB so a reload paints the chat list and a reopened chat without waiting for a bridge read. The engine remains the truth: a cached value is a **paint**, never an answer. The boot read and the socket's replayed updates still settle what the reader actually sees.

This follows the pattern of the official Telegram clients — Desktop, Web K and Android all read dialogs, per-chat message windows, entities and sticker sets from a local store, then catch up from the server. The difference is that the Durable Object already owns `updates.getDifference` and the update cursor, so the browser does not run a second sync engine. It only reads a projection.

## What is stored

| Store       | Key                    | Value                                      | Switch             |
| ----------- | ---------------------- | ------------------------------------------ | ------------------ |
| `meta`      | `meta`                 | running byte total and schema              | —                  |
| `meta`      | `preferences`, `owner` | the device choices and the Access identity | —                  |
| `dialogs`   | `snapshot`             | main list, archive, `me`, saved time       | Chat List          |
| `threads`   | marked chat id         | one sanitised `ChatThread` window          | Message Windows    |
| `pages`     | `chatId:anchorId`      | an older history page                      | Older Messages     |
| `comments`  | `chatId:postId`        | one post's comment window and cursor       | Comments           |
| `pinned`    | marked chat id         | the first pinned page and its cursor       | Pinned Messages    |
| `scheduled` | marked chat id         | the queued messages                        | Scheduled Messages |
| `profiles`  | marked chat id         | one `ProfileDto`                           | Profiles           |
| `stickers`  | `library`              | `StickerLibraryDto`                        | Stickers           |
| `packs`     | `id:accessHash`        | one full `StickerSetDto`                   | Sticker Packs      |
| `contacts`  | `contacts`             | the blank-query address book               | Contacts           |
| `media`     | the media URL          | the response Blob, its type and its ETag   | Media              |

A thread entry keeps at most the reader's chosen number of messages (200 by default) and drops the fields that belong to a live open — `newMessageIds` and `focusMessageId`. Only a window that reaches the chat's newest message and has no focus anchor is stored, reusing `cacheableThread` in `apps/web/src/thread-cache.ts`. An older page is keyed by the loaded message it was fetched from and is only merged when that message is still the window's oldest row.

The comment, pinned and scheduled windows are read on demand and folded beside the thread; they never enter `ChatThread.messages` or `DialogDto.lastMessage`. Their live events invalidate the stored copy, so the next open re-reads the bridge.

A `chat_deleted` echo drops the whole chat from the cache, not just one message: `dropChat()` forgets its window, older pages, comments, pins, scheduled queue and profile, and filters it out of the dialog snapshot and the address book. Deleted messages inside a surviving chat use the narrower `dropDeletedMessages()` instead. Media bytes are keyed by file, not by chat, so they stay under their own cap and freshness window.

## Read and write path

- **Boot** (`SignedInShell`): when the cached snapshot's `me.id` matches the account the Access probe named, the sidebar paints from it first. `fetchBootstrap()` then runs in the background and replaces it. A mismatch drops the snapshot, so a second Access identity never sees the first one's chats. `claimCacheOwner` runs before any cached read and purges every store a different account wrote, because threads and profiles are keyed by chat alone.
- **The router boots before that read resolves.** `useRouter.navigateTo` is a no-op until `boot()` seeds the history stack, so waiting for `fetchBootstrap()` would leave the already-painted sidebar inert — a row click did nothing until the list refresh landed. `useShellBoot` now hydrates the snapshot, starts the boot read beside the route, and boots once the screen is decidable: immediately for the chat list, the archive and settings (they name no chat), and after the cached list — then the bridge, then the archive — names a deep link's chat. A linked chat therefore also paints from the thread cache without waiting for the sidebar.
- **Thread open** (`useThreadOpen`): the in-memory `ThreadCache` is L1 (instant within a session); IndexedDB is L2 (a fresh load). Both go through `cachedOpen()`, which refuses an unread chat, a linked-post jump and a window more than one opening page behind. `mergeCacheRefresh()` folds the newest page into whatever was painted. A paint merges; a fresh read replaces its range: `replaceRange` drops any cached message the server no longer returns inside that range, so a delete made elsewhere does not reappear on every reopen.
- **Older pages** (`useThreadPaging`): the page for the window's oldest row paints before `fetchHistory`, under the same contiguity guard as the live fold. The fresh page replaces it on disk.
- **Profiles**, **the sticker library**, **full packs**, **contacts**, **pinned** and **scheduled** lists read the store before the bridge and write after a successful read. A cached paint of comments deliberately does not send a read receipt.
- Writes are debounced (500 ms) from `useDialogs.commit` and the thread effect, so a live burst does not write a row per message. Every read touches the entry's access time for LRU. All writes are best effort: a quota error, a private window or a corrupt record costs only the faster paint.

## Media bytes

The service worker is the only place the three media routes are cached. It intercepts GETs to `/user/file`, `/user/avatar` and `/user/sticker`, stores the response Blob in the `media` store and answers subsequent requests — including byte ranges, so a video still seeks — from that Blob. A miss is answered by the engine's own ranged response at once, and the cache is filled in the background, once per key, only for a file whose declared `content-length` is present and within `min(MAX_FILL_BYTES, the cap)` (a response with no length is not filled, and the real `blob.size` is checked again after reading), so a large video streams rather than being pulled whole. Download links (`download=1`), uploads, the account API and the login navigation stay network-only; `docs/PWA.md` holds the routing rule and its test.

The edge forces `Cache-Control: no-store` on `/user/*`, so the engine's `ETag`/`max-age` are not what makes this work. The stored bytes are keyed by the full URL, whose `v=` token is a client-side cache buster, and are scoped to the Access identity the page named after boot. A changed identity, logout, a zero cap or switching Media off clears them.

## Size, freshness and eviction

The reader chooses in **Settings → Storage**:

- **Cache Size**: Off, 25, 50, 100, 250 or 500 MB, default 100 MB.
- **Cache Freshness**: 1, 7, 30 or 90 days, default 7. An entry older than this is dropped at read time.
- **Messages Per Chat**: 50, 100, 200, 500 or 1000, default 200.
- **Advanced Cache Settings**: one switch per store above, behind a disclosure that starts collapsed and resets on every visit to the section. Turning one off clears that store at once.
- **Cache stats**: bytes used against the cap, item counts by kind and the browser's own quota when `navigator.storage.estimate()` is available.

The choices are a device preference in `localStorage`, like the theme and data-saver switches; the older size-only key is still read and written. Off disables persistence entirely; the in-memory thread cache still works because it uses no disk. A schema bump drops every projection, so a shape change never has to be interpreted.

When the running total passes the cap, entries fall out in this order: **packs → contacts → scheduled → pinned → comments → pages → stickers → profiles → media → threads → dialogs**. Dialogs go last because they are what makes the shell paint. Shrinking the cap prunes immediately; turning it off purges everything. The service worker's media writes count toward the same total. The page's `meta.totalBytes` holds the structured half only and the worker adds the stored media to it when it evicts, so media is never counted twice: the page's own prune reads the `media` store separately, and the Storage screen adds it once when it reports usage.

## Scope and privacy

- The cache is scoped to the browser profile and the account id. A logout, an owner mismatch, a schema bump or an Access `401/403` drops it.
- Clearing it from Settings removes only these projections. It does **not** sign out, remove the Web Push subscription (that lives in the engine) or clear unrelated browser storage.
- The data is not encrypted at rest. It holds chat previews, message text and previously viewed media, which is why hydration waits for Access and why there is no offline read mode: the `OfflineScreen` is still the answer when the network is gone. A live tab that loses its connection can still paint media it already fetched.
- Two tabs can write the same entry. Last writer wins; a reload recomputes the byte total from the stored records.

The pure rules live in `apps/web/src/cache/policy.ts` and `preferences.ts`; the IndexedDB seam is `db.ts`; the store, the React hook, the high-level projections and the media response shape have their own modules beside them, re-exported from `cache/index.ts`. `resetCache()` is the test seam.

## Tests

`test/web/cache.test.ts` covers byte accounting, shape validation, eviction order, TTL, the IndexedDB adapter, read/write round trips for every store, corrupt record recovery, the Off setting, pruning, purging, per-kind switches, stats, deletion invalidation and the settings hook. `test/pwa/routes.test.ts` asserts the narrow service-worker exception and `test/pwa/media.test.ts` the byte-range responses. jsdom has no IndexedDB, so the SPA cache file installs `fake-indexeddb` itself; the rest of the SPA suite sees no `indexedDB` and takes the synchronous no-cache path.
