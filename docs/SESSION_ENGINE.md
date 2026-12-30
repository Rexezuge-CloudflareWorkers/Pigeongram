# Session engine

How the `SessionEngine` Durable Object works, how to drive it locally, and how to run the milestone-1/2 acceptance.

## Shape

```
browser ──HTTP──▶ Pages (static + /api/* and /user/* proxies in functions/) ──service binding──▶ worker (Hono)
                                                                                      │
                                                                        SESSION_ENGINE Durable Object
                                                                                      │
                                                                     SessionEngine (packages/backend-services/src/session/)
                                                                                      │
                                                                   MTProto over WSS (mtcute + @mtcute/wasm)
```

- One DO instance (`ENGINE_OBJECT_NAME = 'main'`) owns the account. All durable state is in its SQLite database:
  mtcute's auth keys, update cursor and DC/salt caches, plus five engine tables (`engine_wakes`, `engine_meta`,
  `engine_avatars`, `engine_unread_albums`, `engine_unread_state`). mtcute's peer and reference-message caches are
  memory-only — see [Free-tier posture](#free-tier-posture).
- The worker is **API-only** and, in production, not publicly reachable: `workers_dev: false`, no route, and the
  Pages project is the only caller (through the `API_WORKER` service binding).
- Locally the SPA talks to the worker through the Vite proxy (`/api` and `/user` are proxied from 5173 to 8787).

### Two modes

| Mode     | When                                             | What happens                                                                                         |
| -------- | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| **Wake** | Default; `alarm()` every `WAKE_INTERVAL_SECONDS` | connect → `getDifference` catch-up → record `engine_wakes` row → disconnect → re-arm                 |
| **Live** | At least one `/user/updates` socket is attached  | connect → catch up → stay connected; updates broadcast as they arrive; RPCs ride the same connection |

Leaving live: when the last socket closes, the engine disconnects and re-arms the wake cadence. A failed live
connect broadcasts `{"type":"error","message":…,"code":…}` to attached sockets — a sentence meant for the reader,
never the exception's own text — and falls back to the wake cadence. An RPC burst on a
_waking_ engine arms a 60 s idle alarm, so a session is not torn down between calls but is also not kept forever.
Account presence is therefore **offline unless a browser tab is open**.

Both modes refuse to touch the network before the account is linked (`phase: "unauthorized"`): an anonymous
client has no DC to talk to, and mtcute's updates loop restarts without backoff when it cannot fetch its initial
state — which would pin the DO's CPU forever. A pre-login wake therefore records a no-op row (so the alarm cadence
stays observable in `/user/stats`) and connects nothing.

`WAKE_INTERVAL_SECONDS` (wrangler var, default `300`, minimum `30`) is the only cadence knob.

### Push notifications

A wake sees missed messages through `getDifference` even with no tab attached, so `SessionEngine.handleEvent` offers
every `new_message` to `PushNotifier` when the engine is **not** live. Outgoing messages, messages in muted chats and
messages from blocked chats are ignored — the driver remembers the muted and blocked sets in memory, seeded from every
dialog read and folded from the matching events, so a first wake after a restart and before any list read can still
notify a muted chat once — ids are deduplicated in memory, and a short coalescing window turns a replay of forty
messages into one notification per device. The batch is flushed through `SessionLifecycle.background`, so signing a
JWT and calling a push service never hold the input gate; an empty subscription table, an invalid VAPID key or absent
FCM credentials leave the corresponding transport as a no-op.

One row per device lives in `engine_push_subscriptions` (bounded at 12 devices across both transports). The table is
written only on subscribe/unsubscribe/cleanup, never on delivery: a 404/410 from a push service or FCM drops the dead
row and three refused deliveries retire it. Signing out clears the table. Browser rows keep a public HTTPS endpoint and
a VAPID key pair; the engine sends RFC 8291-encrypted Web Push, and the browser decrypts it before the service worker
reads it. Android rows use `fcm:<registration-token>` as the endpoint and the app's P-256 public point plus a 16-byte
HKDF salt as `p256dh`/`auth`; the engine encrypts the JSON payload with ephemeral P-256 ECDH + HKDF-SHA256 and
AES-256-GCM, then posts a data-only high-priority FCM v1 message carrying `{ v: 1, ephemeral, iv, ciphertext }`. The
Android app decrypts it with the private key generated in its own storage and shows the notification itself. FCM
delivery uses the Worker's service-account secret through OAuth, with the access token cached in the DO's memory; the
service account never reaches the APK. Latency is the wake cadence — up to five minutes with the default — by design:
shortening it would spend the Free plan's row budget on alarms. A hidden mobile tab or backgrounded Android shell closes
its updates socket unless a call is active, so the engine treats it as not live and wakes the push path.

## Latency

A Durable Object hands out **one event at a time**: while a handler awaits, the next request waits behind it. Two
bridge calls therefore cost two round trips in sequence, no matter how the browser sends them — and each round trip
costs a Telegram round trip on the far side.

Inside one event the opposite holds: mtcute's transport multiplexes, so several Telegram calls can be in flight over
the one connection at the same time. **The lever is therefore: fewer events, and more concurrency inside each event.**

| Change                                                  | What it does                                                                                                                                                                         |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `batch` (`POST /user/rpc`)                              | Several read-only methods in one request, run concurrently over the one connection                                                                                                   |
| `getHistory`'s `anchorId`                               | The jump-window fallback happens server-side, instead of costing a second round trip                                                                                                 |
| Reply previews (`reply-previews.ts`)                    | An original the page names but does not contain is read inside the same event, so a quote is complete on first paint instead of waiting for a second request                         |
| `getDialogs`                                            | The chat list and the contact presences are two independent Telegram reads, run together                                                                                             |
| The replay runs outside the input gate                  | `startLive` connects, then hands the `getDifference` catch-up to `waitUntil` — it is the longest event in the system, and holding the gate for it queued every bridge call behind it |
| The storage warms up before the first event             | `blockConcurrencyWhile` runs the migrations once, while the object is still empty                                                                                                    |
| The avatar cache (`engine_avatars`)                     | A profile photo is fetched from Telegram once and kept in the DO's SQLite; the chat list asks for one avatar per row, and every one of them was a Telegram round trip                |
| Avatars load near the viewport                          | A row nobody is looking at does not ask for its photo                                                                                                                                |
| `DialogDto.lastMessage` is a trimmed `DialogMessageDto` | The chat list renders a preview, a timestamp and a media label — not the message's entities, reactions, inline markup and nested reply quote                                         |

The chat list's own read is one `batch` of `getMe` and `getDialogs`, and the updates socket's first `ready` does not
read the list again: the boot has just read it. A reconnect still does, because the list may be stale then.

## Free-tier posture

The Free plan gives 10 ms CPU per invocation (wall time on waits is not CPU) and 100,000 rows written per day,
account-wide (reset 00:00 UTC; `setAlarm` and deletes count, and an indexed row costs one write per index). The design
keeps every wake small:

- **No history backfill.** `getDifference` update state is persisted; no dialogs/messages are fetched into the DO.
  History and media are served live through the bridge while the session is connected.
- **Read paths do not accumulate writes.** mtcute refills its peer and reference-message caches on every response, so
  those caches are memory-only; persisting them would rewrite every peer on each `getDialogs`/`getHistory`. Alarms are
  coalesced (`getAlarm()` before `setAlarm()`), and the wake log, avatar cache and album ledger writes are best-effort
  so the update stream and the chat list keep working when the row budget is spent.
- **Chunked crypto, not buffered payloads.** `/user/file`, `/user/avatar` and `/user/upload` stream; uploads are
  chunked and encrypted (AES-IGE) part by part on mtcute's upload pool. Upload CPU grows with the file size, so
  `UPLOAD_MAX_BYTES` is also the CPU-affordability knob — lower it if large uploads exhaust the budget.
- **WASM crypto.** SHA-1/IGE/gzip come from `@mtcute/wasm` (57 KB), imported as a `CompiledWasm` module and
  instantiated synchronously; the JS crypto is only for the random pool and 2FA (`crypto.subtle`).
- **Small bundle.** mtcute core is ~470 KB gzip in the worker bundle; the 3 MiB Free limit has plenty of room.
- **Bounded storage.** The DO's SQLite is the only storage (no D1, no R2). `GET /user/stats` reports
  `databaseBytes` so growth is visible in the soak.
- **The call's key exchange runs in the browser.** A 2048-bit modular exponentiation costs tens of milliseconds of
  CPU, and the caller's side needs two of them. That is several times the whole per-invocation budget, so the worker
  only fetches the public prime and generator (`messages.getDhConfig`) and hands them down; the page does the
  arithmetic and keeps the shared key. The worker never sees the key.

## Bridge API

The API surface is split by prefix. `GET /api/health` is the public plane: no Cloudflare Access gate, no account
data. Every account route lives under `/user/*`; the `user/[[path]].ts` Pages Function forwards them verbatim and the
worker verifies the `Cf-Access-Jwt-Assertion` application token (signature, issuer, audience and expiry) before
forwarding to the `SessionEngine`. The Access application's policy is the allowlist; the worker does not inspect the
token's email. Unless noted, responses are JSON. A failure is `{"error": string, "code": string}` with a 4xx/5xx
status: the code is `validation`, `not_found`, `conflict`, `access`, `rate_limited`, `config`, `upstream`, `unavailable`
or `internal`, with `access_config` for missing Access configuration and `storage_write_quota` for an exhausted Free-plan
write budget. A misconfigured deployment answers `503` with the engine's configuration message.

Telegram's own refusals are mapped rather than masked (`session/rpc-errors.ts`, applied at the HTTP boundary and to
each call of a `batch`): a peer Telegram no longer offers (`CHANNEL_INVALID`, `PEER_ID_INVALID`, `CHANNEL_PRIVATE`,
`CHAT_ID_INVALID`, `USER_ID_INVALID`, `USER_NOT_PARTICIPANT`) and a message that left the chat
(`MESSAGE_ID_INVALID`, `MSG_ID_INVALID`) are `404 not_found`; a write the account may not make
(`CHAT_WRITE_FORBIDDEN`, `CHAT_ADMIN_REQUIRED`, `CHAT_RESTRICTED`, `CHAT_SEND_*_FORBIDDEN`, `USER_IS_BLOCKED`,
`USER_CREATOR` — a creator must delete their own chat rather than leave it) is `403 access`; `REACTIONS_TOO_MANY` and
`MESSAGE_NOT_MODIFIED` are
`409 conflict`; `FLOOD_WAIT_%d` is `429 rate_limited` with the seconds in its message. Every other Telegram refusal
keeps Telegram's own code text in a `400 validation`, so the reader sees what happened instead of a masked 500. The
boundary logs these at **warn** as `request.refused`; only a failure it could not attribute stays an `error` and a 500.

The public intro page cannot know whether an Access session exists until it probes `/user/state`. Its sign-in button
navigates to `GET /user/login`, which sits behind the same Access gate; after the login round-trip the worker redirects
the browser back into the SPA. The optional `next` query must be a same-origin absolute path (protocol-relative URLs,
backslashes, and CR/LF are rejected) and defaults to `/`.

| Route                         | Body / query                                     | Returns                                                     |
| ----------------------------- | ------------------------------------------------ | ----------------------------------------------------------- |
| `GET /api/health`             | —                                                | `{"status":"ok","service":"telegram-web-client"}`; public   |
| `GET /user/login`             | `?next=/path` (optional)                         | `302` into the SPA; the Access entry point                  |
| `GET /user/state`             | —                                                | `EngineStateDto` (`phase`, `authorized`, `me`, `qrUrl`, …)  |
| `POST /user/login/qr`         | —                                                | `EngineStateDto`; starts (or joins) the QR login            |
| `POST /user/login/phone`      | `{"phone": string}`                              | `EngineStateDto`; sends a login code (phone-number path)    |
| `POST /user/login/code`       | `{"code": string}`                               | `EngineStateDto`; submits the login code                    |
| `POST /user/login/password`   | `{"password": string}`                           | `EngineStateDto`; submits the 2FA cloud password            |
| `POST /user/login/cancel`     | —                                                | `EngineStateDto`; aborts an in-flight login                 |
| `POST /user/logout`           | —                                                | `{"ok": true}`; logs out, closes updates sockets, re-arms   |
| `POST /user/rpc`              | `{"method": string, "params"?: object}`          | method-specific JSON (below)                                |
| `GET /user/updates`           | WebSocket                                        | server events (below)                                       |
| `GET /user/file`              | `?chatId=&messageId=&thumb=1&quality=` + `Range` | media bytes (see below)                                     |
| `GET /user/avatar`            | `?chatId=&size=small\|big`                       | profile photo bytes (`image/jpeg`, cached a day)            |
| `GET /user/sticker`           | `?documentId=&thumb=1`                           | sticker bytes, or its thumbnail (`image/webp`)              |
| `POST /user/upload`           | query params + raw body (see below)              | `{"message": MessageDto}`; sends one file                   |
| `POST /user/upload-group`     | `?chatId=&manifest=&topicId?=` + raw body        | `{"messages": MessageDto[]}`; sends 2–10 files as one album |
| `POST /user/wake`             | —                                                | `WakeCountersDto`; runs one wake cycle now                  |
| `GET /user/stats`             | `?days=1..30` (default 7)                        | `StatsDto` (`counters`, per-day buckets, `databaseBytes`)   |
| `POST /user/push/subscribe`   | `PushSubscriptionDto`                            | `{"ok": true}`; stores one browser device                   |
| `POST /user/push/unsubscribe` | `{"endpoint": string}`                           | `{"ok": true}`; drops one browser device                    |

`GET /api/health` lives on the worker, not the engine, and is never gated; it carries no account data. The old
`/health` alias is gone, and no account route is served under `/api/*`: an old `/api/state` call is a 404.

### Media routes

`GET /user/file` serves every downloadable kind (photo/video/audio/voice/sticker/document) and a link preview's
photo, with the right content type, resolved fresh from the message on each request — no file location or
`file_reference` ever reaches the browser. The non-file media (geo points, contacts, dice, games, invoices, to-do
lists, paid media, carried stories) is never served here: `session/dto-media.ts` maps mtcute's parsed payload onto
the `nonfile-media-types` DTOs and the SPA renders read-only cards (coordinates with an external map link, the rest
labelled, with an _Open In Telegram_ link where the message has one). A carried story is the one card that goes further: with a
shell to open it, the card asks the shell to hydrate that peer at that story and open the viewer (see [Stories](#stories)); a
story's own media streams through this route by the registry-minted `storyMediaId`, never by a file reference. `thumb=1`
answers with the best thumbnail instead (video posters). Videos
and documents are served with `accept-ranges`/`content-range` so `<video>` seeking works; the engine owns each byte
window (`session/media-stream.ts`): it requests from an offset aligned to the part size mtcute will use for that file
(128/256/512/1024 KB, all divisors of 1 MB, so no part straddles a 1 MB block and nothing is rejected with
`LIMIT_INVALID`), drops the extra prefix bytes, cuts the tail at the requested end and applies backpressure
(one chunk buffered), so a slow player never pulls the file into the isolate. Browser ranges are never forwarded to
mtcute as `limit`: it accepts only whole-file sizes and throws after the response headers have already gone out —
which is what used to kill playback after the first buffered seconds. `quality=` selects a stream variant for
videos: a numeric index addresses Telegram's `alt_documents` in order (`0` is the primary document), `max` resolves
to the largest variant for downloads, and omitting it streams the primary (`Auto` in the media viewer). Only
Telegram-supplied videos carry alternative qualities; a video without any shows no resolution selector, because the
engine is a byte bridge and never transcodes.

`GET /user/avatar` resolves the peer's photo server-side. The DTOs carry an opaque `photo` token
(`ChatPhoto.uniqueFileId`) purely to bust the browser cache; the SPA appends it to the URL as `v=`. The engine keeps
the bytes in `engine_avatars`, keyed by the version token **it** resolved (never the one the caller sent), so a repeat
request is a local read instead of another `upload.getFile` round trip.

`GET /user/sticker` serves a sticker by the **decimal document id the engine minted**, never by a file reference:
the engine keeps every sticker it has read in `session/sticker-registry.ts` (a bounded memory map) and the picker
names one by that id. `thumb=1` answers with the sticker's own thumbnail, which is what a picker cell renders — an
animated or video sticker has no still frame in its payload; a static sticker without a thumbnail is served whole.
An id the registry no longer holds is a `404` rather than a Telegram round trip, and the picker reads its library
again. A `sendSticker` may carry the pack identity as a cold-start fallback, because the registry empties when the
Durable Object restarts.

The media routes are also the reason `/user/*` carries **two** per-minute budgets: `GET /user/file`,
`GET /user/avatar` and `GET /user/sticker` draw on `MEDIA_RATE_LIMIT_PER_MINUTE` (default 600), while every other route draws on
`RATE_LIMIT_PER_MINUTE` (default 120). A single budget over both counted one avatar and one byte-range as a request,
so a chat-list paint followed by a media-heavy thread hit `429 RateLimited` during ordinary browsing.

`POST /user/upload` takes the file as the **raw request body** (no multipart); everything else rides the query
string: `chatId`, `kind` (`photo` | `video` | `animation` | `voice` | `document`), `size` (required; must match
`content-length` when set), `fileName`, `mime`, `caption`, `replyTo` (a message id in the same chat), `topicId`
(the forum topic to upload into; omitted beside `commentTo`), optional
`randomId` (the client-chosen idempotency key, see below), and
optional `width`/`height`/`duration`. `commentTo` (a channel post id) turns the upload into a comment on that
post: it is sent to the linked discussion group, and `replyTo` then names a comment inside the thread instead
of a message in `chatId`. The body is streamed through the DO into mtcute's upload connection pool, so nothing
buffers in the isolate, and `UPLOAD_MAX_BYTES` (wrangler var, default 100 MB) rejects oversized requests with a
413 before Telegram is touched. The query is parsed once more at the edge with the same parser, so a rejected
upload never reaches the DO at all — workerd reads a request stream after its response when a Durable Object
answers without consuming the body (cloudflare/workerd#918). The kind is never guessed server-side: the SPA converts non-JPEG
canvas-decodable images to JPEG (what official clients do) and falls back to `document` for anything else. The
dialog's "Send As File" option skips that preparation entirely and sends every item as `kind=document` with its
original bytes, name and MIME — the path that keeps a WebP a WebP instead of the JPEG a photo message would become.

A voice note is `kind=voice` with the recording's **duration required** (`duration`, in whole seconds, at most
`VOICE_MAX_SECONDS` = 300): it becomes `InputMedia.voice`, and the engine refuses a duration that is absent or past the
cap before reading the body. The SPA records Ogg/Opus in the browser and sends the encoded file here, so no transcode
happens on the engine; the waveform is omitted, because Telegram generates one.

`POST /user/upload-group` sends an album. The body is the 2–10 files **concatenated in manifest order**, and the
`manifest` query parameter carries the per-file metadata as base64url-encoded JSON (`kind`, `size`, `fileName`, `mime`,
optional `width`/`height`/`duration`); `chatId`, `caption`, `commentTo` and `replyTo` ride along as they do for a single
file. The engine splits the one request body back into the exact byte ranges the manifest declared
(`session/upload.ts`: `UploadBodySplitter`) and hands them to mtcute's `sendMediaGroup`/`commentMediaGroup`, which
uploads the items strictly in order. The caption rides the first item only, and the reply is the album's messages
oldest first. The same parser runs at the edge, so a malformed manifest, a mixed album (a document next to a photo) or
an oversized total is rejected before the DO is touched; `UPLOAD_MAX_BYTES` caps the **total** of the album.

### RPC methods

| Method                     | Params                                                                                                               | Returns                                                                                                                                                  |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `getMe`                    | —                                                                                                                    | `{me}`                                                                                                                                                   |
| `getDialogs`               | `{limit?: 1..200, archived?: boolean}`                                                                               | `{dialogs: DialogDto[]}` (pinned first)                                                                                                                  |
| `getHistory`               | `{chatId, limit?: 1..100, offsetId?, offsetDate?, addOffset?: -50..0, anchorId?, topicId?}`                          | `{messages: MessageDto[]}` (oldest first; the oldest album at the window edge is completed; reply originals outside the window are resolved)             |
| `getPinnedMessages`        | `{chatId, limit?: 1..100, offsetId?, topicId?}`                                                                      | `{messages: MessageDto[], nextOffsetId?}` (newest first; reads Telegram's pinned search; `topicId` above General filters it to that topic)               |
| `getScheduledMessages`     | `{chatId}`                                                                                                           | `{messages: MessageDto[]}` (the queued messages, earliest send time first)                                                                               |
| `sendMessage`              | `{chatId, text, replyTo?, topicId?, randomId?, scheduleDate?}`                                                       | `{message, scheduled?}` (a queued send carries `scheduled: true` and echoes `scheduled_new`; `topicId` above General lands the send in that forum topic) |
| `forwardMessages`          | `{chatId, toChatId, toTopicId?, messageIds: number[]}`                                                               | `{messages: MessageDto[]}` (the copies in `toChatId`; `toTopicId` above General forwards into that forum topic)                                          |
| `deleteMessages`           | `{chatId, messageIds: number[]}`                                                                                     | `{chatId, messageIds}` (the ids the delete took; the engine also echoes a `deleted` update)                                                              |
| `editMessage`              | `{chatId, messageId, text, scheduleDate?}`                                                                           | `{message, scheduled?}` (server copy; `text` is the caption for media targets; echoes `edit_message`/`scheduled_edit`)                                   |
| `deleteScheduledMessages`  | `{chatId, messageIds: number[]}`                                                                                     | `{chatId, messageIds}` (echoes `scheduled_deleted`)                                                                                                      |
| `sendScheduled`            | `{chatId, messageIds: number[]}`                                                                                     | `{chatId, messageIds, messages}` (sends queued messages now; echoes `scheduled_deleted` with the live copies)                                            |
| `readHistory`              | `{chatId, maxId?, topicId?}`                                                                                         | `{}` (`topicId` above General requires `maxId`; the mark-everything form is refused from a topic view)                                                   |
| `searchMessages`           | `{chatId, query, limit?, offsetId?, topicId?}`                                                                       | `{messages, nextOffsetId?}` (`topicId` above General filters the search to that topic)                                                                   |
| `searchGlobal`             | `{query, limit?, offset?: {rate, chatId, messageId}}`                                                                | `{messages, chats: ChatDto[], next?: {rate, chatId, messageId}}`                                                                                         |
| `sendReaction`             | `{chatId, messageId, emoji?\|customEmojiId?}`                                                                        | `{message: MessageDto \| null}`                                                                                                                          |
| `sendVote`                 | `{chatId, messageId, options: number[] \| null}`                                                                     | `{poll}`                                                                                                                                                 |
| `pressCallbackButton`      | `{chatId, messageId, data}`                                                                                          | `{text: string \| null, alert: boolean, url: string \| null}`                                                                                            |
| `getPollResults`           | `{chatId, messageId}`                                                                                                | `{poll}`                                                                                                                                                 |
| `sendPoll`                 | `{chatId, question, answers, multiple?, quiz?, correctIndex?, solution?, replyTo?, topicId?, commentTo?, randomId?}` | `{message}` (a poll or quiz; `commentTo` comments it on a channel post and wins over `topicId`)                                                          |
| `getComments`              | `{chatId, messageId, limit?: 1..100, offsetId?, offsetDate?}`                                                        | `{comments, count, discussionChatId, discussionMessageId, commands, nextOffsetId?, nextOffsetDate?}`                                                     |
| `sendComment`              | `{chatId, messageId, text, replyTo?, randomId?}`                                                                     | `{message}`                                                                                                                                              |
| `getBotCommands`           | `{chatId, messageId?}`                                                                                               | `{commands: BotCommandDto[]}`                                                                                                                            |
| `setArchived`              | `{chatId, archived: boolean}`                                                                                        | `{chatId, archived}`                                                                                                                                     |
| `setPinned`                | `{chatId, pinned: boolean}`                                                                                          | `{chatId, pinned}`                                                                                                                                       |
| `setMuted`                 | `{chatId, muted: boolean, muteUntil?: number}`                                                                       | `{chatId, muted, muteUntil}` (permanent when `muteUntil` is null; echoes a `muted` update for the other tabs of the account)                             |
| `setUnreadMarked`          | `{chatId, marked: boolean}`                                                                                          | `{chatId, unreadMarked}` (marks a read chat as unread, or clears the mark; echoes an `unread_marked` update for the other tabs)                          |
| `setAutoDelete`            | `{chatId, periodSeconds}`                                                                                            | `{chatId, periodSeconds, autoDelete: true}` (echoes an `auto_delete` update for the other tabs of the account)                                           |
| `getDrafts`                | —                                                                                                                    | `{drafts: DraftDto[]}` (every draft Telegram holds, including peers no dialog names)                                                                     |
| `saveDraft`                | `{chatId, text?: string \| null, replyTo?, topicId?}`                                                                | `{chatId, text: string \| null, replyToMsgId, topicId}` (an empty text deletes the draft; echoes a `draft` update)                                       |
| `updateMyProfile`          | `{firstName?, lastName?, about?}` (present fields only; `''` clears)                                                 | `{me}` (echoes a `me` update; the engine refreshes its stored snapshot from it)                                                                          |
| `setMyUsername`            | `{username: string \| null}` (`null` removes it)                                                                     | `{me}` (echoes `me`; `USERNAME_OCCUPIED` maps to 409)                                                                                                    |
| `deleteMyProfilePhoto`     | —                                                                                                                    | `{me}` (echoes `me`)                                                                                                                                     |
| `updateChatProfile`        | `{chatId, title?, about?}` (present fields only; `''` clears the description)                                        | `{chatId, title?, about?, chatProfile: true}` (echoes `chat_profile`)                                                                                    |
| `setChatUsername`          | `{chatId, username: string \| null}` (`null` removes it)                                                             | `{chatId, username: string \| null, chatProfile: true}` (echoes `chat_profile`; `USERNAME_OCCUPIED` maps to 409)                                         |
| `deleteChatProfilePhoto`   | `{chatId}`                                                                                                           | `{chatId, photo: null, chatProfile: true}` (echoes `chat_profile`)                                                                                       |
| `POST /user/profile-photo` | `?chatId=&size=` + raw image bytes (≤ 20 MiB)                                                                        | `{me}` for the account's own photo, `{chatId, title, photo, chatProfile: true}` for a chat's (echoes `me`/`chat_profile`)                                |
| `leaveChat`                | `{chatId}`                                                                                                           | `{chatId, left: true}` (echoes a `left` update for the other tabs of the account)                                                                        |
| `deleteChat`               | `{chatId, revoke?: boolean}` (private chats; a created group/channel ignores it)                                     | `{chatId, deleted: true, revoke}` (one `messages.deleteHistory`, or `channels.deleteChannel` for its creator; echoes `chat_deleted`)                     |
| `blockUser`                | `{chatId}`                                                                                                           | `{chatId, blocked: true}` (a separate `contacts.block` after a bot's chat was deleted; no echo)                                                          |
| `setBlocked`               | `{chatId, blocked: boolean}`                                                                                         | `{chatId, blocked}` (blocks or unblocks a user; echoes a `blocked` update for the other tabs of the account)                                             |
| `setMessagePinned`         | `{chatId, messageId, pinned: boolean}`                                                                               | `{chatId, messageId, pinned}` (the engine also echoes a `message_pinned` update)                                                                         |
| `getProfile`               | `{chatId}`                                                                                                           | `{profile: ProfileDto}`                                                                                                                                  |
| `getChatMembers`           | `{chatId, query?, filter?, offset?, limit?}`                                                                         | `{members: ChatMemberDto[], total, nextOffset?}` (one participant page; Telegram caps a page at 200)                                                     |
| `setChatMemberRole`        | `{chatId, userId, admin, rights?, rank?}`                                                                            | `{chatId, userId, member, chatMember: true}` (promotes or demotes; echoes `chat_member`)                                                                 |
| `setChatMemberRestricted`  | `{chatId, userId, restricted, permissions?}`                                                                         | `{chatId, userId, member, chatMember: true}` (restricts to the named permissions, or lifts all; echoes `chat_member`)                                    |
| `setChatMemberBanned`      | `{chatId, userId, banned}`                                                                                           | `{chatId, userId, member, chatMember: true}` (bans, or lifts a ban without re-adding; echoes `chat_member`)                                              |
| `kickChatMember`           | `{chatId, userId}`                                                                                                   | `{chatId, userId, member, chatMember: true}` (Telegram's kick: ban lifted at once; echoes `chat_member`)                                                 |
| `getStories`               | `{offset?: string, archived?: boolean}`                                                                              | `{peerStories: PeerStoriesDto[], nextOffset: string \| null, total}` (one page of every peer's active stories; a batch-whitelisted read)                 |
| `getPeerStories`           | `{chatId, storyId?}`                                                                                                 | `{peerStories: PeerStoriesDto}` (one peer's stories; `storyId` hydrates a story the list does not carry; a batch-whitelisted read)                       |
| `markStoriesRead`          | `{chatId, maxId}`                                                                                                    | `{chatId, maxId, ids}` (marks a peer's stories read up to `maxId`; answer-first, no echo event in v1)                                                    |
| `getChatInviteLinks`       | `{chatId}`                                                                                                           | `{links: ChatInviteLinkDto[]}` (the account's own links, primary first; a batch-whitelisted read)                                                        |
| `getTopics`                | `{chatId, query?, offsetDate?: seconds, offsetId?, offsetTopic?, limit?: 1..100}`                                    | `{topics: TopicDto[], count, nextOffset}` (one forum topic page; a batch-whitelisted read)                                                               |
| `createTopic`              | `{chatId, title, iconColor?}`                                                                                        | `{topic}` (the fresh topic read back by id; `canManageTopics`-gated)                                                                                     |
| `editTopic`                | `{chatId, topicId, title}`                                                                                           | `{topic}` (rename only; read back by id)                                                                                                                 |
| `setTopicClosed`           | `{chatId, topicId, closed: boolean}`                                                                                 | `{ok: true}`                                                                                                                                             |
| `setTopicPinned`           | `{chatId, topicId, pinned: boolean}`                                                                                 | `{ok: true}`                                                                                                                                             |
| `reorderPinnedTopics`      | `{chatId, topicIds: number[]}` (de-duplicated, ≤100)                                                                 | `{ok: true}` (the pinned order; topics the order omits are not unpinned)                                                                                 |
| `deleteTopicHistory`       | `{chatId, topicId}`                                                                                                  | `{ok: true}`                                                                                                                                             |
| `setGeneralTopicHidden`    | `{chatId, hidden: boolean}`                                                                                          | `{ok: true}`                                                                                                                                             |
| `createChatInviteLink`     | `{chatId, name?, expiresAt?, usageLimit?, approvalNeeded?}`                                                          | `{chatId, link}` (an additional link with the named name, term, cap and approval)                                                                        |
| `revokeChatInviteLink`     | `{chatId, link}`                                                                                                     | `{chatId, link, primaryReplaced}` (revoking the primary answers its minted replacement)                                                                  |
| `regenerateChatInviteLink` | `{chatId}`                                                                                                           | `{chatId, link}` (a newly minted primary link)                                                                                                           |
| `editChatInviteLink`       | `{chatId, link, name?, expiresAt?, usageLimit?, approvalNeeded?}`                                                    | `{chatId, link}` (the edited link read back; absent fields keep their values, explicit nulls clear; the primary is refused)                              |
| `getChatJoinRequests`      | `{chatId, link?}`                                                                                                    | `{requests: ChatJoinRequestDto[]}` (who waits on an approval-gated link; a batch-whitelisted read)                                                       |
| `answerChatJoinRequest`    | `{chatId, userId, approve}`                                                                                          | `{chatId, userId, approved}` (approves or declines one pending requester; no echo — the dialog re-reads)                                                 |
| `getAuthorizations`        | —                                                                                                                    | `{authorizations: AuthorizationDto[]}` (every logged-in session, in Telegram's order; a batch-whitelisted read)                                          |
| `terminateAuthorization`   | `{hash: string}` (the session's decimal hash)                                                                        | `{hash, terminated: true}` (refuses the current session with a 403 before Telegram is touched; no echo — the section re-reads)                           |
| `resetOtherAuthorizations` | —                                                                                                                    | `{reset: true}` (ends every session but the current one; no echo — the section re-reads)                                                                 |
| `getPrivacy`               | `{key}`                                                                                                              | `{settings: PrivacySettingsDto}` (one key's preset and exception users; a batch-whitelisted read)                                                        |
| `setPrivacy`               | `{key, choice, allowUserIds, disallowUserIds}`                                                                       | `{settings: PrivacySettingsDto}` (answer-first from Telegram's returned rules; refuses `premium` for every key but `groupInvites`; no echo)              |
| `searchContacts`           | `{query?, limit?: 1..50}`                                                                                            | `{people: ChatDto[], chats: ChatDto[]}` (a blank query reads the account's contacts)                                                                     |
| `getStickerLibrary`        | —                                                                                                                    | `StickerLibraryDto` (`recent`, `faved`, `sets`)                                                                                                          |
| `getStickerSet`            | `{shortName}` or `{id, accessHash}`                                                                                  | `{set: StickerSetDto}` (a brief set carries no `stickers`)                                                                                               |
| `sendSticker`              | `{chatId, documentId, replyTo?, topicId?, randomId?, set?: {id, accessHash}}`                                        | `{message: MessageDto}`                                                                                                                                  |
| `installStickerSet`        | `{shortName}`                                                                                                        | `{set: StickerSetDto}`                                                                                                                                   |
| `resolveChat`              | `{username}\|{chatId}` (exactly one)                                                                                 | `{chat: ChatDto, member: boolean}`                                                                                                                       |
| `joinChat`                 | `{username}\|{chatId}` (exactly one)                                                                                 | `{status: 'joined'\|'request_sent'\|'webview', chat: ChatDto \| null}`                                                                                   |
| `resolveInvite`            | `{invite}` (a hash, or the `t.me/+…` link)                                                                           | `{status: 'joined', chat: ChatDto}` \| `{status: 'preview', preview: ChatInvitePreviewDto}`                                                              |
| `joinInvite`               | `{invite}` (a hash, or the `t.me/+…` link)                                                                           | `{status: 'joined'\|'request_sent'\|'webview', chat: ChatDto \| null}`                                                                                   |
| `getCallDhConfig`          | —                                                                                                                    | `{g: number, p: string (base64), version: number}`                                                                                                       |
| `requestCall`              | `{chatId, gAHash: string (base64, 32-byte SHA-256), randomId: string}`                                               | `{call: CallDto}`                                                                                                                                        |
| `receivedCall`             | `{callId}`                                                                                                           | `{}`                                                                                                                                                     |
| `acceptCall`               | `{callId, gB: string (base64)}`                                                                                      | `{call: CallDto}`                                                                                                                                        |
| `confirmCall`              | `{callId, gA: string (base64), keyFingerprint: string}`                                                              | `{call: CallDto}`                                                                                                                                        |
| `discardCall`              | `{callId, reason: 'missed'\|'disconnect'\|'hangup'\|'busy', duration, video?}`                                       | `{}`                                                                                                                                                     |
| `rateCall`                 | `{callId, rating: 1..5, comment?}`                                                                                   | `{}`                                                                                                                                                     |
| `batch`                    | `{calls: [{method, params?}]}` (1–8 calls)                                                                           | `{results: [{ok, result?, error?}]}`                                                                                                                     |

`getDialogs`'s `archived` flag reads the archive instead of the chat list: `true` returns the chats in Telegram's
peer folder `1`, `false` (the default) the ones in folder `0`. The two are separate reads on purpose — one limit over
both would cost the chat list the chats the archive holds.

`setArchived` moves a chat into the archive or brings it back out of it. The archive is Telegram's peer folder `1`,
and `folders.editPeerFolders` is the API the official clients use for it, so the move is the same one Telegram's own
clients make. The peer is resolved server-side, and the method is a write: it is not on the batch whitelist.

`setPinned` pins a chat in its list or unpins it. Telegram keeps a pinned block per peer folder, so the chat list and
the archive each pin independently; the engine resolves the peer server-side and calls `messages.toggleDialogPin` with
the requested `pinned` flag, which makes a retried call a set rather than a toggle. It is a write like `setArchived`, and
the SPA folds the `pinned` update into whichever list already holds the chat.

`setMuted` mutes a chat's notifications — permanently, or until the requested `muteUntil` (unix seconds) — or unmutes
them. The engine resolves the peer server-side and calls `account.updateNotifySettings` with that `muteUntil`, the
far-future sentinel the official clients send for "forever" when none was named, or `0` to clear it, leaving the peer's
other notification choices untouched. The expiry is validated at the bridge (a future time at most up to the sentinel)
and the picker offers only the presets — 1 Hour, 8 Hours, 2 Days, 1 Week and Forever. On the bridge a permanent mute's
expiry is `null` everywhere: `DialogDto.muteUntil` carries it (from the raw dialog's notify settings), as do the result
and the `muted` event. It is a write like `setArchived`, and because the call answers a bare boolean the engine echoes a
`muted` event itself; the raw `updateNotifySettings` maps onto the same event, considering only a single peer's settings.
A muted chat's messages never reach the push notifier: the driver remembers the muted chats with their expiries — seeded
from every dialog read, folded from every `muted` event, memory-only — and offers the notifier nothing for them while
the mute is live; a timed mute lapses on its own clock, with no update from Telegram when it passes.

`setUnreadMarked` marks a chat as unread, or clears the mark, without touching its read watermark. The engine resolves
the peer server-side and calls `messages.markDialogUnread` with the `unread` flag set to mark, absent to clear — a set
rather than a toggle, so a retry is idempotent — leaving the monoforum `parentPeer` unsent. The mark stands beside the
genuine unread count rather than inside it: `DialogDto.unreadMarked` carries it (optional, for cached paints from before
it existed), the album ledger is untouched because a marked chat has no unread members to subtract, and the SPA badges a
marked read chat as one unread message. It is a write like `setArchived`, and because the call answers a bare boolean the
engine echoes an `unread_marked` event itself; the raw `updateDialogUnreadMark` maps onto the same event, except a
monoforum-topic mark (`savedPeerId`), which this client has no surface for. Clearing the mark from a menu writes this
method, never a read receipt — there is nothing to read — while opening the chat clears it on Telegram's side, and the
SPA's read folds clear it optimistically in step.

`setAutoDelete` sets a chat's auto-delete timer, or clears it with `periodSeconds: 0`. The engine resolves the peer
server-side and calls `messages.setHistoryTTL`: from then on Telegram deletes new messages in the chat once they are
that many seconds old (the change lands in the thread as the `ttl_changed` service message the SPA already renders).
The period is validated at the bridge (a safe integer between `0` and one year) and the picker offers only the official
presets — Off, 1 Day, 1 Week, 1 Month and 1 Year. It is a write like `setArchived`, and the engine echoes an
`auto_delete` event itself, because whether mtcute dispatches the call's own `updatePeerHistoryTTL` to the raw-update
listener depends on the quiet-pts path; the same raw update from another device maps onto the same event (a missing
TTL flag on it reads as `0`, the timer having been cleared). The current period rides `DialogDto.autoDeletePeriodSeconds`
(from the dialog read) and `ProfileDto.autoDeletePeriodSeconds` (from the full peer), `null` wherever the read carried
none; `ChatDto.canSetAutoDelete` gates the setting — either party of a private chat (never Saved Messages), or a group
or channel's creator or `change_info` administrator, with Telegram's `CHAT_ADMIN_REQUIRED` as the 403 backstop. The
account-wide default (`messages.setDefaultHistoryTTL`) is a separate setting and deliberately not part of this method.
`saveDraft` keeps the composer's unsent text on Telegram, synced across the account's devices, with the message it
replies to (`replyTo`). An absent, null or blank `text` deletes the peer's draft; the engine resolves the peer
server-side and calls `messages.saveDraft` with the text exactly as typed (the composer holds plain text, so no
entities ride along). Sending a message empties the box, which is the deletion. It is a write like `setMuted`, and
because the call answers a bare boolean the engine echoes a `draft` event itself; the raw `updateDraftMessage` maps
onto the same event. `getDrafts` reads every draft Telegram holds (`messages.getAllDrafts`): the dialog read already
carries each listed chat's draft on `DialogDto.draft`, so this read exists for the peers no dialog names — a comment
in progress in a linked discussion group, whose draft's peer is the group and whose reply target is the thread's root
(or the comment being replied to). Forum-topic and monoforum drafts ride the same envelopes with a topic attached and
are skipped. The SPA debounces typing into saves (800 ms, flushed on unmount); a comment typed before its thread
exists is held locally by `(channel, post)` and flushed to the server draft once `getComments` resolves the group.

`updateMyProfile`, `setMyUsername`, `deleteMyProfilePhoto` and the photo upload edit the account's own profile from
Settings → Account. Name and bio ride `account.updateProfile` (only the fields sent; `''` clears a last name or bio);
the username is its own call because Telegram refuses a taken or invalid handle on its own terms, and its refusals map
in `rpc-errors.ts` (`USERNAME_OCCUPIED`/`USERNAME_NOT_MODIFIED` to 409, `USERNAME_INVALID` to 400). Each write answers
the fresh `MeDto` and echoes a `me` update, which the engine also folds into its stored `engine_meta` snapshot — the
only meta writes besides login, so the `getMe` read path stays write-free. The bio is **not** on `MeDto`: it rides the
profile read (`getProfile` on the account), which the settings form seeds from when it opens. Edits made in Telegram's
own clients are picked up by the next boot's `getMe`, as before.

`updateChatProfile` and `deleteChatProfilePhoto` edit a group or channel's title, description and photo from the
profile popup's Edit Profile row. `ChatDto.canEditProfile` gates the row — the creator, a basic group's administrator,
or a `change_info` administrator, conservatively false for a non-member or `min` peer, exactly the auto-delete matrix —
and Telegram's right is the backstop. The peer is resolved server-side and refused unless it is a chat. Title
(1–255 chars) and description (0–255) are validated in `params.ts`; the engine echoes a `chat_profile` event carrying
only the fields the write touched (`null` photo/about means cleared). The photo itself arrives on
`POST /user/profile-photo`, a raw-body route beside the message uploads: the shared parser caps it at 20 MiB and the
edge pre-flights it like every upload, the engine branches on whether the named peer is the account itself (decided
from `users.getUsers`, never the caller's claim), and the driver publishes the echo because the route never passes
through the RPC dispatcher. Both set paths re-read the peer so the returned photo token is fresh — the SPA busts its
avatar cache by token. `setChatUsername` is the username half of the same editor, its own bridge method beside the
title and description edit exactly like `setMyUsername` beside `updateMyProfile`: `channels.updateUsername` is a
separate Telegram call whose refusals (taken, invalid) must not fail a landed title change. The field is gated by
`ChatDto.canEditUsername` — the same creator / `change_info` matrix narrowed to the chats that can carry a public
link (a channel, supergroup, gigagroup or community; a basic group has none and a monoforum is not a chat of its
own) — validated with the account handle's grammar, and echoed on the same `chat_profile` event with the applied
username or its removed `null`. Video profile photos and a cropper are deliberately not part of this pass.

`leaveChat` calls mtcute's high-level `leaveChat(chatId)` with a marked id — `channels.leaveChannel` for a channel or
supergroup, `messages.deleteChatUser` for a basic group — and answers `{chatId, left: true}`. It is a write and stays off
the batch whitelist. `ChatDto.canLeave` gates the affordance: a group or channel the account joined and did not create;
a creator, a chat the account left and a `min` peer all say no, because Telegram makes a creator delete their own chat
instead and a `min` peer's flags cannot be trusted. Telegram's `USER_CREATOR` refusal maps to a 403 and
`USER_NOT_PARTICIPANT` to a 404, so a stale row is dropped rather than retried. mtcute feeds the leave's own update
through `handleClientUpdate`, so the engine broadcasts a `left` event itself: another tab of the account drops the row
and retreats from the chat at once, while the tab that asked folds the same change locally.

`deleteChat` has two Telegram shapes, chosen by the engine from the peer it resolves itself. For a **private
chat** it removes the history and dialog on this account: mtcute's `deleteHistory` with `mode: 'delete'` sends
`messages.deleteHistory` with `justClear: false, revoke: false`. The `revoke` flag (`{chatId, revoke?}`, absent
meaning this account only) is on that same call — it deletes the messages for both parties — not a second request,
because there is no history left to revoke after the first one ran. For a **group or channel the account created**
it deletes the chat itself, for everyone: `channels.deleteChannel` for a channel or supergroup, mtcute's legacy
deletion (`messages.deleteChatUser` with revoke, then `messages.deleteChat`) for a basic group. A creator cannot
leave their own chat, so this is their only way out; `ChatDto.canDeleteChat` gates it (creator, member, not a
`min` peer, not a monoforum) and the engine re-checks the resolved chat before touching Telegram — a non-creator
is a 403, so the rule does not depend on the SPA hiding the action. The answer reports the mode actually applied:
an owned chat always answers `revoke: true`. Blocking a bot is its own `blockUser` RPC (`contacts.block`) issued
after a private delete succeeds: a refusal there is reported as a toast, never as a failed deletion, and never
rolls the chat back. Both are writes and stay off the batch whitelist.

`setBlocked` is the standalone form: it blocks or unblocks a user without touching the chat's history, for the chat
list's context menu, the thread header's ⋮ and the profile popup. Blocking asks for confirmation in the shell;
unblocking writes at once, and both are optimistic with the mute's rollback. A basic user object carries no blocked
flag (it lives on the full user, which is where `ProfileDto.blocked` reads it), so the dialog read learns the state
from one `contacts.getBlocked` per session, run beside the list read and remembered in the driver's in-memory tracker
alongside the muted chats — seeded once, folded from each `blocked` echo and each profile read, forgotten at sign-out.
That tracker is also what keeps a blocked chat's messages out of browser push, exactly like a mute. The engine refuses
the account's own peer and any non-user before Telegram is touched; `ChatDto.canBlock` gates the affordances (a person
or bot, never the account itself, never a `min` peer). Telegram sends no blocked update this client can map and the
call answers a bare boolean, so the engine echoes a `blocked` event itself; `blockUser` stays echo-less, because the
delete's echo already dropped the row. In the SPA a blocked open chat replaces the composer with a notice and an
Unblock action, since a send would go nowhere.

`deleteHistory` answers with a quiet pts step, so like `deleteMessages` the engine broadcasts a `chat_deleted` echo:
another tab drops the row and an open thread retreats to the list, while the tab that asked folds the same drop a
second time. Dropping by id twice is free.

`getPinnedMessages` reads a page of a chat's pinned messages through Telegram's pinned search
(`messages.search` with `inputMessagesFilterPinned`), newest first. The page's cursor is the oldest message it
returned, so "Load Older Pinned Messages" is the same read with `offsetId`. It is read-only and on the batch
whitelist: the chat screen asks for its first page (`limit: 1`) beside the window, and the thread's banner paints
without a second round trip. `MessageDto.pinned` comes from mtcute's `message.isPinned`, which is what makes the
message menu read Pin or Unpin. `ChatDto.canPinMessages` gates the menu conservatively — creator yes, a channel or
supergroup admin with the `pin_messages` right, a basic group member whose chat and default rights allow it, and no
for a chat the account left or a `min` peer — while Telegram remains the backstop.

`setMessagePinned` pins or unpins one message through mtcute's `pinMessage`/`unpinMessage`, naming the
message and the requested flag, so a retried call is a set rather than a toggle. It is a write, not on the batch
whitelist. mtcute can answer it with a quiet pts step instead of `updatePinnedMessages`, so the engine broadcasts the
`message_pinned` event the call implies itself; a second tab would otherwise keep the old banner.

`getChatMembers` reads one page of a chat's participants through mtcute's `getChatMembers` — the member as a
`ChatDto` (presence included, deleted accounts dropped) plus the role, custom title, join date and rights the
participant list alone knows. It is a read, so it may ride a batch beside the profile it hangs off; the limit is
clamped to the 200 participants Telegram answers at most, and the page's `nextOffset` is the raw offset, so a
dropped deleted row never stalls paging. The SPA serves it memory-only from the profile popup's Members row:
no IndexedDB kind, because a roster served stale from disk is worse than the round trip.

The four writes — `setChatMemberRole`, `setChatMemberRestricted`, `setChatMemberBanned`, `kickChatMember` — are
writes, off the batch whitelist, and each re-checks the account's standing before Telegram is touched: the
resolved chat must say the account may manage members (`canManageMembers`: the creator, a `banUsers`/`addAdmins`
administrator, or a basic group's administrator; the same matrix `ChatDto.canManageMembers` carries), or the
write is a 403 here rather than a refusal after the fact. Rights travel in the client's own words —
`ChatAdminRightsDto` names what an administrator may do, `ChatMemberPermissionsDto` what a restricted member may
still do — and the engine inverts the latter onto Telegram's banned-rights spelling at the bridge, fanning the
coarse permissions over the per-subtype flags. Each write answers with the member read back (`member: null` when
it no longer reads), and the engine echoes a `chat_member` event on top, because mtcute may swallow the call's
own participant update into a quiet pts step; the raw `updateChannelParticipant` from another session maps onto
the same event (a new participant absent, or a `left` standing, reads as `member: null`). Basic groups ride
`updateChatParticipants`, a whole-list versioned update this client does not fold live; their lists read fresh on
open. The SPA's member writes are answer-first (promote, restrict, ban and kick repaint only on the bridge's
word, like leaving), the open list refolds on every `chat_member` for its chat, and moderator targets an
administrator cannot act on — another administrator, unless the account is the creator — are offered no actions.

`getChatInviteLinks` reads the account's own invite links for a group or channel through mtcute's
`getInviteLinks` (the primary link first, then the additional ones it created; revoked links are not read), and
`createChatInviteLink`, `revokeChatInviteLink` and `regenerateChatInviteLink` mint, kill and re-mint them through
`createInviteLink`, `revokeInviteLink` and `exportInviteLink`. `editChatInviteLink` renames, reterms, recaps or
re-gates one additional link, and `getChatJoinRequests` / `answerChatJoinRequest` list and answer the people
waiting on an approval-gated link (through mtcute's `getInviteLinkMembers` with `requested` and
`hideJoinRequest`). Create and edit are raw TL calls — the same calls mtcute's wrappers make — because both carry
the link's admin-only name (`ChatInviteLinkDto.name`, trimmed to 32 characters) that the wrappers do not pass; an
edit's cleared fields send Telegram's zero (expiry and cap 0, an empty title), a reading unverified against a live
account until M1. Every method re-checks the account's standing before Telegram is touched: the resolved chat
must say the account may manage invite links (`canManageInviteLinks`: the creator, an `inviteUsers` administrator,
or a basic group's administrator; never a person, a `min` peer, a monoforum or a chat the account is not in), or it
is a 403 here rather than Telegram's refusal after the fact. A link another administrator created arrives censored
(its tail is `...`); the DTO names it through `isMine: false`, the dialog offers it no copy, edit or revoke, and
the writes refuse a censored or non-Telegram address at the bridge. Revoking the primary link makes Telegram mint
a replacement, which `primaryReplaced` reports with the replacement in `link`; the primary link itself cannot be
edited and the bridge refuses it. Term and cap are validated at the bridge (a future expiry within about a year, a
usage limit of 1…99,999). The writes are answer-first in the SPA — like the member writes, they repaint only on the
bridge's word — and no write echoes an update, because Telegram sends none for invite links or for a user account's
join-request answers: the dialog reads fresh on open and after its own writes, and no table is written, so the
free-tier budget is untouched. Paid subscription links are deliberately not part of this surface.

Scheduled messages are ordinary Telegram messages with a future `date`, read with mtcute's
`getAllScheduledMessages` and crossed over the bridge as the same `MessageDto` a history window
carries. `scheduleDate` is unix milliseconds in UTC; the engine refuses a time less than 30 seconds
away or more than a year out, before any Telegram call, so a past slot cannot turn into an
immediate send. mtcute names the send option `schedule` (a `Date`) and the edit option
`scheduleDate`; the engine makes that translation. `deleteScheduledMessages` drops a slot, and
`sendScheduled` sends it ahead of time and answers with the live copies. The engine echoes
`scheduled_new`, `scheduled_edit` and `scheduled_deleted` because mtcute can turn the corresponding
call's own update into a quiet pts step; Telegram's raw `updateNewScheduledMessage` and
`updateDeleteScheduledMessages` map to the same events on other sessions. The SPA holds the queue
beside the thread, never inside `ChatThread.messages` or `DialogDto.lastMessage`.

`getHistory`'s `anchorId` names the message the window has to hold: the engine reads _around_ it (with the newer
context beside it) and, when the first read missed it — a deleted post, or one past the end of the history — reads the
page that ends at it instead. The fallback the SPA used to spend a second round trip on now happens server-side.

`getHistory`'s `topicId` (a forum topic id: `1` is General, anything above is a topic's opening-message id) reads
one topic's window instead of the chat's. `messages.getHistory` has no thread filter, so the engine reads the
window through mtcute's `searchMessages` with the topic as `threadId` (`topMsgId`), an empty query and the empty
filter — the only high-level read that can — keeping `offsetId`/`addOffset`/`anchorId` semantics inside the topic
and dropping `offsetDate`, which a search offset does not carry. The oldest album completes through the same
search. Two live behaviours are unverified until a real forum account settles them: Telegram accepting the
empty-query search with `topMsgId`, and `addOffset` skipping inside a topic thread.

`getTopics` reads one page of a forum supergroup's topics through mtcute's `getForumTopics`. The chat resolves
server-side first: a resolved full peer that is not a forum is a 404, while a `min` peer or an unresolved chat
proceeds and lets Telegram answer. `TopicDto.date` is creation time in unix milliseconds; the pagination triple
(`offsetDate` in, `nextOffset.date` out) stays in the unix **seconds** Telegram's offset speaks and round-trips
verbatim, like `getHistory`'s `offsetDate`. A topic whose top message the response did not carry — mtcute's
`lastMessage` getter throws there — lists with `lastMessage: null` instead of failing the page. Messages carry
their topic on `MessageDto.topicId`/`DialogMessageDto.topicId` (null outside a forum, `1` for General), computed
engine-side from the raw reply header; `ChatDto.isForum` names the forum supergroups. `TopicDto.isGeneralHidden`
carries the General topic's raw `hidden` flag.

The seven topic writes — `createTopic`, `editTopic`, `setTopicClosed`, `setTopicPinned`, `reorderPinnedTopics`,
`deleteTopicHistory` and `setGeneralTopicHidden` — go through the matching mtcute calls (`createForumTopic`,
`editForumTopic` with the title only, `toggleForumTopicClosed`, `toggleForumTopicPinned`,
`reorderPinnedForumTopics`, `deleteForumTopicHistory(chatId, topicId)` and `toggleGeneralTopicHidden`) and are
writes, off the batch whitelist. Every one re-checks the account's standing before Telegram is touched: the
resolved chat must say the account may manage its topics (`canManageTopics`: the creator or a `manageTopics`
administrator of a full forum supergroup; never a `min` peer, a monoforum, a plain supergroup or a chat the
account is not in), or it is a 403 here rather than Telegram's refusal after the fact — and a chat Telegram no
longer offers is a 404, the member writes' shape. Titles are trimmed to 1..128 characters at the bridge and an
icon colour is one of the six RGB palette values mtcute names `ForumTopic.COLOR_*`; a colour is set only at creation (mtcute's edit takes a
custom-emoji icon only, and Telegram fixes the colour then). A reorder de-duplicates its ids keeping the first
occurrence and caps the result at 100. Create and edit answer with the topic read back through
`getForumTopicsById` — mtcute's create answers the service message, whose reply thread (or its own id for a user
account) names the new topic — falling back to a minimal DTO built from the write itself when the read-back comes
back empty. No write echoes an update: Telegram's own `topic_created`/`topic_edited` service messages carry the
change (a close or a General hide rides the edited message's flags), and the SPA refetches its list on them and
on its own writes' answers. Closing the General topic is not special-cased at the bridge; Telegram refuses it.
Turning the whole forum on or off (`toggleForum`, owner-only) and custom-emoji topic icons are not exposed.

`searchGlobal` searches every chat the account can read, and it answers the chats its page names as well as the
messages: a hit may belong to a chat the loaded dialog list does not carry, and the row still has to say where it came
from. Its cursor is Telegram's own `{rate, chatId, messageId}` triple, and the chat id is the only part that crosses
the bridge — the engine resolves it back to a peer on the next page, so no access hash leaves the DO. The SPA keeps the
cursor opaque and sends it back verbatim for "load more".

`batch` runs several **read-only** methods in one request (see [Latency](#latency) below). The whitelist is
`getMe`, `getDialogs`, `getHistory`, `getPinnedMessages`, `getScheduledMessages`, `searchMessages`, `searchGlobal`, `getPollResults`,
`getComments`, `getBotCommands`, `getProfile`, `getDrafts`, `getTopics`, `getStories`, `getPeerStories`,
`getAuthorizations`, `getPrivacy`, `getStickerLibrary`, `getStickerSet`, `resolveChat` and `resolveInvite`; a
write is a 400, because a batch runs its calls concurrently and a write would have no defined completion order.
`readHistory` is excluded for the same reason it stays a single call: it moves the account's read watermark,
`markStoriesRead` likewise because it moves a peer's stories read watermark, `setArchived` because it moves a chat
between the chat list and the archive, `setPinned` because it changes the dialog's
pinned block, `setMuted` because it changes the dialog's notification state, `setAutoDelete` because it changes the
chat's history TTL, `setMessagePinned` because it changes which message a chat holds pinned, `saveDraft` because a
debounced typing save has no defined place in a concurrent batch, the profile writes
(`updateMyProfile`, `setMyUsername`, `deleteMyProfilePhoto`, `updateChatProfile`, `setChatUsername`, `deleteChatProfilePhoto`) because
they change what the account or a chat is called and shown as, `setBlocked` because it changes whether the other
party can reach the account at all, and `joinChat`/`joinInvite`/
`leaveChat` because they change the account's membership. Each call reports its own outcome, so
one broken read (a post without a comments section) never takes the reads beside it down with it.

`chatId` is always a **marked** peer id: users positive, basic groups `-id`, channels/supergroups `-100…`.
The client never sends raw MTProto; the engine resolves peers server-side.

`randomId` is an optional client-chosen Telegram `random_id`: a positive decimal 64-bit integer that the engine
forwards to `sendText`/`commentText`/`sendMedia`. The SPA generates one per composed message and reuses it when a
failed send is retried, so a retry whose first attempt actually reached Telegram is dropped by Telegram instead of
posting the message twice. It is validated like every other parameter, so a malformed value is a 400 before the
network is touched. `POST /user/upload` takes it as a query parameter; an album (`POST /user/upload-group`) has none,
because Telegram picks the group's id — a retried album is a new album.

`getBotCommands` reads the slash-command menu Telegram associates with a chat. Commands are not part of the
dialog peer, so the engine looks at the full info instead: a user (`users.getFullUser`) carries one
`botInfo.commands` for a bot's private chat, while a group or supergroup (`messages.getFullChat`) carries one
`botInfo` per bot. The bridge flattens the group list, de-duplicates command names and returns
`{command, description}` in Telegram's order; an empty list is a normal answer, not an error. The SPA asks for
this when a bot, group or supergroup thread opens and offers the menu from the composer.

`messageId` names a channel post whose comment thread is the target: the engine resolves the linked discussion
group with `messages.getDiscussionMessage` and reads that group's menu, so the comments composer offers the
commands its own group's bots registered. A post without a thread yet answers an empty list. The SPA takes the
same menu from `getComments` (see below), so it does not spend a second request on it.

`getProfile` reads what the chat list has no room for: the bio of a person, the description and member count of a
group or a channel. Like the command menu, the answer is in the peer's full info, so the engine reads the full user
for a positive id and the full chat for a negative one. A bot's own description stands in for its bio, which a bot
usually leaves empty. The read is on demand — the SPA asks for it when the reader opens the profile, so a thread open
pays for nothing. It is on the batch whitelist, because it is a read like the others.

`getStickerLibrary` reads the picker's opening screen in one engine event: the account's recent stickers, its saved
stickers and the installed packs. Telegram has no high-level recent/faved read in mtcute, so the engine makes the
raw `messages.getRecentStickers`/`getFavedStickers` calls (with `Long.ZERO` as the cache hash) and parses each
document into a `Sticker`; the three reads run concurrently over the one connection. Only regular packs are listed —
an emoji or mask pack holds documents this client cannot send as a sticker yet. `getStickerSet` reads one pack,
either by short name (the form a `t.me/addstickers` link carries) or by `{id, accessHash}`; a _brief_ set carries no
stickers, so the DTO answers an empty `stickers` list and the picker reads the pack in full when the reader opens it.

Every sticker the engine maps is remembered in `session/sticker-registry.ts`, and the DTO's `id` is its decimal
document id — the browser never sees a file reference or an access hash. `sendSticker` resolves that id from the
registry, or, after a restart emptied it, from the pack the SPA carried as `set: {id, accessHash}`; an id neither can
resolve is a `404`, not a retry loop. The send reuses the request's `randomId` on a retry, exactly as a text send
does. `installStickerSet` is the `t.me/addstickers` outcome: `messages.installStickerSet` plus the full pack, so the
toast can name what was added. The library and the pack read are on the batch whitelist; sending and installing are
writes.

`resolveChat` turns a public username or a marked peer id into a chat DTO and says whether the account is in it. It
is what a `t.me` link or a forward's origin goes through when the loaded dialog list does not carry the chat: a
username is the durable address, while a marked id resolves only while the engine still has the peer's access hash. A
public channel or supergroup the account has not joined is readable as a **preview** — `member: false` — and the DTO
then reports `canSendMessages: false`, so the SPA offers Join instead of a composer that would fail. A target that
Telegram does not know (or this session has no access hash for) is a `404`, which the SPA hands to the installed app.
The method is read-only and on the batch whitelist.

`joinChat` resolves the same target, answers `joined` without a write when the account is already in it, and otherwise
calls `joinChat` with the resolved username (falling back to the requested target when the peer has none). The result
is Telegram's own outcome: `joined` carries the chat, `request_sent` means an admin must approve the request, and
`webview` means a guard bot wants its web view opened. It is a write, so it stays out of a batch.

`resolveInvite` turns a private invite link (`t.me/+hash`, `t.me/joinchat/hash`, `tg://join?invite=hash`) into what the
account can do with it. It normalizes the request to the bare hash and asks Telegram's `messages.checkChatInvite`, which
answers three ways: the account is already in the chat (`chatInviteAlready`), it may still read the chat until a date
(`chatInvitePeek`), or it is not in it and Telegram describes the chat without a peer (`chatInvite`). The first two
answer `{status: 'joined', chat}` after storing the chat in the peer cache — a member chat is normally a dialog, but the
archive is read only when the reader opens it, so the following `getHistory` must not be left without an access hash.
The third answers `{status: 'preview', preview}` with the title, kind, member count, approval flag and description the
join card shows; there is no chat to open until the join succeeds. An expired or malformed link is answered by code
(`invite_expired`, `invite_invalid`) so the card can say which it was. The method is read-only and on the batch
whitelist.

`joinInvite` calls Telegram's `importChatInvite` through mtcute's `joinChat`, with the same three outcomes as a public
chat's join: `joined` carries the chat, `request_sent` means an admin must approve, and `webview` means a guard bot wants
its web view opened. `USER_ALREADY_PARTICIPANT` — the account joined between the card and the tap — resolves the invite
again and answers `joined`. It is a write, so it stays out of a batch.

`resolveChat`, `joinChat`, `resolveInvite` and `joinInvite` are deliberately narrow: a private `t.me/c/<id>` link
resolves only when the engine already knows the peer, and only the two invite methods can turn a bearer hash into a
membership. There is no history backfill and no storage write on any of them beyond the peer cache.

`DialogDto` carries the chat, its `lastMessage`, `unread`, `readInboxMaxId` (the read watermark: the
last read incoming message) and `readOutboxMaxId` (the last outgoing message the peer has read), plus
`pinned`/`muted` and `archived` (whether the chat sits in the account's archive — Telegram's peer folder `1`; every
other chat is in folder `0`). When a chat has unread messages, the SPA opens at the first incoming message after the
inbox watermark with about ten already-read messages of context above it, not at the bottom, and offers "Load Newer
Messages" until the loaded range reaches the newest message. It renders a single check for sent own messages and a
double check up to the outbox watermark. `readHistory`'s optional `maxId` reports how far the user actually scrolled
(omitted, it reads the whole history — the comments screen's behavior). `ChatDto.presence` carries the peer's online
state — see [Presence](#presence) below. `canDeleteMessages` gates the delete affordance on someone else's message:
the creator may always delete, an administrator only with the `delete_messages` right (a basic group's administrator
always may), and a chat the account is not in, or a `min` peer whose rights are unknown, answers false. The account's
own messages are deletable everywhere and the SPA decides that itself, without the flag.

`unread` is Telegram's own count **minus the album surplus** — see
[Albums count once](#albums-count-once) below.

`MessageDto` carries rich text alongside the plain `text`: `entities` (UTF-16 spans — bold/italic/spoiler/
code blocks, `text_link`/`url`/`mention` links) and `reactions` (emoji aggregates, each with its `count` and
a `chosen` flag for the current user). `sendReaction` sets the caller's reaction (`emoji` for unicode, or
`customEmojiId` for a custom emoji document), or removes it when both are null/omitted. Channel posts also
carry `views` (`null` for every other message), so the thread renders the counter beside the timestamp and
keeps it ticking from the live `views` update while the post is loaded.

Service messages carry no text of their own (`mtcute` deliberately returns an empty string), so the bridge
fills `text` with the English label the UI renders — currently the auto-delete timer change, including the
disabled and channel variants. Other actions keep their empty text until they get a label of their own.

A poll message carries `poll` beside `media` — Telegram's `messageMediaPoll` has no file, so it never shows up in
`media`. `MessagePollDto` holds the question, the answers in Telegram's order and the flags the UI needs (`quiz`,
`multiple`, `revotingDisabled`, `hideResultsUntilClose`, `closed`, `solution`); `id` is the decimal poll id the
updates name it by. Per-answer `voters`/`correct` and `totalVoters` stay `null` when Telegram did not share the
results with the poll — a quiz before this account answers, or one that hides them until it closes — and `null`
keeps "unknown" apart from zero voters. `sendVote` therefore takes answer **indexes** against the live message
(Telegram caps a poll at ten answers) rather than raw option bytes: the engine resolves them server-side, so a
stale list can never send a wrong answer's bytes. `null`/omitted `options` retracts the vote. The comments screen
votes through the same RPCs, including polls on the pinned channel post and on comments in the discussion group.
`sendPoll` is the create half: a question (1–255 chars) and 2–10 answers (1–100 chars each, trimmed, no repeats),
validated in `session/poll-params.ts`, sent through mtcute's poll/quiz media. A quiz names one `correctIndex` and an
optional `solution`, and always takes a single vote. A user account cannot poll a private chat (Telegram answers
`MEDIA_INVALID`), so the SPA offers creation only in groups and channels — and in a channel post's comments, where
`commentTo` routes it into the discussion group exactly like a comment (the thread root, or `commentMedia` while no
thread exists). It is a write and stays off the batch whitelist; there is no optimistic row — the dialog holds the form
until the answer lands, then the caller folds the returned message.

A message's media arrives as `media` only for the kinds the UI can draw (`photo`, `video`, `animation`, `audio`,
`voice`, `sticker`, `document`). Two non-file kinds ride beside it: polls through `poll` and link previews through
`webPage`. A payload this client's MTProto layer cannot read — Telegram substitutes `messageMediaUnsupported` for a
media type newer than the layer we advertise, **and blanks the caption** — is carried as `kind: 'unsupported'` with
every other field null, so the SPA renders a labelled card with an _Open In Telegram_ link instead of an empty bubble.
A rich post carries `rich` instead: every `pageBlock*` constructor the pinned layer names (headings, paragraphs and
their variants, preformatted, divider, details, quotes, lists, tables, photo/video/audio/document, collage, slideshow,
embed, embed-post, button row, math, author-date, channel, related articles and map) maps to a typed `RichBlockDto`, and a
constructor the layer does not know yet stays an `unsupported` block carrying its TL name. Inline rich text is flattened to
the text/entities shape — including subscript/superscript/marked spans, diffs and inline images (an `image` span over one
placeholder character, resolved through `documentId`) — and bot-supplied embed HTML never crosses the bridge. Rich media
streams through `GET /user/file` with `photoId` (photos) or `documentId` (documents), resolved server-side from the rich
message's own lists. A widget (since layer 233) is carried as `kind: 'widget'` with its zlib payload (base64) and the server's flags in `widget`;
the SPA inflates it and renders it read-only in the official sandbox. There is no file route for it — the document is
inside the message — and it is never downloadable. See [TELEGRAM_WIDGETS.md](TELEGRAM_WIDGETS.md). Geo points, contacts,
games, paid media and todo lists stay text-only (`media` null) until they get a UI of their own; a carried story crosses as its
own `story` payload instead, and its card opens the stories viewer (see [Stories](#stories)).

A link preview carries `webPage` beside `media` — Telegram's `messageMediaWebPage` has no message file either, so
`media` stays null. `MessageWebPageDto` holds the page's `url` and `displayUrl`, `siteName`/`title`/`description`
(Telegram's `author` stands in for a missing description), its `displaySize` layout hint (`small` keeps the
thumbnail beside the text, `large` puts it above) and the preview photo's `id`/dimensions. Only `http(s)` URLs are
carried; anything else degrades to a text-only message. The photo is served by `GET /user/file` from the message
itself, with the photo id as the `v=` cache-buster, so the browser never fetches the linked page or its image: a
preview leaks nothing to the site until the card is opened.

A message's inline keyboard arrives as `markup`: Telegram's rows of `MessageButtonDto`, each with its `text`, optional
`style` and a discriminated `kind`. Callback buttons carry their opaque payload as base64 `data` (JSON has no byte
string), URL/web-view buttons carry what they open, and copy buttons carry the text they place on the clipboard. The
remaining kinds (games, payments, URL authorization, inline-mode switches, user profiles, password-protected
callbacks, buttons Telegram already disabled) are carried so the SPA can show them visibly disabled instead of
dropping them. `pressCallbackButton` decodes `data` (at most Telegram's 64 bytes) and forwards the press through
`messages.getBotCallbackAnswer`; its result tells the SPA what the bot answered (`text`), whether it asked for an alert
rather than a toast, and whether it asked to open a `url`. Bots can remove or replace a keyboard with `edit_message`,
which already replaces the whole message DTO, so no extra update type is needed.

A message's reply keyboard — the custom keyboard a bot shows in place of the composer — arrives apart from `markup`
as `replyKeyboard`: a `keyboard` carrying Telegram's rows of `MessageReplyKeyboardButtonDto` (a text button sends its
text, a web view button opens its Mini App, and the contact/location/poll/peer requests are carried so the SPA can
show them disabled), the one-time flag and Telegram's composer placeholder; a `hide` removal; or a `force_reply`
request. The keyboard belongs to the chat rather than to the bubble, so the SPA shows the newest message's markup —
including one the socket delivered while the loaded window is behind a backlog.

`groupedId` marks album membership: Telegram delivers one album as several messages that share that id, and
the SPA renders them as one bubble while every message stays addressable for reactions, replies and read
receipts. Telegram stores album reactions on the first message, so the UI exposes that one; `getHistory`
pulls in the older members of a window's oldest album so a page never splits one.

`forwardMessages` moves one message or an album (`messageIds`, 1–100 distinct source-chat ids) into
`toChatId` and answers with the copies Telegram created there, so the SPA can fold them into the destination
dialog without waiting for the socket. The destination picker offers only dialogs whose `canSendMessages` is
true; protected content can still be rejected by Telegram, in which case the error stays in the picker.

`deleteMessages` deletes for **everyone**, on every device and in the account's own clients: it always calls with
`revoke: true`, because Telegram's "delete for me" is session-scoped and the message would reappear on the next read.
The ids are a display group — a single message, or every member of an album. The engine prunes the ids from the album
ledger, since a deleted unread album member is never read and `pruneRead` would never cover it. mtcute answers the call
with a quiet pts step instead of Telegram's `updateDeleteMessages`/`updateDeleteChannelMessages`, so the engine
broadcasts the `deleted` event the call implies itself; a second tab would otherwise keep the message on screen.

`editMessage` replaces the text of one of the account's own messages — or, when the message carries single file
media, its caption — and answers with the message as Telegram now holds it, `editDate` included, so the requesting
tab folds server truth rather than a guess. The engine reads the target first (`session/edit-media.ts`) to pick the
branch: a text message keeps the 4096-character, non-empty bound, while a photo, video, animation, document, audio
or voice message passes its existing media back as an `inputMedia` reference with the new caption (at most 1024
characters, empty clears) and uploads nothing. Telegram refuses an edit that changes nothing
(`MESSAGE_NOT_MODIFIED`, a `409 conflict`) and one of a service message; a poll, an album member, a sticker, a link
preview and the read-only payload media are refused at the bridge before Telegram is touched, and the SPA withholds
the affordance likewise. Whether the target read sees a queued (scheduled) message, and whether a spoiler or
self-destructing media keeps its flags through the passed-back reference, are unverified live until M1. mtcute can
answer the call with a quiet pts step instead of the edit's own update, so the engine broadcasts the `edit_message`
event the call implies itself; both folds are keyed by message id, which makes the repetition free.

`getHistory`'s `addOffset` skips that many messages from `offsetId` (negative is towards newer), which is how a
`t.me` post link opens a window _around_ the linked post instead of the newest messages: half the page, capped at
twenty-five messages, lands on the newer side so the post sits mid-window. The same parameter opens a chat with unread
messages at its first unread: the SPA asks for a twenty-message opening page with `offsetId` at the read watermark and
`addOffset: -5`, which puts about fifteen read messages above the divider and five into the backlog. Each
"Load Newer Messages" step then reads 50 from the loaded range's newest message with `addOffset: -50`, and "Load Older
Messages" reads 50 before the loaded range. A reopen of a fully-read chat paints the SPA's in-memory cached window
first and revalidates its newest page beside it, so it does not wait for a read at all. `offsetId` alone is accepted
(the link names the post but not its date, so the omitted date reads as 0).

A message that replies to another carries `reply`: where the original lives (`origin`), its `messageId`/`chatId`
when known, `senderName`/`outgoing`/`date`, explicit quote `text`/`entities`, `mediaKind`, and the `quote` flag.
Same-chat headers carry only the message id, so the SPA resolves the quote's sender and snippet from the thread it
already has. When the original sits outside the page, the engine reads it during that same read
(`session/reply-previews.ts`: one `getMessages` per chat for the ids the page names but does not contain) and fills
`senderName`/`outgoing`/`date`/`text`/`entities`/`mediaKind`, so the quote is complete on the first paint. A loaded
original still wins over that snapshot, so an edit is never hidden by a stale preview; a reply that arrives live for
an out-of-page message keeps the "Quoted Content Unavailable" body until its thread is read again. `sendMessage` takes
`replyTo` (a message id in the same chat) to send one.

A forwarded message carries `forward`: the origin's `senderId`/`senderName`/`senderUsername` (a hidden forward's
name instead of an id), the original's `date`, the original chat/message for saved-messages forwards and channel posts
(`fromChatId`/`fromMessageId`), and the post `signature` when the header has one. `packages/backend-services/src/session/dto.ts` maps
it from Telegram's forward header, and the bubble renders a "Forwarded from …" line above the sender name. Only the
origin name is a control: it opens the origin chat when that chat is among the loaded dialogs, and otherwise hands off
to the installed app by username or marked id.

### Channel-post comments

A channel post's `comments` field (`hasComments`, `count`, `discussionChatId`) comes from Telegram's `replies`
header — the pointer into the channel's linked discussion group. Comments themselves live in that group: the
post is mirrored there as a root message and every comment replies into its thread.

`getComments` resolves the group with `messages.getDiscussionMessage` and reads one window of the thread with
`messages.getReplies` (oldest first, newest window unless a cursor is passed); the root message is dropped and
the cursor is the oldest comment of the window. The thread-start window is returned newest-first, so the
auto-forwarded channel post that roots the thread is its **last** message — a grouped post mirrors its album
beside it, and any id but the last is a comment, which `messages.getReplies` rejects with `MSG_ID_INVALID`.
Replies to comments resolve the same way as in a chat window, except
that the thread root (the target of every top-level comment) is skipped: its quote is never rendered, so it costs no
read. `discussionChatId`/`discussionMessageId` are null while the
thread does not exist yet, and the pre-thread `FLOOD_WAIT` Telegram answers the lookup with is read as "no
thread yet". The window and the group's slash-command menu are read concurrently over the one connection, so
the comments composer can offer the group's commands without a second bridge call; `commands` is empty while
the thread does not exist yet. `sendComment` resolves the discussion itself and sends a top-level comment to the
group with `replyTo` naming that root — both for text and, through `upload.ts`, for a file or an album. It falls
back to mtcute's `commentText`/`commentMedia`/`commentMediaGroup` only for the first comment, when Telegram still
has to create the thread, because those helpers pick the window's first message as the root. A reply resolves the
group itself too, so `replyTo` names a comment in the thread. Reads never require membership in the group;
posting requires it, and Telegram's error surfaces to the SPA verbatim.

Reactions on comments target the group and arrive live, and the SPA merges them into the open screen by
matching the update's chat id and reply header against the thread. Reactions on the pinned post target the
channel post instead; the same fold routes an update by its chat id — the channel's for the post, the
discussion group's for a comment — so both stay live. Reply counts on the post are only as fresh
as the last load plus the caller's own sends: this TL layer has no reply-count update, so a comment from
someone else does not bump the button until the channel thread reloads.

### Albums count once

Telegram counts every album member as a message: an album of ten files arrives as an unread count of ten. The
badge counts the album once, so the engine keeps the album members it has seen and subtracts the surplus — the
unread members of an album beyond the first of that album.

The **album ledger** (`packages/backend-services/src/session/unread-albums.ts`) is that bookkeeping. It lives in the DO's SQLite
(`engine_unread_albums`, one row per unread album member; `engine_unread_state`, the reconciliation marker) because
the engine sleeps between its wakes and the album members outlive the connection that delivered them. It learns
from the update stream, so it costs no Telegram traffic: an incoming album member is recorded, and a read drops
the members its watermark covered. The ledger's surplus is subtracted from the count `getDialogs` serves and from
the `unread` a `read` update carries, so the badge and the chat list agree.

A fresh sign-in starts with an empty ledger while the account may already carry unread albums, so the first
`getDialogs` of each peer folder reconciles: it reads the unread range of every chat with unread messages and records
the album members in it. That happens once per sign-in per folder — the main list and the archive have separate
markers, so reading the list first does not skip the archive — and an in-memory twin of the marker keeps a spent
write budget from turning it into a fan-out on every load. A read that fails only leaves that chat's count at
Telegram's raw one.

The SPA counts the same way: `DialogMessageDto.groupedId` tells it that a new message continues the album the chat
list already counted, and the optimistic read-through subtracts albums rather than messages.

### The archive

Telegram keeps the archived chats in the peer folder with the id `1`; every other chat is in folder `0`. The engine
reads the two apart: `getDialogs` without the `archived` flag is the chat list (`messages.getDialogs` with
`folder_id: 0`), and with it the archive (`folder_id: 1`). They are separate reads on purpose — one limit over both
would cost the chat list the chats the archive holds, and the archive is a screen the reader asks for, not one every
list load pays for.

`setArchived` moves a chat between the two. It resolves the peer server-side and calls `folders.editPeerFolders`,
the API the official clients use for the archive, so the move is the one Telegram's own clients make.

Pinning follows the same split: `setPinned` calls `messages.toggleDialogPin`, so the main list and the archive each
carry their own pinned block. The chat list's context menu offers Pin/Unpin; the move is optimistic (pinning puts the
chat at the top of the pinned block, unpinning at the top of the unpinned one), and a refused call restores the row.
The engine maps `updateDialogPinned` onto a `pinned` event, so another tab follows the state without a reload.

On the SPA side the archive is a screen of its own (`/archived`), reached from the account popup in the sidebar. The
chat list and the archive live in one list (`apps/web/src/useDialogs.ts`), so every lookup of a chat — the router, the
thread, the read receipts, the forward picker — finds it in the same place. The thread's ⋮ menu carries the move
itself: an archive item for a chat in the list, an unarchive item for one in the archive. The item asks first — the
move is confirmed in a modal — and the outcome is announced in a toast. The sidebar keeps the archive in view while one
of its chats is open; bringing that chat back out of the archive hands the sidebar to the chat list, where it now lives.
The archive bar's back leaves the archive for the chat list on the same rule: while a chat is open it only changes the
sidebar, and the open thread stays.

### Starting a new chat

The sidebar's new-message button opens a picker whose read is `searchContacts`. A blank query reads the account's
address book (`contacts.getContacts`, one call, mapped to `ChatDto` and sorted case-insensitively by name); a query
asks Telegram's own `contacts.search` and splits the answer into `people` (users) and `chats` (the public groups and
channels it matched). Deleted accounts, the account's own row and `min` chats are dropped: none of them can be opened
from the picker. It is a read-only method, so it is batchable, and it writes nothing.

Choosing a person opens the thread directly — the search answer already stored the peer in the engine's cache, and a
person is always a member. A group or a channel with a username is resolved the way a Telegram link is, so one the
account has not joined opens as a preview with Join where the composer would be. Nothing durable exists for a chat
outside the list until the first message creates the dialog: that thread is memory-only exactly like a link preview,
which is why the SPA reads the chat list once when a send lands in a chat the list does not carry. A reload in that
narrow window shows the chat unavailable; after the send the list is the truth and the row is there.

### Updates socket protocol

Client → server: `{"type":"hello"}` (attach; engine goes live), `{"type":"ping"}` (25 s keepalive) and
`{"type":"call_signaling","callId":"…","data":"<base64>"}` (a signalling packet on its way to the other peer of a
call).
Server → client: `{"type":"ready"}`, `{"type":"pong"}`, `{"type":"error","message":…,"code":…}` (the sentence is
shown in the app as-is; `code` is the engine's coarse code, present when the failure carried one), and
`{"type":"update","update":{"type":"new_message"|"edit_message"|"deleted"|"chat_deleted"|"message_pinned"|"pinned"|"muted"|"auto_delete"|"left"|"reactions"|"views"|"poll"|"read"|"user_status"|"typing"|"call"|"call_signaling", …}}`.
The `deleted` update carries `{chatId, messageIds}`. A channel's deletion (`updateDeleteChannelMessages`) names its
chat exactly. The account-level `updateDeleteMessages` carries no peer — every private chat and basic group shares
the account's pts — so the engine sends `chatId: null` and the SPA folds it by matching the ids against the open
window; a chat's ids are its own, which makes a match proof. The engine also emits this event after its own
`deleteMessages` RPC, because mtcute swallows the delete's own update.
The `left` update carries `{chatId}` and is the engine's echo of its own `leaveChat` RPC: the row leaves every tab
of the account, and a thread that had the chat open returns to the list. A repeated fold is free because the drop is
keyed by id.
The `chat_deleted` update carries `{chatId}` and is the engine's echo of its own `deleteChat` RPC: the history is gone
with a quiet pts step, so every tab drops the row, retreats an open thread and prunes the chat's cached paints. Blocking
a bot has no echo of its own — the delete already removed the row.
The `edit_message` update carries the full `MessageDto` (`editDate` set), and the engine emits it after its own
`editMessage` RPC for the same reason: the chat list's preview and every other tab follow the edit. Telegram also
sends an edit update when a message's first reaction arrives; that one carries `edit_hide`, so the bridge reports
`editDate: null` for it — a reaction must never look like an edit to the SPA.
The `message_pinned` update carries `{chatId, messageIds, pinned}` and is the message-level pin, distinct from the
chat-list `pinned` event above. A channel or supergroup names its chat exactly (`updatePinnedChannelMessages`); the
account-level `updatePinnedMessages` shares the account's pts, so the engine sends its peer when Telegram provides one
and the SPA otherwise folds by matching the ids. The event names ids only, which is enough: a tab that shows the chat
re-reads the first pinned page for the banner's body. The engine also emits it after its own `setMessagePinned` RPC,
because mtcute can swallow the call's own update.
The `muted` update carries `{chatId, muted}` and is the chat-list notification state, distinct from the message-level
pin above. The engine maps a single peer's `updateNotifySettings` onto it (the account-wide scopes name no chat) and
also emits it after its own `setMuted` RPC, whose answer is a bare boolean.
The `auto_delete` update carries `{chatId, periodSeconds}`: the engine maps `updatePeerHistoryTTL` onto it (an absent
TTL flag reads as `0`, the timer having been cleared) and also emits it after its own `setAutoDelete` RPC, folding
twice by chat id being free.
The `me` update carries `{me}` — the account's fresh profile after an own-profile edit (`updateMyProfile`,
`setMyUsername`, `deleteMyProfilePhoto`, or the photo upload for the account itself). The engine emits it after its
own writes and folds it into the stored `engine_meta` snapshot, so `/user/state` and every tab's account menu agree
without a reload; edits made in Telegram's own clients still arrive by boot read.
The `chat_profile` update carries `{chatId, title?, about?, photo?}` — only the fields the write touched, with
`null` meaning cleared/removed — after `updateChatProfile`, `deleteChatProfilePhoto` or a chat photo upload. The
SPA folds the title and photo token into the dialog row, the open thread's header and the kept profile.
The `reactions` update carries `{chatId, messageId, reactions}` (no full message) whenever anyone reacts.
The `views` update carries `{chatId, messageId, views}` (again no full message), mapped from Telegram's
`updateChannelMessageViews`, so a channel post's counter ticks live for as long as the thread is loaded.
The `poll` update carries `{chatId, messageId, pollId, poll}`: `pollId` is what identifies the poll both for the
short `updateMessagePoll` (no body) and for `updateMessagePollVote`, which names the poll but neither its chat nor
its message. A null `poll` means "recheck this one": the SPA calls `getPollResults` for the loaded message and folds
the answer in, so results stay live without the engine holding per-poll state. `sendVote` answers with the same DTO,
so the caller's own vote renders without waiting for the socket.
The `read` update carries `{chatId, maxId, unread, inbox}`: `inbox` distinguishes the account's own inbox
from the peer reading the account's messages. Only inbox reads move `unread` and `readInboxMaxId`; outbox
reads move `readOutboxMaxId`, which is what turns the account's own double checks on. The `unread` of an inbox
read is the album-aware count — see [Albums count once](#albums-count-once).
The `user_status` update carries `{userId, presence}` and says that a peer came online or went offline.
The `typing` update carries `{chatId, userId, userTitle, action}` (`action` is `typing`, `recording` or `cancel`): the
engine maps Telegram's three composing envelopes (`updateUserTyping`, `updateChatUserTyping`,
`updateChannelUserTyping`) onto it in `session/typing.ts`, resolving the peer's display name from the update's own
peer index — an anonymous group admin, whom Telegram names only by the chat itself, carries `userTitle: null`, as
does a peer the index does not hold. Only the typing and record-audio actions surface; the rest (uploads, locations,
games) map to nothing, forum-topic envelopes are not folded under the plain peer, and the account's own typing is
dropped. The state is valid for six seconds and the peer's client renews it while it lasts, so the SPA holds it in a
memory-only map with that expiry (a cancel, or the peer's own new message, clears it at once) and renders it as an
overlay — the thread header in place of presence, the chat-list row above the draft preview — never on the dialog
DTOs, so nothing ephemeral is persisted into the cached snapshots. Typing is incoming only: no `setTyping` is sent,
because mtcute's auto-renewing helper would spend a DO event every few seconds against the Free plan's budgets.
The `call` update carries `{call: CallDto}` and says that a call was requested, accepted, confirmed or discarded;
the `call_signaling` update carries `{callId, data}` and is an opaque packet on its way from the other peer — see
[Calls](#calls) below.

### Calls

A voice call is three things stacked on top of each other: a **handshake** Telegram's server relays, an
**encrypted signalling channel** between the two peers, and the **media**, which travels directly between them and
never comes near this worker.

**The handshake** is Telegram's own `phone.*` family, and it is the only part that has to interoperate with the
server:

| Step                | Method                | What it carries                                                                       |
| ------------------- | --------------------- | ------------------------------------------------------------------------------------- |
| The caller asks     | `phone.requestCall`   | the caller's commitment: SHA-256 over its Diffie-Hellman value (`g_a_hash`, 32 bytes) |
| The callee answers  | `phone.acceptCall`    | the callee's own public Diffie-Hellman value (`g_b`)                                  |
| The caller confirms | `phone.confirmCall`   | the caller's public value (`g_a`) and the fingerprint of the shared key               |
| The call ends       | `phone.discardCall`   | why it ended and how long it ran                                                      |
| The call is rated   | `phone.setCallRating` | a score from 1 to 5 and a comment                                                     |

`phone.receivedCall` tells the server that somebody is at the phone, so it stops offering the call to the account's
other devices.

The bridge's `call.*` methods are the one documented exception to the rule that the engine resolves peers
server-side: they carry **opaque bytes** — the Diffie-Hellman values and the signalling packets — because those
belong to the two peers and not to the bridge. Everything else still holds: a call is addressed by its **id**, and the
access hash that addresses it never leaves the engine. `CallRegistry` (in the DO's memory) keeps the hash of every
call the engine has seen and hands it back when a method needs it; a call the engine has never seen is a 404.

The bytes travel as base64 and the 64-bit numbers as decimal strings, because JSON cannot hold either.

**The key exchange** happens in the page, not here. `getCallDhConfig` reads `messages.getDhConfig` and hands the
prime and the generator down; the browser does the modexp (which does not fit in the Free plan's CPU budget), keeps
the shared key, and sends only what Telegram's protocol puts on the wire. The worker never sees the key — and it
does not have to, because the signalling packets are already encrypted with it.

**The signalling channel** is the encrypted envelope Telegram documents for calls: a 32-bit counter in front of each
message, and a per-message key schedule derived from the shared key. The channel carries the WebRTC handshake — the
session description and the ICE candidates — which is why the peer connection is authenticated: the description
arrives inside a channel only the two peers can read, so the DTLS fingerprint it carries cannot have been swapped on
the way. The packets ride the **updates socket**, not `POST /user/rpc`: a WebSocket message is not a Worker request,
so a call setup does not spend the Free plan's daily request allowance, and the relay runs outside the Durable
Object's input gate (`waitUntil`) so an ICE-candidate burst does not queue every other bridge call behind it.

**The media** is a WebRTC peer connection between the two browsers. Telegram's server hands out the relays
(`phoneCall.connections`); the page turns the WebRTC ones into ICE servers and the browser does the rest — the audio
is a plain media track, Opus over DTLS-SRTP. **No media ever transits Cloudflare.**

A call also **pins the live session**: the signalling rides the account's connection, so the engine keeps the
connection up while a call is up, even across a dropped browser socket. Without that, the two peers would lose the
signalling in the gap before the browser reconnects.

**What is not here yet.** The signalling payload _inside_ the encrypted envelope is this client's own format (a
version byte and a JSON body — `apps/web/src/calls/signalling.ts`), so a call between two instances of this client
works, but a call between this client and Telegram's native clients does not: those speak tgcalls' own message
format, which is not publicly specified. That, and the exact byte order of the key fingerprint, is
[Milestone 4](#milestone-4--native-interoperability) below.

### Presence

A peer's presence is a person's online state; a bot, a group and a channel never have one. `ChatDto.presence`
is `{status, lastSeenAt}` (`status` is `online`, `offline`, `recently`, `within_week` or `within_month`;
`lastSeenAt` is the exact last-sighting timestamp, which only the `offline` state carries) or `null` when
Telegram said nothing.

Two sources feed it, and the engine uses both (`session/presence.ts`):

- **`contacts.getStatuses`** is authoritative for the account's contacts. `getDialogs` reads it once per call
  and overlays the answer on the chat list, so the presence rides the payload the SPA already fetches. The
  method is unavailable to bot accounts, so an unreadable answer degrades to no presences at all rather than
  to an error — a chat list without dots beats no chat list.
- **The peer object itself** carries the state Telegram attached to the user, which covers people outside the
  contact list.
- **`updateUserStatus`** (mapped to the `user_status` update) reports every change that follows, so a dot
  appears and disappears while the list is open. The engine's wake cycle replays the same updates through
  `getDifference`, so a peer that changed state while no tab was attached is current again on the next load.

Telegram only reveals what a peer shares, so the presence is best-effort: the official clients show the same
incompleteness.

### Stories

`getStories` reads one page of every peer's active stories: `offset` is Telegram's own pagination string and round-trips
verbatim (`nextOffset` is null at the end), and `archived: true` reads the hidden peers' stories instead. The SPA's tray above
the chat list reads the first page from it (the controller's further pages are not wired to a control in v1) and is
memory-only — no IndexedDB kind, like the topic and member lists, so an expired
story or a moved watermark is never served stale from disk. Both story reads are on the batch whitelist. `getPeerStories`
reads one peer, and with `storyId` naming a story the peer's list does not carry — a short, carried story above all — the
engine hydrates it by id through `getStoriesById` and prepends it; a story Telegram still does not know simply stays absent.
That hydration is how a carried-story card in a message body opens the viewer at the right story.

A story's media is addressed like a sticker's: `session/story-media-registry.ts` registers every photo and video the engine
has read and the DTO carries the minted, salted `mediaId`, never a file reference. The bytes stream through
`GET /user/file?storyMediaId=…`, with `thumb=1` for the thumbnail and ranges through the same machinery as message media. The
registry is a bounded in-memory LRU and writes nothing to SQLite, so a tray read costs no row budget; a Durable Object restart
empties it, a stale page's story media answers 404, the viewer shows its unavailable state, and the next read re-registers.

`markStoriesRead` is a write and stays off the batch whitelist, answer-first like the member writes: it resolves the peer
server-side and answers the ids Telegram reports as now read. The viewer flushes it once on close with the furthest active,
non-own story actually reached (a pinned-but-expired story never counts), and the SPA folds the answer into the tray's
watermark so the ring greys without a re-read. There is no echo event in v1 — Telegram's `updateReadStories` is not mapped —
so another tab reconciles on the tray's socket-ready re-read. Posting or editing own stories, reactions and replies, albums,
the archive/pinned view and view-counts (`incrementStoriesViews`), viewers lists, interactive areas and attached music are all
out of scope for v1. `getAllStories` ordering and pagination semantics, short-story hydration via `getStoriesById`, and
pinned/expired handling are unverified against a live account until M1.

### Privacy Settings

A privacy key names one fact other people may or may not learn about the account — who sees the last-seen time, who may call,
who may add the account to a group. The bridge exposes eight (`lastSeen`, `profilePhoto`, `phoneNumber`, `bio`,
`forwardedMessages`, `voiceCalls`, `p2pCalls`, `groupInvites`), each answered as a preset `choice` (`everyone`, `contacts`,
`nobody`, `premium` or `closeFriends`) plus the users excepted from it in either direction (`allowUsers`/`disallowUsers`, as
`ChatDto`s so the SPA can render a row without a second read). `premium` is valid only for `groupInvites` — Telegram offers the
premium-only invite setting for no other key — and the engine refuses it for every other key before Telegram is touched. mtcute
has no high-level privacy read, so `getPrivacy`/`setPrivacy` (`session/privacy.ts`) are raw `account.getPrivacy` /
`account.setPrivacy` calls, like the authorization calls. Exception users are resolved server-side like every peer on the bridge
(no access hash crosses it); the account itself and any non-user are refused a 400 there, the lists are de-duplicated, bounded at
100 and refused on overlap, and a from-message peer is refreshed to a full user before it is sent.

`account.setPrivacy` replaces a key's whole rule list, so the write is a read-modify-write: the engine reads the current list
first and carries its chat-participant (allow/disallow), bot (allow/disallow) and contacts-exclusion (`DisallowContacts`) rules
into the new list verbatim, after the preset and the non-empty exception lists. Those rules are not surfaced in
`PrivacySettingsDto` — only the preset and the user exceptions are — and they ride along untouched instead of being silently
dropped by a preset or exception change. The write is answer-first: it answers the fresh setting mapped from Telegram's returned
rules, with no re-read and no echo event (Telegram sends no privacy update), so another tab picks the change up on its next read
of the key. `getPrivacy` is a plain read that touches no account state, so it is batch-whitelisted and `setPrivacy` is not; the
SPA reads all eight keys in one batch (one Durable Object event, eight concurrent reads) on opening Settings → Privacy
(`/settings/privacy`), with each key's failure isolated to its own row and retry. That state is memory-only — no IndexedDB kind,
for the authorizations reasoning: a stale exception list served from disk would misstate who can reach the account.

Unverified live until M1: the rule-shape assumptions this mapping makes — exactly one recognisable preset rule per list (a list
carrying none falls back to `everyone`), exception users carried in `users[]` beside the ids the rules name (a named user absent
there, or present only as a placeholder, is omitted from the DTO rather than rendered undescribed), and a chat-participant rule's
`chats` ids copied verbatim as Telegram sent them. A list whose only preset-shaped rule is `DisallowContacts` likewise reads as
`everyone` in the DTO, while the rule itself is preserved behind the write.

## Local development

```bash
cp .dev.vars.example .dev.vars        # fill in api_id/api_hash
pnpm exec rexezuge prepare-wrangler
pnpm exec wrangler dev                # worker on :8787
pnpm --filter @pigeongram/web dev   # SPA on :5173, /api and /user proxied
```

Local development does not pass through Cloudflare Access. The example `.dev.vars` sets
`ENVIRONMENT="development"`, `ACCESS_DEV_BYPASS="true"` and `ACCESS_DEV_EMAIL`; the worker skips JWT verification
only outside production and fails closed if the bypass is ever present with `ENVIRONMENT="production"`. Never set
the bypass on a deployment. Because the bypass makes the `/user/state` probe succeed, local development goes straight to the QR login;
the public intro is what an anonymous browser sees when Access is actually in front of `/user*`.

Smoke checks (no Telegram credentials needed for the first two):

```bash
curl -s localhost:8787/api/health                                # public plane
curl -s localhost:8787/user/state                                # → phase "unauthorized" (dev bypass)
```

With credentials in `.dev.vars`, open the SPA and scan the QR code from Telegram
(Settings → Devices → Link Desktop Device).

Both sign-in paths are available in the SPA: the QR code (primary) and, behind "Use A Phone Number Instead",
the phone-number path (`sendCode` → code → optional 2FA). The phone path exists because a login code is valid
for minutes rather than the QR token's ~30 seconds, and because it needs no camera — Telegram delivers the code
to your own app. `phase` reports the path: `qr`/`scanned` for the QR, `code` while a code is awaited
(`codeType` says how it was delivered, `codeInvalid` after a rejected one).

## Milestone 1 — spike acceptance

1. `pnpm exec wrangler deploy --dry-run` is clean (also verifies the wasm import).
2. Deploy (`wrangler deploy` + secrets + the Access vars), then `GET /api/health` without a credential and
   `GET /user/state` through Cloudflare Access. A service token is the clean way to script the user API:
   `curl -H "CF-Access-Client-Id: …" -H "CF-Access-Client-Secret: …" https://<pages-host>/user/state`.
   In a browser, the same round-trip is: intro → **Sign In With Cloudflare Access** → `/user/login` → back to `/`
   (or the `next` path) → QR login.
3. `POST /user/wake` answers with `totalWakes: 1, failedWakes: 0` and the DO returns to sleep; verify with
   `GET /user/stats` that `avgWakeMs` fits the plan's limits and `lastWakeAt` is recent.
4. QR login completes end-to-end: `phase` walks `qr → scanned → (password) → authorized`, and `me` is populated.
5. A message sent to the account from another device appears in the SPA within a wake interval or immediately while
   a tab is open (live mode); sends and reads round-trip, a photo/video upload lands in the thread and as the chat
   preview, and avatars render in the chat list, thread header and sidebar.
6. `wrangler tail` shows no unhandled exceptions during the cycles above.
7. **Stories.** The tray above the chat list loads with rings on the peers that have unread stories. Opening a peer plays
   its stories through; closing marks them read — on a second device (after a reload or a reconnect, since v1 maps no echo
   event) the ring is greyed, and Telegram's own clients agree. A video story plays and seeks. A carried story in a message (a forward or a mention) opens the viewer at
   that story, not at the first.
8. **Story media after a restart.** Restart the Durable Object (a redeploy evicts it) while a tray or viewer still holds
   minted media ids: the media answers 404 and the viewer shows "Story Unavailable". Re-reading the tray or the peer
   re-registers the files and playback recovers.
9. **Media caption edits.** Edit the caption of one of the account's own photo and video messages; clear a caption to
   empty; add one to a captionless photo; edit a scheduled photo's caption from the queue. Each lands on the server
   (the official clients agree, and no media is re-uploaded), a spoiler or self-destructing photo keeps its flags,
   and an album member, a poll and a sticker stay uneditable. This step also settles whether the engine's target
   read sees a queued message at all — the scheduled caption is the proof.

## Milestone 2 — 72 h soak

After the spike passes, leave the deployment at the default 300 s cadence for 72 hours with a tab closed
(so every cycle is a wake):

- Poll `GET /user/stats?days=30` daily (or keep the SPA open and read the soak numbers); watch
  `counters.failedWakes`, `days[].avgMs`, `days[].updates`, and `databaseBytes`.
- In the Cloudflare dashboard, check the worker's CPU-time metrics and the DO's storage/size metrics against the
  Free plan; confirm no wake exceeds the per-invocation CPU budget. Also watch the DO namespace's **rows written**
  against the 100,000/day budget: a cold wake that reads the chat list should move it only by the session's own
  bookkeeping (the update cursor and the next alarm), not by one row per peer.
- The soak's job is to prove the cadence, the storage shape, and the CPU profile — a failed wake must be a
  recorded row (`engine_wakes.ok = 0` with `error`), never a silent stop. The engine re-arms after failures.

## Milestone 3 — call acceptance

The calls need two accounts and two browsers. Everything below is checked with the deployment behind Access, so the
second browser signs in through the same gate (a second device, or a private window with another Access identity).

1. **The caller's side.** Open a one-to-one chat, press the ☎ in the thread header and confirm the request. The
   overlay says "Calling…" and the peer gets an incoming call: the ringtone sounds, the peer's name and picture are
   on screen, and the fingerprint line is empty until the key exchange is over.
2. **The handshake.** The peer's overlay offers Answer and Decline. Answering completes the exchange: both sides
   show the same key fingerprint, and the call goes to "Connecting…" and then to the timer.
3. **The media.** Both sides hear each other. The caller's clock and the peer's clock agree. The mute button stops
   the microphone on that side only, and the timer keeps running.
4. **Ending it.** The hang-up button ends the call on both sides; the overlay says the call ended and then goes
   away. The caller's duration matches the peer's within a second.
5. **Declining.** A declined call shows "the call ended" on the callee's side, and the caller sees the same.
6. **The worker stays out of it.** `wrangler tail` shows the `phone.*` round trips and the signalling relay, and no
   media bytes anywhere. The worker's CPU time does not move during the call: the key exchange happened in the
   browser.
7. **The costs.** `GET /user/stats` shows the extra requests the handshake spent (seven RPC calls and the socket
   frames), and the daily request allowance is nowhere near its limit after a day of calls.
8. **A dropped socket.** Kill the browser's network for a few seconds during a call and restore it: the call
   survives, because a call pins the live session.

## Milestone 4 — native interoperability

Everything above is a call between two instances of this client. Two things are still open before a call reaches
Telegram's own apps, and both need a real account to settle:

1. **The signalling format.** The payload inside the encrypted envelope is this client's own (a version byte and a
   JSON body). Telegram's native clients speak tgcalls' message format, which is not publicly specified, so this
   client cannot produce it yet. The envelope around it — the key schedule, the counter, the replay window — is
   implemented exactly as documented and is the part a native client would interoperate with.
2. **The key fingerprint's byte order.** Telegram's documentation says the fingerprint is "the lower 64 bits of
   SHA1(key)" — the same phrasing MTProto uses for the auth key's identifier, whose bytes are the _first_ eight of
   the digest read little-endian, while the secret-chat page says "the 64 **last** bits". The two readings differ.
   This client uses the auth-key convention; a native client may not. The fingerprint is a sanity check between the
   two peers, so a mismatch shows up as a failed key check rather than as a silent wrong key.

Both are settled by running one browser against Telegram Desktop or a phone, with the fingerprints of both sides
compared. Until then, the honest statement is: **a call works between two instances of this client, and not yet
with Telegram's own clients.**

## Deploy and gate

```bash
pnpm exec rexezuge prepare-wrangler
pnpm exec wrangler deploy
```

Continuous Deployment provisions `TELEGRAM_API_ID` and `TELEGRAM_API_HASH`, using repository secrets when configured
and defaulting to `2496` and `8da85b0d5bfe62527e5b244c209159c3` otherwise. For a manual deployment, set both secrets
with `pnpm exec wrangler secret put` before starting the worker.

The worker verifies Cloudflare Access on `/user/*`, so the deployment also needs both verifier vars — through
`WRANGLER_VARS_PATCH_JSON` in CD or the dashboard:

```json
{ "TEAM_DOMAIN": "https://<team>.cloudflareaccess.com", "POLICY_AUD": "<application-aud-tag>" }
```

Missing or malformed values make `/user/*` answer `503 {"code":"access_config"}`; there is no unauthenticated
fallback. `GET /api/health` is unaffected and remains public. Set them before deploying this change.

Pending owner actions (one-time):

1. `api_id` / `api_hash` from my.telegram.org (the QR login needs them).
2. Attach the production domain to the **Pages** project, issue the certificate, then put a self-hosted Cloudflare
   Access application (with an allow policy for the owner) in front of the public hostname. Do not use an Access
   application targeting the worker: Worker-destination Access rejects WebSocket upgrades. Scope the application path
   to `/user*`, so `/`, the SPA assets, and `GET /api/health` stay reachable without a login while the user API and the
   `/user/login` entry point are gated. Copy its AUD tag and the team domain into the verifier vars above.
3. Optionally create an Access **service token** for scripted checks (`/user/stats` during the soak), and add a
   Service Auth policy to the application.

## Troubleshooting

| Symptom                                                                                | Cause                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/api/health` → login redirect or `401`                                                | The Access application still covers `/api/*` at the edge; scope its path to `/user*` (a host-wide app must keep `/` and `/api/*` public)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `/health` → `404`                                                                      | Expected: the health route moved to `/api/health`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `/api/state` → `404`                                                                   | Expected: account routes moved to `/user/*`; use `/user/state`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `/user/*` → `401 {"Exception":{"Type":"access",…}}`                                    | The request reached the worker without a valid `Cf-Access-Jwt-Assertion`: the hostname is not behind Access, the Access session expired, or a service-binding call skipped it. The SPA falls back to the intro; sign in again through `/user/login`                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `/user/*` → `503 {"Exception":{"Type":"access_config",…}}`                             | `TEAM_DOMAIN`/`POLICY_AUD` are missing or malformed, or `ACCESS_DEV_BYPASS` is set with `ENVIRONMENT="production"`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `/user/*` → `503` "TELEGRAM_API_ID…"                                                   | Secrets are missing on the deployment (the engine reports the configuration error)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `/user/*` → `503` "Session Engine Unreachable"                                         | The `SESSION_ENGINE` binding is missing (e.g. a root `wrangler.jsonc` without the DO)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `phase: "error"` after scanning the QR                                                 | Wrong api_id/api_hash, or the login was cancelled; `POST /user/login/cancel` then retry                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Scanning the QR fails with a generic client-side error                                 | The code was older than its ~30 s life (the SPA hides dying codes and counts down); prefer the phone-number path if the camera lag keeps losing the race                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `phase: "error"` on the phone path                                                     | The number or code was rejected; the phase message names it (`PHONE_NUMBER_INVALID`, `PHONE_CODE_EXPIRED`, `FLOOD_WAIT_…`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Updates never arrive while a tab is open                                               | The socket failed live connect: the app shows the `error` frame's reader-facing `message`, and `wrangler tail` has the raw failure in `live.failed`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `getHistory` answers "chatId must be a marked Telegram peer id"                        | The client sent a raw/unmarked id; channel ids must be `-100…`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| A chat that is valid in the official app answers `PEER_ID_INVALID` / `CHANNEL_INVALID` | A min peer from a group/channel message poisoned mtcute's in-memory cache. `session/peers.ts` heals it in escalating steps and retries the call **once**: re-store the full entity mtcute already holds (`via: "cache"`), otherwise `resolvePeer(id, true)` (`via: "resolve"`), and as a last resort scan the account's dialog list (`client.iterDialogs`, at most 500 chats, `via: "dialogs"`) — the step that recovers a username-less channel, whose zero access hash `channels.getChannels` refuses. The `peer.refreshed` log event names the ids and the step; `via: "none"` means none of them found the peer, i.e. the account really lost the chat, and the call's 404 is the truth |
| A send, reaction or read answers `400`/`403`/`409`/`429` with Telegram's own text      | Telegram refused the call; the engine maps its code to the matching status instead of masking a 500 (see [Bridge API](#bridge-api)). `REACTIONS_TOO_MANY` is a 409 and `FLOOD_WAIT_%d` a 429 whose message names the seconds. The log line is `request.refused` at warn                                                                                                                                                                                                                                                                                                                                                                                                                     |
| An open chat turns into "This Chat Is No Longer Available"                             | The window read answered `404 not_found`: Telegram does not offer the chat to this account any more (deleted, or the account left it). The SPA drops the row from the sidebar and shows the card in place of the thread and composer; the next chat-list read is the truth                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Logs repeat "Not connected to any DC" in a tight loop                                  | The updates loop was started on an unsigned-in or disconnected client; the engine guards against both, so this means a stale build — redeploy and re-login. The app shows the reader-facing sentence its `code` selects (`unavailable` → `Lost the connection to Telegram — retrying…`), not this text: the `error` frame never carries an exception message                                                                                                                                                                                                                                                                                                                                |
| One `[mtcute:updates] … Session is reset` warning per disconnect                       | The update loop's in-flight `getDifference` lands on the teardown every wake performs; expected, and the wake itself still reports `ok`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
