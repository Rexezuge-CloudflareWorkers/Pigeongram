# AGENTS.md

Index for agents and humans working in this repository. Read `README.md` for the product overview and commands; this
file records the architecture, the load-bearing invariants, and the house conventions.

## Overview

**Pigeongram** (repository `Telegram-Web-Client`; internal identifiers keep `telegram-web-client`) is an always-online
Telegram web client on Cloudflare. The worker (`apps/api/`) is the backend —
a Hono API and a Durable Object (`SessionEngine`) that owns one Telegram account's MTProto session: a 5-minute alarm
wakes it to connect, replay `getDifference`, persist to DO SQLite and disconnect (the always-reachable baseline), and
while a browser socket is attached it holds the session live and pushes updates. The Pages app (`apps/web/`) is the Vite +
React front end (public intro, QR login, chat list, threads, scheduled messages), and the Pages Functions (`functions/`) proxy `/api/*` (public health)
and `/user/*` (Access-gated user API) to the worker over a service binding so the worker never faces the internet.
One account, single user, Free-tier-first: the 10 ms CPU per invocation and the 100,000 rows written/day limits are the
constraints the session engine is measured against. `docs/SESSION_ENGINE.md` is the engine's runbook. Deployment
configuration and first-deploy steps live in `docs/DEPLOYMENT.md`.

## Commands

House toolchain: Node 24 and pnpm 11.2.2 are Volta-managed (`~/.customrc` is sourced by the login shell; `volta run`
honours the `packageManager` pin). Every command below also works as `volta run pnpm …`.

| Command                           | What it does                                                                                                              |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `pnpm install`                    | Installs the workspace and runs `postinstall` → `pnpm run typegen`                                                        |
| `pnpm run typegen`                | Regenerates `worker-configuration.d.ts` from `apps/api/wrangler.template.jsonc`                                           |
| `pnpm run typecheck`              | `pnpm -r typecheck` (all workspace packages + test) + `typecheck:scripts` + `typecheck:functions` + `typecheck:web-build` |
| `pnpm run lint`                   | `eslint --fix --quiet .` under `--max-old-space-size=6144`                                                                |
| `pnpm run format:check`           | `prettier --check .` (read-only; the CI formatting gate)                                                                  |
| `pnpm run check:god-files`        | `rexezuge god-files`: 300-line warn / 400-line hard gate, tests and `scripts/` exempt, the allowlist ratcheted            |
| `pnpm run check:dead-code`        | `knip`: unused files, dependencies and exports (`knip.json` records the entries and the copied-script exemption)          |
| `pnpm run validate:locales`       | bundle parity, placeholders, and two-way code↔catalogue key coverage (`rexezuge locales validate`)                        |
| `pnpm run test` / `test:coverage` | Vitest, both projects (worker under `node`, SPA under jsdom)                                                              |
| `pnpm run checks:fast`            | typecheck + lint + format:check + god-files + dead-code + locales                                                         |
| `pnpm run checks`                 | `checks:fast` + `test:coverage`                                                                                           |

## Local development

Node 24 and pnpm 11 are required. Install dependencies and create the gitignored local variables file:

```bash
pnpm install
cp .dev.vars.example .dev.vars
```

Add `TELEGRAM_API_ID` and `TELEGRAM_API_HASH` to `.dev.vars`, then start the worker and SPA in separate terminals:

```bash
pnpm exec rexezuge prepare-wrangler
pnpm exec wrangler dev
pnpm --filter @pigeongram/web dev
```

The worker runs on port 8787 and the SPA on port 5173. The SPA proxies `/api` and `/user` to the local worker.
Local development uses the example's `ACCESS_DEV_BYPASS` value with `ACCESS_DEV_EMAIL` as the identity it
authenticates as; the bypass is honored only while `ENVIRONMENT` is `development`, `dev`, `local` or `test` (the example
sets `development`) and must never be configured on a deployment.
`PAGES_ORIGIN` (`http://localhost:5173`) is what lets the Vite-proxied SPA pass the worker's origin check, because
the forwarded request's own URL origin is the worker's port, not the browser's.

## Architecture & invariants

### Layout

- `apps/api/` — the API worker. `src/index.ts` is the entry; `src/workers/ApiWorker.ts` builds the kit's `createApiApp` (see
  _SDK conventions_), `src/endpoints/` holds the contract registrations (`contractRoutes.ts`), the raw routes (the Access
  redirect, the uploads, the engine forwarder) and the forwarder itself, and `src/app/` the Access auth, the rate-limit
  rules and the socket origin hook. `packages/contracts/` is `@pigeongram/contracts`, shared with the SPA. `apps/api/wrangler.template.jsonc` declares the DO
  binding (`SESSION_ENGINE`), the `v1` SQLite migration, `workers_dev: false` and `WAKE_INTERVAL_SECONDS`; the
  deployment-specific `TEAM_DOMAIN`/`POLICY_AUD` come from `WRANGLER_VARS_PATCH_JSON` and are declared in
  `packages/backend-runtime/src/env.d.ts`. The worker re-exports `SessionEngine` so wrangler discovers the class.
- `packages/` — `backend-services/src/session/` holds the engine (`engine.ts`) and its bridge modules (`routes.ts` is the
  verb/path table as data, then `rpc*`, `dto*`, `params`, `updates`, `media*`, `comments`, `stats`, `login-*`, `driver*`,
  `http`, `config`, `log`, `socket-hub`, `unread-albums`, `peers`, `archive`, `pin`, `call-*`); `provider-clients/src/mtproto/` holds the mtcute integration
  (`client`, `crypto`, `transport`, `sqlite`, `platform`); `backend-runtime/src/` is the platform seam (`base`, `config`,
  `di`, `constants`, `env.d.ts`); `shared/src/` is the single-sourced bridge contract (DTOs, RPC shapes, error codes,
  search, chat links, stickers and calls) plus the byte/text codec and the LRU both ends share, re-exported by thin
  barrels in the apps. The engine's constructor is the
  DI composition root (`session/container.ts`): collaborators are bound once by branded token and resolved through the
  container, with `EngineDeps` overriding the test seams below.
- `apps/web/` — the SPA. `wrangler.template.jsonc` has the `pages_build_output_dir` and the `API_WORKER` service binding
  (consumed by `functions/`); `src/` is the React app (`api.ts` is the bridge client, whose domain calls live in `api/`
  and are re-exported from the barrel, `state/dialogs.ts` the chat-list folds behind the `state/index.ts` barrel (with the pure reaction and poll folds in
  `state/reactions.ts` and `state/polls.ts`), `useDialogs.ts` the chat-list controller — the main list and the archive in one list, the live updates
  and the archive move — `useNewChat.ts` the new-message picker's contacts and Telegram-wide search,
  `i18n.ts` the i18next instance and one catalogue per shipped language in `locales/*/translation.json` (all twelve
  tags `@rexezuge/shared` supports; `useLanguage.ts` persists the choice, `format.ts` formats dates and numbers in
  that language, and `docs/I18N.md` holds the rules — English visible copy is Title Case, accessible-only copy lives
  under `a11y.*`, plural groups use i18next `_one`/`_few`/`_many`/`_other` suffixes with a base alias for the validator,
  and `validate:locales` is the gate),
  `useThread.ts`/`useComments.ts` the thread controllers — open, scroll-driven read receipts,
  send/attach/react and forward with a writable-destination picker; the comments controller's write half is
  `useCommentsSend.ts` and its live fold `useCommentsUpdates.ts` — `outbox.ts`/`useOutbox.ts` the optimistic send
  layer, `useScheduledMessages.ts`/`scheduled-state.ts` the scheduled queue beside the thread (an on-demand read, not
  an optimistic row), with `components/ScheduleSendDialog.tsx` and `components/ScheduledMessagesDialog.tsx` as its
  overlays — the first reached from the send button's long-press/right-click menu in `components/SendButton.tsx` —
  `thread-window.ts` the opening-window read (the newest messages, a window around a linked post, or the unread
  watermark with its read context) and the forward-paging rule, `thread-cache.ts` the memory LRU for reopens,
  `cache/` the IndexedDB projections (`db.ts`, `policy.ts`, `preferences.ts`, `settings.ts`, `store.ts`, `content.ts`,
  `media.ts`, `hooks.ts`, `sw-bridge.ts`, `index.ts`) painted before a bridge read,
  `thread-state.ts` the loaded-range cursors and the
  live/sent/edit folds, `useThreadPaging.ts` the older/newer reads, `thread-paging.ts` the scroll-driven paging at
  either edge and the prepend anchor, `reading.ts` the unread-position logic they share, `components/` the
  screens). The calls live in `src/calls/` (`dh.ts` the
  browser-side Diffie-Hellman, `crypto.ts` the packet envelope, `exchange.ts` the key establishment, `peer.ts` the
  WebRTC peer and the signalling channel, `controller.ts` the call state machine, `session.ts` its reducer,
  `host.tsx` the hook that joins the calls to the updates socket, `signalling.ts` the payload format, `webrtc.ts` the
  peer connection, `ringtone.ts` the synthesised ringtone), with the overlay in `components/CallOverlay.tsx`. The home
  page has four states: `LandingPage.tsx` is
  the public intro, `OfflineScreen.tsx` the no-network screen, `LoginScreen.tsx` the Telegram QR login, and
  `LaunchScreen.tsx` the Access probe's first paint — a text-free launch splash drawn from the favicon's paper-plane
  mark, carrying a failed probe's message and retry on the same screen — `components/HomeScreen.tsx` picks among them
  from `useLoginFlow`'s `access: 'checking' | 'anonymous' | 'authenticated' | 'offline'`. `App.tsx` is only that picker
  (the login flow, `usePwa` and the height cap); the signed-in plane is `components/SignedInShell.tsx`, whose routing —
  the route, the archive screen, the viewer layer, links and read receipts — is `useSignedInNavigation.ts`.
  **UI chrome uses one icon set**: `apps/web/src/components/Icon.tsx` is the only place an interface
  icon is drawn — a filled 24-unit Material set, `currentColor`, `data-icon` for tests, decorative unless given a
  `label`. A new affordance adds an `IconName`, never another inline `<svg>`, a font glyph or an emoji; emoji are content
  (Telegram reactions and message text), not chrome. A successful
  `/user/state` probe means Access is through, and `state.authorized` then picks QR vs chat list. The intro's sign-in
  link is `/user/login`; the worker redirects it back into the SPA, carrying a validated same-origin `next` so a
  bookmarked chat link survives the Access round-trip. Navigation is pathname-based: `routes.ts` is the pure
  route grammar (`/`, `/archived`, `/settings`, `/settings/<section>`, `/chat/:id`, `/chat/:id/post/:id`,
  `/chat/:id/post/:id/comments`), `useRouter.ts`
  owns `location`/`history`/`popstate`, `useChatNavigation.ts` applies routes to the thread and comments controllers,
  and `useMediaViewer.ts` makes the media viewer a history layer on the same URL. `links.ts` is the Telegram link grammar
  (t.me URLs and `tg://` deep links normalized to one target) plus the native-app handoff, `telegram-links.tsx` the
  context that routes link clicks from message bodies (`components/MessageText.tsx`) — known chats open in the thread,
  a public chat the list does not carry is resolved through `resolveChat` and opens as a **transient preview**, and
  everything else Telegram goes to the installed app — and `richtext.tsx` the formatting/entity renderer. While an
  async resolution (an unlisted chat, an invite, a sticker install) is in flight its href stays in the router's
  pending set, which the same context carries to `MessageText`, so the clicked link itself renders pending (a held
  accent pill, pulsing after a 200ms delay) instead of reading as a dead click; the press pill on `:active` is the
  instant half of the same feedback, and both collapse to a static pill under reduced motion. A preview is
  a chat the account has not joined: `useSignedInNavigation.ts` keeps it memory-only beside the search transients,
  `ThreadView` puts Join where the composer would be, the write affordances (reply, reactions, votes, callback
  buttons, comments) are withheld, and its scroll position never sends a read receipt. `joinChat` folds the joined
  chat into the open thread and reads the list again; `request_sent` and `webview` leave the preview in place and
  report the outcome (a guard bot's web view is handed to the installed app). A private invite link (`t.me/+hash`,
  `t.me/joinchat/hash`, `tg://join?invite=`) is resolved by the engine (`resolveInvite`): when the account is already in
  the chat it opens like a resolved link, otherwise `InviteDialog` shows what Telegram knows — title, kind, member count,
  approval — and `joinInvite` makes the join the reader asked for. Telegram names no peer for the unjoined case, so the
  card is a modal beside the thread rather than a route. A dead link is reported (`invite_expired`/`invite_invalid`),
  not handed off; only private `t.me/c` ids the engine does not already know still go straight to the app. Styling is
  Tailwind v4 through `@tailwindcss/vite`: `src/styles/tailwind.css` imports full Tailwind (preflight included) and
  layers the existing stylesheets under `components`, so legacy rules sit above preflight but below utilities. New UI
  should use utilities; extend a legacy sheet only for a genuinely shared rule. The installable app sits beside it:
  `sw/` is the service worker (its own tsconfig, the WebWorker lib), `build/pwa/` is the build-time half (the icons,
  the manifest and the local Vite plugins that write them), `src/pwa/` is the runtime half (the registration and the
  install prompt), and `public/_headers` carries the cache headers Pages serves with the static assets.
- `android/` — `template/`, the deployment-agnostic native WebView shell (Java, Gradle and resources with placeholders).
  The generated Gradle project is produced under `android/build/` in CI and is never committed.
- `functions/` — Pages Functions, always at the **repo root** (not under `apps/web/`), because the config wrangler reads
  for them is the materialized root `wrangler.jsonc`. `api/[[path]].ts` and `user/[[path]].ts` are pass-throughs to
  `env.API_WORKER`; they must not import workspace packages (Pages bundles them separately).
- `docs/` — `SESSION_ENGINE.md`: engine architecture, bridge API table, local dev, M1 spike + M2 soak runbooks,
  troubleshooting. `PWA.md`: the service worker's rules, the install build, the offline state, and how to verify it.
  `ANDROID.md`: the per-deployment WebView shell build, signing, Play notes and trust model. `DEPLOYMENT.md`: deployment config,
  secrets/variables and required checks. `TELEGRAM_WIDGETS.md`: why a widget
  post arrives with no content, what the placeholder card is, and the layer-236 upgrade path. `I18N.md`: the copy
  catalogue, the Title Case / `a11y.*` split, how to add a language, and the validator. `CACHE.md`: the IndexedDB
  projections, their preferences and the purge rules.
- `test/` — a **workspace package**, deliberately: an unhooked out-of-workspace `test/` cannot resolve workspace
  dependencies under pnpm's strict layout. If a bare import fails, add the dependency to `test/package.json` — never loosen
  the workspace.
- `scripts/` — this repository's own entrypoints: `generate-vapid-keys.ts`, `god-files.allowlist.json` (the kit's
  `rexezuge god-files` reads it), and `lib/entrypoint.ts`, which only the Android scripts use. The wrangler materializer,
  the god-file check and the locale validator are the `rexezuge` CLI now (`prepare-wrangler`, `god-files`,
  `locales validate`); the old vendored copies are gone.
- `scripts/android/` — this repository's own, **not** a kit copy: one entrypoint per Android Build workflow step, with
  each step's rules exported for `test/android/`. Leave this directory out of the tooling re-sync; `docs/ANDROID.md`
  names the entrypoints.

### Load-bearing details

- **Visible copy is Title Case; accessible-only copy stays sentence case.** Every word of authored, user-visible
  text is capitalised — buttons, menu items, headings, prose, placeholders, statuses, empty states and toasts
  (`Load Older Messages`, `Sign In With Cloudflare Access`, `No Chats Yet.`, `Search Messages`). Articles,
  prepositions and conjunctions are capitalised too, and single words stay as they are. Dynamic interpolations keep
  their own casing (`Forwarded To ${chat.title}`, dates, units such as `5m`/`30s`, server text and user content).
  Non-visible accessible copy — `aria-label`, `title`, `alt` and `sr-only` — keeps sentence case. Keep the
  accessible name in step with the visible label when both exist. **The copy lives in
  `apps/web/src/locales/en/translation.json`, and the namespace is the boundary the guard reads**:
  `test/web/copy-style.test.ts` holds every key outside `a11y.*` to Title Case and exempts `a11y.*`, which is where
  accessible-only strings go. A new visible string is a catalogue key with the English default passed as `t()`'s
  second argument — never a literal in TSX — because `validate:locales` checks both directions of that link, and
  `test/web/hardcoded-copy.test.ts` walks the AST for a literal that never reached `t()` (the one thing the locale
  validator cannot see). Units are copy too: sizes and compact counters render through `format.ts`'s catalogue-backed
  `format.bytes.*`/`format.compact*` keys. A call's thrown diagnostic stays English in the crypto module and is
  translated at the overlay boundary in `apps/web/src/calls/failure-copy.ts`; the same test fails on an unmapped
  `throw new Error('…')` there. The single documented exception is the service worker's two generic push strings.
- **The product was renamed to Pigeongram; `telegram-web-client` is the internal name.** Telegram's Terms of Service
  forbid a third-party product from using “Telegram” in its name, so every user-visible brand surface — the document
  title, the PWA `name`/`short_name`, the intro and offline eyebrow, and the Android app/launcher defaults — reads
  `Pigeongram`. Descriptive references to the service (“Sign In To Telegram”, “Open In Telegram”) stay. The repository,
  the `@pigeongram/*` packages, the worker and Pages project names,
  `history.state.app === 'telegram-web-client'`, the `/api/health` `service` value and `TELEGRAM_API_*` are identifiers,
  not branding; renaming one is a migration. The Pages build resolves `VITE_APP_NAME`/`VITE_APP_SHORT_NAME` in
  `apps/web/branding.ts` (default Pigeongram) and applies them through `apps/web/src/app-name.ts`, `createManifest` and
  `pwaBrandingPlugin`; CD passes the repository variables of the same names, and the Android workflow uses its own
  `ANDROID_APP_NAME`/`ANDROID_LAUNCHER_NAME` first, then those variables, then Pigeongram.
- **`wrangler.jsonc` is materialized at the repo root, never committed.** Both templates and every path inside them are
  root-relative for that reason; the Pages Functions in repo-root `functions/` are discovered because the config wrangler
  reads for them sits at the root.
- **`worker-configuration.d.ts` is generated and gitignored.** `postinstall` writes it, so a fresh clone always has the
  `CloudflareEnv` interface and the Workers globals before `tsc` runs. Never commit it.
- **DO migrations are one-way doors.** The `v1` tag with `new_sqlite_classes: ["SessionEngine"]` must be present on the
  first deploy; renaming the class or the binding later requires a new migration tag. Only change them deliberately.
- **The DO stub is a plain class**, not `extends DurableObject` — that import cannot resolve under Vitest's runtime
  without `@cloudflare/vitest-pool-workers`, and a DO class does not need to extend it. Keep it that way until real DO
  tests exist.
- **A media type newer than our MTProto layer arrives as `messageMediaUnsupported`, with its caption blanked.** Telegram
  replaces the payload and the text for a media type the advertised layer cannot read, so mtcute reports no media and no
  text; the message would reach the SPA with nothing to render. The engine names it `MessageMediaDto.kind: 'unsupported'`
  and never `null`, the SPA renders `MessageUnsupported` (a labelled card with an _Open In Telegram_ link built from
  `messageWebLink`), and a message with no media, text, poll or preview gets the same card. Widgets (introduced at layer 233) are a media
  kind of their own now: the engine carries the zlib payload as base64 and the server's flags in `MessageMediaDto.widget`,
  and the SPA inflates it and renders it read-only in the official `@telegram/widget-sandbox` (strict policy, no
  `onRequest`, no state or storage callbacks). Never render bot-supplied widget HTML in a hand-rolled iframe: the
  sandbox's validator, quotas and lifecycle are the security boundary. Its SharedArrayBuffer bridge needs the three
  cross-origin isolation headers in `apps/web/public/_headers` and the local bundling plugin in development; without
  them the bubble falls back to the labelled card. The sandbox is a pinned Git dependency whose bundles are prebuilt by
  `apps/web/build/widget-sandbox-bundles.ts` and served by `widget-sandbox-plugin.ts`; `docs/TELEGRAM_WIDGETS.md` holds
  the runbook and the interactive follow-up.
- **Rich posts are typed blocks end to end, at the pinned mtcute layer (0.32.9 / layer 236).** `dto-rich.ts` maps every
  `pageBlock*` the layer names — headings, paragraph variants, preformatted, divider, details, quotes (both forms),
  lists, tables, photo/video/audio/document, collage, slideshow, embed, embed-post, button row, math, author-date,
  channel, related articles, map — and a constructor newer than the layer stays an `unsupported` block carrying its TL
  name for the labelled card. Inline rich text is flattened by the engine's own walker (mtcute's drops inline images and
  flattens subscript/superscript/marked/diff spans): an `image` entity sits over one placeholder character and resolves
  through `/user/file?documentId=…`, exactly as rich photos resolve through `photoId` and rich documents through
  `documentId`, always server-side from the rich message's own lists. Embed HTML still never crosses the bridge (link +
  poster only). Previews flatten blocks on every surface — chat list (`richPreviewText`), reply quotes (engine-filled and
  loaded-original alike) and push snippets — with image placeholders stripped; `MessageDto.text` stays empty for rich
  posts so the bubble never double-renders, and rich posts are not editable (`canEdit` excludes them).
- **Non-file media rides payload DTOs and renders read-only.** Geo points, live locations, venues, contacts, dice,
  games, invoices, to-do lists, paid media and carried stories are data, not files: `session/dto-media.ts` maps
  mtcute's parsed media onto the payload shapes in `nonfile-media-types.ts` (money and prices as decimal strings,
  story peers resolved server-side, a live location's expiry counted from the message date), and the SPA renders
  `NonFileMedia` cards — coordinates with an external map link, a contact's name and number, the dice emoji and
  value, a to-do list with completed items struck through, and labelled invoice/paid/game/story cards with an
  _Open In Telegram_ link. Nothing is sent, paid for, played or completed in this client, and `/user/file` does not
  serve these kinds (`isDownloadable` admits only the file kinds). Media mtcute parses into neither list (a giveaway
  post, a video stream) keeps the labelled unsupported card.
- **Stories have a tray and a viewer, but no posting and no persistence.** `getStories` (batch-whitelisted) reads a page of
  every peer's active stories into a tray above the chat list, `getPeerStories` reads one peer's, and `StoriesViewer` is a self-contained
  overlay — like the profile popup and the call overlay, not a `history.state` layer, so Back leaves the thread. A carried-story
  card opens the viewer hydrated by id (`getPeerStories` with `storyId`, falling back to `getStoriesById`). Story media crosses
  as registry-minted salted ids (`session/story-media-registry.ts`: memory-only, bounded, zero SQLite writes — the Free-tier
  invariant), never a file reference, and streams via `/user/file?storyMediaId=…` with `thumb=1` and ranges through the existing
  media machinery; a DO restart 404s until the story is re-read and re-registered. `markStoriesRead` is answer-first, flushed
  once on viewer close with the furthest active non-own story reached; v1 maps no echo event (`updateReadStories` unmapped — the
  tray re-reads on socket-ready resync and folds its own answer). SPA story state is memory-only, no IndexedDB kind (the
  topics/members precedent). Out of scope for v1: posting or editing own stories, reactions and replies, albums, the
  archive/pinned view and view-counts (`incrementStoriesViews`), viewers lists, interactive areas and attached music.
  Unverified live until M1: `getAllStories` ordering and pagination semantics, short-story hydration via `getStoriesById`, and
  pinned/expired handling.
- **An HTTP(S) link that leaves the Telegram hosts asks first.** `isExternalWebLink` (`links.ts`) names exactly those
  links; the shell's one `useExternalLinkPrompt` state holds the pending URL and `ExternalLinkDialog` (a modal beside
  the thread, not a history layer) shows it in full before anything opens — from message text, previews, URL and
  web-view buttons, rich blocks, the non-file map links, widget `openLink` actions and bot callback answers alike.
  Telegram hosts, `tg://` handoffs, `mailto:`/`tel:` and same-origin file links are exempt, and modified clicks prompt
  too. The device-local switch (Settings → Data Saver, on by default, in `link-preferences.tsx`) turns the prompt off
  globally; off, every surface keeps its previous direct-open behavior.
- **Bridge failures carry a stable code, and the engine logs one JSON line per event.** `EngineError` derives a coarse
  `code` from its status (`validation`, `not_found`, `conflict`, `access`, `rate_limited`, `upstream`, `unavailable`,
  `internal`) and a call site may name a more specific one; `errorResponse` sends the canonical
  `{Exception: {Type, Message}}` envelope still additively, `EngineConfigError` is `config`, and an exhausted write budget
  keeps `storage_write_quota`. The SPA reads the envelope's `Type`. `session/log.ts`
  writes `{level, event, …fields}` through the matching console method, so Workers Logs and tests query fields instead of
  prose; `session/config.ts` reads `WAKE_INTERVAL_SECONDS`, `UPLOAD_MAX_BYTES` and the media window once per engine (and
  once per upload pre-flight at the edge). Do not parse an env bound inside a request handler again.
- **Telegram's refusals are mapped, never masked as 500s.** `session/rpc-errors.ts`'s `rpcErrorToEngineError` turns a
  peer Telegram no longer offers and a message that left the chat into `404 not_found`, a forbidden write into
  `403 access`, `REACTIONS_TOO_MANY`/`MESSAGE_NOT_MODIFIED` into `409 conflict`, and `FLOOD_WAIT_%d` into
  `429 rate_limited`; any other refusal is a `400 validation` carrying Telegram's own code text. The same mapping runs at
  the HTTP boundary (`session/http.ts`, which logs `request.refused` at warn) and per failed call inside a `batch`
  (`RpcBatchOutcome.code`, which `batchResult` turns back into the status). A new Telegram code that should mean
  "gone"/"forbidden"/"conflict" belongs in that map, not in a caller's string comparison.
- **A chat the account no longer has is a state of the SPA, not a retry.** A `404 not_found` on a thread open sets the
  controller's `unavailable` flag: `ThreadUnavailable` replaces the message list and the composer, and
  `SignedInShell` drops the chat from the merged list (`useDialogs.drop`). Retrying cannot bring the chat back; the next
  chat-list read is the truth, so a row dropped wrongly (a transient failure that mapped to 404) returns on its own.
- **The worker is API-only.** No `assets`, no `spa-shell` embedding, no open-next workarounds, and no D1 — the session
  engine's storage is the Durable Object's SQLite. The UI lives on Pages.
- **The SPA relies on the Pages default fallback for pathname routes.** There is deliberately no top-level `404.html`:
  Cloudflare Pages then serves `index.html` for `/chat/...` on refresh and direct links, and Vite's dev server does the
  same. Do not add a `404.html` or a catch-all that would turn a deep-linked thread into a 404. A first visit seeds the
  list (and, for comments, the matching chat) behind the URL entry so browser back stays in the app; every entry carries
  `{ app: 'telegram-web-client', depth, layer?: 'viewer' }` in `history.state`, and the viewer is a same-URL layer so back
  closes it before leaving the thread.
- **The browser cache is a paint, never an answer.** `apps/web/src/cache/` persists dialogs, thread windows, older
  pages, comments, pinned and scheduled windows, profiles, the sticker library and full packs, contacts and media bytes
  in IndexedDB so a reload paints the sidebar and a reopen paints a chat before the bridge reads. The engine remains the
  truth: boot revalidates, `cachedOpen()` refuses an unread or gapped window, and every write is best-effort. The router
  boots as soon as the screen is decidable rather than after the boot read: a cached sidebar is paintable a round trip
  early, and `navigateTo` is a no-op until `boot()` seeds the stack, so a row click would otherwise do nothing until the
  read landed. **Paints merge, fresh reads replace their range**: `mergeMessages` folds live messages, but a fresh bridge
  read runs through `replaceRange`, so a cached message the server no longer holds is dropped instead of re-rendered
  forever (`state/dialogs.ts`). Hydration waits for Access and for the cached `me.id` to match, and a store another
  account wrote is purged at boot by `claimCacheOwner` before anything paints from it (the dialog snapshot checks its
  owner, but threads, profiles and contacts are keyed by chat alone). There is no offline read mode, and logout
  purges the cache without touching the engine's push subscriptions. Settings → Storage (`/settings/storage`) holds a
  size cap, a freshness window, a messages-per-chat limit, one switch per cached kind and usage stats; the per-kind
  switches are advanced configuration behind an “Advanced Cache Settings” disclosure that starts collapsed and resets
  on every visit. All of them are device preferences in `localStorage` and none reach the engine. `docs/CACHE.md` is
  the runbook.
- **The service worker never caches the account API — with one narrow exception.** The worker is registered at the root
  (`/sw.js`, scope `/`), so it sees every request the page makes. `/user/*` carries the account's data and the Cloudflare
  Access session, and a cached account response would put one account's chats where the next reader could reach them.
  The one exception is the GETs to `/user/file`, `/user/avatar` and `/user/sticker`: the worker stores those bytes in
  the same IndexedDB under the reader's cap, freshness window and Access identity, and serves ranges from the stored
  Blob. A cache miss is **not** filled before answering: the worker returns the engine's own ranged response at once and
  fills in the background, once per key, only for a file within `min(MAX_FILL_BYTES, the cap)`, so a large video streams
  instead of being pulled whole. Downloads, uploads, `/user/login`, `/user/state`, `/user/rpc`, `/user/updates`, the push
  routes and `/api/*` stay network-only. The rule lives in `apps/web/sw/routes.ts` as a pure function and is asserted by
  `test/pwa/routes.test.ts`; the media handler is `apps/web/sw/media.ts`, and `test/pwa/sw-media.test.ts` pins its miss
  path while `test/pwa/media.test.ts` pins its range responses. The navigation case matters most: `/user/login` is where
  Access runs its login flow, so a navigation to it must reach the edge — answering it with the precached shell would
  swallow the redirect and the sign-in would never happen. Every other navigation falls back to the precached
  `index.html`, which is the document Pages serves for a pathname route anyway. Route order is load-bearing: the
  `NavigationRoute` is registered before the `PrecacheRoute` (Workbox matches in registration order), or the precache
  route's directory-index handling claims `/` itself and answers navigations from the previous build. The precache is
  also validated by destination (`isUsablePrecacheResponse` in `apps/web/sw/routes.ts`, guard plugin in
  `apps/web/sw/sw.ts`): install and fallback fetches bypass the HTTP cache with `cache: 'reload'`, a response is stored
  only when its content type matches its URL, and a mismatched stored response is treated as a miss — a hashed asset
  that misses on Pages is answered with the SPA fallback `index.html` at 200 (under `/assets/*`, with a year of
  `immutable` caching), and serving that body as a module script is the blank-page failure this prevents. Activation
  purges any invalid entries and claims uncontrolled clients; `src/pwa/register.ts` runs `registration.update()` (an
  HTTP-cache-bypassing check) on load and on becoming visible and reloads a once-controlled page once on
  `controllerchange`.
- **Push fills the gap when no tab or shell is attached.** Browser Web Push and Android native FCM are optional and per
  deployment. Web Push keeps the VAPID private key in a worker secret (`VAPID_PRIVATE_KEY`) and its public point in the
  build-time `VITE_VAPID_PUBLIC_KEY`; changing either invalidates every browser subscription. Native FCM needs the three
  worker secrets `FCM_CLIENT_EMAIL`/`FCM_PRIVATE_KEY`/`FCM_PROJECT_ID` and, at APK build time, the four optional
  `ANDROID_FIREBASE_*` variables (rendered as resources; no `google-services.json`). The Settings toggle subscribes
  through the Access-gated `POST /user/push/subscribe`, and the engine keeps one row per device in
  `engine_push_subscriptions` (`session/push-subscriptions.ts`, bounded at 12 across both transports, cleared on logout).
  Native rows use the same DTO with an `fcm:<token>` endpoint and the app's P-256 public point plus a 16-byte HKDF salt;
  `session/push-fcm.ts` sends a service-account OAuth-authenticated, data-only high-priority FCM v1 message whose payload
  is app-key encrypted (ephemeral P-256 ECDH + HKDF-SHA256 + AES-256-GCM), and the APK's
  `PigeongramMessagingService` decrypts it with its own stored private key. `SessionEngine.handleEvent` offers new
  messages to `session/push-notifier.ts` **only while not live** — a wake's `getDifference` is precisely when a
  notification is useful — and the notifier deduplicates, coalesces and flushes through `lifecycle.background`, so
  signing and delivery never hold the input gate and a delivery never writes a row. Browser payloads are
  RFC 8291-encrypted with WebCrypto and the VAPID JWT is ES256; `apps/web/sw/push.ts` only reads the browser-decrypted
  JSON and opens `/chat/:id` on a click. The SW's notification copy is Title Case too, asserted by
  `test/pwa/push.test.ts`; `docs/PWA.md`, `docs/ANDROID.md` and `docs/SESSION_ENGINE.md` hold the runbooks.
- **The worker does not call `skipWaiting`.** A new build's worker waits until the last client of the old one is gone,
  so the update lands on the next fresh load. Skipping the wait would purge the old hashed assets while an open tab
  still runs the old JavaScript. Activation claims uncontrolled clients (a first install takes control at once) and
  the page's guarded `controllerchange` reload covers a live page taken over by an update.
- **The worker is not registered in development.** `import.meta.env.PROD` gates the registration and
  `devOptions.enabled` is off: a worker in the dev server would serve a stale shell over Vite's own modules and break
  hot reloading. The dev server still serves the manifest and the icons, so the document's manifest link is not a 404.
- **Offline is a state of its own, not a sign-out.** The Access probe and a dead network both fail as a `TypeError`
  from `fetch`, so the probe asks the public `/api/health` endpoint which of the two it is: it answers when the network
  is up (the reader is outside the front door) and fails when it is not (the app shows `OfflineScreen` and waits for the
  browser's `online` event).
- **The Android wrapper is a per-deployment WebView shell, not a browser shortcut.** A TWA would hand navigation to the
  device's browser and fall back to the default browser when verification fails or Chrome is absent; the shell instead
  hosts the deployed origin in its own `WebView`, so the PWA opens in-app whatever the default browser is. It adds App
  Links (Pages emits `/.well-known/assetlinks.json` from the Android package id and certificate variables), a narrow
  origin-targeted `WebMessagePort` channel (`ShellBridge.java` / `apps/web/src/native-shell.ts`) for theme, visibility,
  push enrollment, call state/end and share, native share (outbound `/user/file` downloads through a validated
  `FileProvider`; inbound text lands in a chat draft), native FCM notifications (`PigeongramMessagingService`), and an
  ongoing foreground call notification (`CallForegroundService`). There is still no `addJavascriptInterface` object and
  no privileged local API: the worker remains the only API surface, and each frame over the channel is validated JSON
  from the deployed origin. `android/template/` is the only committed Android config;
  `.github/workflows/android-build.yml` renders it into `android/build/`, builds with Gradle, and uploads APK/AAB
  artifacts. It is dispatch-only and never publishes an upstream-signed release: each deployment uses its own origin,
  package id and keystore, and must not install another deployment's build. The workflow checks the live origin,
  manifest and App Links statement before building, so Pages has to be deployed first.
  The back gesture is delegated to the page: the shell targets SDK 36, where Android 16 no longer calls `onBackPressed`,
  so `MainActivity` registers an `OnBackInvokedCallback` (with `onBackPressed` kept for API 24–32) and asks
  `window.__pigeongramBack`, which the signed-in navigation installs from `apps/web/src/native-back.ts`. That function
  first dispatches a cancelable Escape keydown (so an open dialog, menu, picker or profile popup can close itself), then
  runs the in-app back button — the media viewer's history layer, a chat/comments/archive step — and answers "nothing to
  go back to" only on the chat list, where the shell exits. When it is absent (the login screen, or a web build older
  than the seam) the shell falls back to `copyBackForwardList()` and `history.back()`, never `canGoBack()`/`goBack()`,
  which go stale for the entries `useRouter` seeds with back-to-back `replaceState`/`pushState`. The page exposes a
  boolean and no native capability through this hook.
  JavaScript is deliberately enabled: the deployed origin is a React SPA and a WebView with JS disabled would be blank.
  CodeQL's `java/android/websettings-javascript-enabled` alert is suppressed at the call with that justification; the
  shell exposes no `addJavascriptInterface` bridge, refuses cleartext, file and `content://` access, and keeps the account
  API behind Access, which is what makes the exception safe. Main-frame navigations are scoped to the hosting host and
  any `*.cloudflareaccess.com` host, plus — transiently, from `/user/login` until the round trip lands back on the
  hosting host — the Access identity provider's hosts, so the login completes in this WebView with its cookies; every
  other http(s) link (same-tab, `target="_blank"` or `window.open()`, the latter routed through `onCreateWindow`'s
  throwaway child window) opens in a Chrome Custom Tab over the app (AndroidX Browser), and a server redirect that
  bypasses `shouldOverrideUrlLoading` is caught in `onPageStarted` and handed out the same way. Subframe loads are not
  scoped. Picture-in-picture is out of scope; a hidden native shell closes its updates socket unless a call is active.
- **The signed-in shell fits above the keyboard and the browser chrome.** `.app` is `height: 100dvh` capped by
  `--app-height` through a **`max-height`**. `dvh` is the dynamic viewport: it follows Chrome Android's auto-hiding URL
  bar, which the layout viewport (`100%`) deliberately does not (it stays at the URL-bar-shown height), and under
  `interactive-widget=resizes-content` the keyboard shrinks it too. `useAppHeight` writes the smaller of
  `document.documentElement.clientHeight` and `window.visualViewport.height` into the cap for the case `dvh` misses — an
  overlaid keyboard (iOS Safari) does not shrink it. Taking the minimum keeps the composer above a keyboard that one
  viewport lags in reporting, and the cap can only shorten the shell: folding the two back into one `height` lets the
  cap sit a fraction of a pixel above the viewport (the hook floors rather than rounds, but `clientHeight` is itself
  rounded), and Chrome draws a scrollbar for that much overflow. The hook observes the root (`ResizeObserver`) and both
  the visual viewport's `resize` and `scroll` events, and `settleToBottom` re-pins both scroll views on the resulting
  host resize. Don't go back to `height: 100%` (the URL bar is then missed), and don't drop the cap either.
- **Sends are optimistic, but the thread and the dialogs stay server truth.** `apps/web/src/outbox.ts` (the entry shape and
  the chat-list overlay) and `apps/web/src/useOutbox.ts` (the bridge round trip) keep pending sends in their own layer: a
  `PendingMessage` renders beside the loaded messages (`components/PendingMessageRow.tsx`) and is folded over the
  dialogs for the sidebar preview only. Never inject a synthetic message into `ChatThread.messages` or
  `DialogDto.lastMessage`: message ids, read watermarks, unread counts and reply lookups are read from the server, and a
  pending row with a negative id would poison all of them. Dropping the entry is the whole rollback. Text sends are
  chained per chat so rapid messages keep their order, uploads run independently so a large file never delays the next
  text, and a failed send stays as a "Not sent" bubble with Retry/Discard. A retry reuses the entry's `randomId`, so
  Telegram drops the duplicate if the first attempt actually landed — the engine validates that id like any other
  parameter (`packages/backend-services/src/session/params.ts`, and `packages/backend-services/src/session/upload-spec.ts` for the upload query). An album
  (`POST /user/upload-group`) has no client-chosen id: Telegram picks the group's, so a retried album is a new album.
- **A scheduled message is server truth too, held in its own queue.** `getScheduledMessages` reads Telegram's queued
  messages on demand (the header menu opens the list); they never enter `ChatThread.messages` or
  `DialogDto.lastMessage`, because a message with a future date is not in the history yet and would poison ids,
  watermarks and reply lookups. `scheduleDate` is unix milliseconds UTC, bounded at the engine to a 30-second minimum
  lead and a one-year horizon; mtcute calls it `schedule` on a send and `scheduleDate` on an edit, and the engine owns
  that translation. `sendMessage`/`editMessage` mark an accepted write `scheduled` so the engine echoes
  `scheduled_new`/`scheduled_edit` instead of the ordinary thread events, and raw Telegram updates map to the same
  variants on other sessions. `sendScheduled` echoes `scheduled_deleted` with the live copies, which the SPA folds
  into the thread; a plain delete has only ids. There is no pending row for scheduling — the engine's echo is the
  acknowledgement, and a refusal is a toast. A scheduled edit keeps the message's original send time.
- **A delete is for everyone, and the chat list is repaired from the thread's own fold.** `deleteMessages` always
  passes `revoke: true`: Telegram's "delete for me" is session-scoped, so the message would reappear on the next read.
  The SPA deletes optimistically (`apps/web/src/useMessageDelete.ts`: the rows go before the answer, a refusal puts
  them back and toasts), and the engine echoes a `deleted` update after the call because mtcute swallows the delete's
  own update as a quiet pts step — a second tab would otherwise keep the message. The account-level
  `updateDeleteMessages` carries no peer, so that event's `chatId` is null and the SPA folds it by matching the loaded
  ids; a channel's (`updateDeleteChannelMessages`) is exact. The chat list's preview and badge are repaired from the
  open thread's fold, which alone can say what left the window and what remains: ids alone cannot tell whether a
  chat's last message or an unread one was among them. The engine prunes deleted ids from the album ledger, since a
  deleted unread album member is never read. `ChatDto.canDeleteMessages` gates deleting someone else's message
  (creator, or an admin with `delete_messages`; a basic group's admin always); the account's own messages are always
  deletable and the SPA decides that itself.
- **The worker is not publicly routable.** `workers_dev: false` and no route: the only caller is the Pages Functions
  (`API_WORKER` service binding). The API surface is split by prefix: `/api/*` is public and carries only
  `GET /api/health`; everything account-scoped lives under `/user/*`, where every request verifies the Cloudflare
  Access assertion (`Cf-Access-Jwt-Assertion`) in `apps/api/src/app/access.ts`, via the kit's
  `accessAuth` — RS256 signature against `${TEAM_DOMAIN}/cdn-cgi/access/certs`, issuer, `POLICY_AUD`, and
  expiry — before forwarding to the DO. The Access
  application's policy is the allowlist; the worker deliberately does not check the email. `/api/health` is public and
  carries no account data. When `TEAM_DOMAIN`/`POLICY_AUD` are absent or malformed, `/user/*` answers
  `503 {"code":"access_config"}` — never an unauthenticated fallback. At the edge, the Access application must be
  **path-scoped to `/user*`**: `/`, the SPA assets, and `/api/health` stay public, while the account API and the
  `/user/login` entry point are gated. A host-wide application with only `/api/*` bypassed would also gate the public
  intro. `GET /user/login` redirects to a validated same-origin `next` path (default `/`), so Access's return trip
  lands back in the SPA instead of on the engine. The Access app must be a **self-hosted** app on the Pages hostname,
  not a Worker-destination app: the latter
  rejects WebSocket upgrades. `ACCESS_DEV_BYPASS` skips verification only while `ENVIRONMENT` is one of `development`, `dev`, `local`, `test` (an
  allow-list; any other value, or none, answers `503 access_config`) and belongs in `.dev.vars` only; `ACCESS_DEV_EMAIL` is the identity it authenticates as, so a bypass with no address
  fails closed rather than opening the account plane. Do not add an `/api/*` catch-all that forwards to the DO: the public plane must never
  reach the account API.
- **Storage is mtcute's storage over the DO's SQLite, but only mtcute's session state is durable.** `packages/provider-clients/src/mtproto/sqlite.ts`
  adapts `ctx.storage.sql` to `ISqliteDatabase` (`transactionSync` backs mtcute's `driver.save()`); `key_value` (the
  update cursor, DC options and salts) and `auth_keys` stay in SQLite, while the peer and reference-message caches are
  memory-only. Engine-owned tables are prefixed `engine_`. There is no history backfill — session, update state and small
  caches only; history and media are fetched live through the bridge. The engine's own tables are `engine_wakes` (the
  wake log), `engine_meta` (the signed-in user's DTO), `engine_avatars` (the profile-photo bytes, keyed by the version
  token the engine resolved), `engine_unread_albums` (the unread album members per chat) and `engine_unread_state` (the
  album ledger's reconciliation marker).
- **The Free plan's write budget is 100,000 rows/day, account-wide, and it is a first-class constraint.** The reset is
  00:00 UTC; `setAlarm()` is one row written, deletes count, and an indexed row costs one write per index. mtcute
  refills its peer cache on **every** response (`peers.updatePeersFrom`), so persisting peers would rewrite every peer
  on each read — the reason `createTelegramStorage` backs `peers`/`refMessages` with mtcute's memory repositories and
  keeps only `kv`/`authKeys` durable. `SessionLifecycle.arm` reads `getAlarm()` and skips a redundant `setAlarm`;
  `ensureArmed` on every request repairs a cadence a rejected write left behind; and the wake log, avatar cache and
  album ledger writes are best-effort, so reads and the update stream keep working when the quota is exhausted. Never
  add a write to a read path, and never "clean up" tables while the budget is spent — deleting rows is itself a write.
- **An album counts as one unread message.** Telegram counts every album member as a message, so an album of ten files
  arrives as an unread count of ten. The badge counts the album once, and the **album ledger**
  (`packages/backend-services/src/session/unread-albums.ts`) is what makes the two agree: it records the album members the update stream
  delivered, drops the ones a read covered, and the surplus (the members beyond the first of their album) is
  subtracted from the count `getDialogs` serves and from the `unread` a `read` update carries. The ledger lives in the
  DO's SQLite because the engine sleeps between its wakes, and it learns from the update stream, so it costs no
  Telegram traffic. A fresh sign-in starts with an empty ledger, so the first `getDialogs` of each peer folder reconciles
  it: it reads the unread range of every chat with unread messages, once per sign-in **per folder** (the main list and the
  archive have separate markers, so the archive is not skipped), and an in-memory twin of the marker keeps a spent write
  budget from turning "once" into "every list load". On the SPA side, `DialogMessageDto.groupedId`
  says that a new message continues the album the chat list already counted, and the optimistic read-through
  subtracts albums rather than messages (`apps/web/src/groups.ts`).
- **One request is one Durable Object event, and the DO hands out one event at a time.** Two bridge calls therefore cost
  two round trips in sequence, whatever the browser does — and each one costs a Telegram round trip on the far side.
  Inside one event mtcute's transport multiplexes, so the lever is **fewer events and more concurrency inside each
  event**. `POST /user/rpc`'s `batch` method is that mechanism: it runs several **read-only** methods in one request,
  concurrently, over the one connection. The whitelist is deliberate — a batch runs its calls concurrently, so a write
  would have no defined completion order, and `readHistory` is excluded because it moves the account's read watermark.
  Per-call failures are reported per call, so one broken read never takes the reads beside it down. When a screen needs
  several reads, read them together in one batch (`apps/web/src/api.ts`: `fetchBootstrap`, `fetchChatScreen`) rather than
  chaining requests — a chained pair is exactly the waterfall the batch exists to remove.
- **The archive is a peer folder, and a read of its own.** Telegram keeps the archived chats in the peer folder with
  the id `1`; every other chat is in folder `0`. `getDialogs` reads the chat list without the `archived` flag
  (`folder_id: 0`) and the archive with it (`folder_id: 1`), and `setArchived` moves a chat between the two through
  `folders.editPeerFolders` — the API the official clients use for the archive. The two reads stay apart on purpose: one
  limit over both would cost the chat list the chats the archive holds, and the archive is a screen the reader asks
  for, not one every list load pays for. On the SPA side the archive is a screen of its own (`/archived`, reached from
  the account popup), and the chat list and the archive live in **one** list (`apps/web/src/useDialogs.ts`), so every
  lookup of a chat — the router, the thread, the read receipts, the forward picker — finds it in the same place. A chat
  opened from the archive keeps the archive list in the sidebar; bringing the open chat back out of the archive hands
  the sidebar back to the chat list, where the chat now lives. The archive bar's back leaves that list for the chat
  list too: while one of its chats is open it changes only the sidebar, so the open thread stays.
- **Pinning is per folder, optimistic, and repaired by the update stream.** `setPinned` calls
  `messages.toggleDialogPin` with the requested flag, so the main list and the archive keep independent pinned blocks.
  The chat list's context menu offers Pin/Unpin: pinning moves the row to the top of the pinned block and unpinning
  drops it at the top of the unpinned one, with the same rollback on a refused call as `setArchived`. The engine maps
  `updateDialogPinned` onto a `pinned` event and the SPA folds it into whichever list already holds the chat; the pin
  marker in the row stays a render of `DialogDto.pinned`, never a local-only flag.
- **Muting can be timed, is optimistic, and silences push.** `setMuted` calls `account.updateNotifySettings` with the
  requested `muteUntil` (unix seconds: a future time mutes until then, absent is the far-future sentinel the official
  clients send for "forever", `0` unmutes), validated at the bridge to a future time at most up to the sentinel. The
  picker (both menus, one shell dialog) offers only the presets: 1 Hour, 8 Hours, 2 Days, 1 Week and Forever; unmuting
  writes at once with no picker. On the bridge a permanent mute's expiry is `null` everywhere — `DialogDto.muteUntil`
  carries the timed one (optional, for cached paints from before it existed), as do the result and the `muted` event.
  Both menus offer it (the chat-list context menu and the thread header's ⋮, withheld for a transient preview with no
  dialog), optimistic with the pin's rollback (a retimed mute rolls back to the previous expiry). The engine maps a
  single peer's `updateNotifySettings` onto a `muted` event and echoes it after its own write (the call answers a bare
  boolean); the SPA folds it in place — a mute never moves the row, it only greys the unread badge. The driver remembers
  the muted chats with their expiries in memory (seeded from every dialog read, direct or batched; folded from every
  `muted` event; cleared on logout) and the push notifier offers those chats nothing while the mute is live: a timed
  mute lapses on its own clock, with no update from Telegram when it passes. Memory-only, so a first wake after a restart
  and before any list read can still notify a muted chat once, and the next read self-heals it.
- **Marking unread is a mark beside the count, never a read in reverse.** `setUnreadMarked` resolves the peer server-side
  and calls `messages.markDialogUnread` with the requested `marked` flag (absent on Telegram's side clears it) — a write,
  off the batch whitelist, validated at the bridge. The mark rides `DialogDto.unreadMarked` (optional, for cached paints
  from before it existed) beside the genuine count: the album ledger never sees it, and the SPA badges a marked read chat
  as one unread message with a bold title. Both menus offer it (the chat-list context menu, where it takes the Mark As Read
  slot for a read chat and a marked chat's Mark As Read clears the mark rather than reading, and the thread header's ⋮,
  where marking leaves the thread so no scroll-driven read receipt undoes it), optimistic with the pin's rollback. The
  engine maps `updateDialogUnreadMark` onto an `unread_marked` event (a monoforum-topic mark is dropped) and echoes it
  after its own write; the SPA folds it in place and clears the mark on every read fold and incoming message.
- **Auto-delete is a per-chat history TTL, preset-only in the picker.** `setAutoDelete` resolves the peer server-side
  and calls `messages.setHistoryTTL` with the requested `periodSeconds` (`0` clears) — a write, off the batch whitelist,
  validated at the bridge to a safe integer of at most one year. The picker (thread header ⋮ and the profile popup's
  row, one dialog) offers only the official presets: Off, 1 Day, 1 Week, 1 Month (31 days) and 1 Year; a current period
  set elsewhere outside them keeps its own row in the picker. `ChatDto.canSetAutoDelete` gates it — either party of a
  private chat (never Saved Messages), or a group/channel creator or `change_info` administrator, conservatively false
  for a non-member or `min` peer — and the shell additionally requires the chat in the loaded list, like the mute. The
  period rides `DialogDto.autoDeletePeriodSeconds` (from the dialog read) and `ProfileDto.autoDeletePeriodSeconds` (from
  the full peer), `null` wherever the read carried none; the write is optimistic with the mute's rollback. The engine
  maps `updatePeerHistoryTTL` onto an `auto_delete` event (absent flag = cleared = `0`) and echoes it after its own
  write; the change also lands in the thread as the `ttl_changed` service message, which already renders. The
  account-wide default (`messages.setDefaultHistoryTTL`) is not exposed.
- **Drafts live on Telegram, restored into both composers.** `saveDraft` (text + reply target; empty deletes) is the
  composer's debounced typing save (800 ms, flushed on unmount — the per-chat composer remount that used to discard
  the text now restores it), and the engine echoes a `draft` event after its own write like the mute echo. The dialog
  read carries each listed chat's draft on `DialogDto.draft` (accent preview in the row, replacing the last message);
  `getDrafts` (batch-whitelisted, boot read) covers the peers no dialog names. A comment's draft peer is the linked
  discussion group with the reply target as the root (top-level) or the comment replied to; before the thread exists
  the half-typed comment is held locally by `(channel, post)` and flushed once `getComments` resolves the group (a
  reload loses that hold). Restoring a reply target needs the loaded window to hold the message; until it does the
  text alone restores. Sync pauses while an edit owns the box, so cancelling an edit never deletes the prior draft.
- **Typing is incoming-only, and lives outside the dialog DTOs.** The engine maps `updateUserTyping`,
  `updateChatUserTyping` and `updateChannelUserTyping` onto one `typing` event (`session/typing.ts`): the peer's
  display name is resolved engine-side from the update's peer index (an anonymous group admin, whom Telegram names
  only by the chat itself, stays unnamed), only the typing and record-audio actions surface (uploads and the rest map
  to nothing), forum-topic envelopes are not folded under the plain peer, and the account's own typing is dropped.
  The SPA holds the state in a memory-only map (`state/typing.ts`, `useTypingIndicators.ts`) with Telegram's
  six-second validity as its expiry — a renewal re-enters the fold, a cancel or the peer's own new message clears it,
  and one timer prunes what lapses. It deliberately never rides `DialogDto` (typing exists only as a live update, so
  it must not enter the persisted chat-list snapshots): the thread header shows it in place of presence and the chat
  list as a preview above the draft, both as overlays that hand their surface back on expiry. Outgoing typing is not
  sent: mtcute's auto-renewing `setTyping` would spend a DO event every few seconds against the Free plan's budgets,
  and its cost can only be measured after M1.
- **Profile editing is two surfaces over one photo route.** Settings → Account (`/settings/account`) edits the
  account's own name and bio (`updateMyProfile`), username (`setMyUsername`, its own call because a taken handle must
  not fail a landed name change) and photo; the profile popup's Edit Profile row edits a group or channel's title,
  description, username and photo (`updateChatProfile`, and `setChatUsername` on its own call for the same reason,
  gated by `ChatDto.canEditProfile` — the auto-delete matrix:
  creator/basic-group admin/`change_info` admin, conservatively false for a non-member or `min` peer and always false
  for a person). Both photos ride `POST /user/profile-photo` (raw body, shared parser, 20 MiB ceiling enforced at the
  edge and in the engine, self decided from `users.getUsers` never the caller's claim), and every write answers the
  fresh profile state and echoes a `me` or `chat_profile` event — the engine also folds `me` into `engine_meta`, the
  only meta writes besides login, so the `getMe` read path stays write-free. `MeDto` deliberately does not carry the
  bio: the account form seeds it from `getProfile(self)` on opening, and a failed seed disables the field rather than
  risking clearing an unread bio. The username field is gated by `ChatDto.canEditUsername` — the same matrix narrowed
  to channel-type chats, because a basic group has no public link and a monoforum is not a chat of its own — and
  hidden where it cannot apply. Video profile photos and a cropper are not exposed.
- **Blocking is a standalone write, confirmed, and remembered in memory.** `setBlocked` resolves the peer server-side
  and calls `contacts.block`/`contacts.unblock` with the requested flag — a write, off the batch whitelist — where the
  older `blockUser` stays the delete flow's echo-less follow-up. Blocking asks in a `ConfirmDialog` and the write is
  optimistic with the mute's rollback; unblocking writes at once. Both menus and the profile popup offer it, gated by
  `ChatDto.canBlock` (a person or bot, never the account itself, never a `min` peer; the engine also refuses the self
  peer and any non-user) plus the shell's in-list rule. A basic user object carries no blocked flag — it lives on the
  full user (`ProfileDto.blocked`, and `full.isBlocked` in the engine) — so the dialog read learns the state from one
  `contacts.getBlocked` per session, run beside the list read inside `getDialogs`, and the driver's in-memory tracker
  (the muted set's sibling half, seeded once, folded from each `blocked` echo and profile read, cleared on logout)
  overlays it onto `ChatDto.blocked`; a failed seed read leaves the tracker unseeded and retries on the next list read.
  Telegram sends no blocked update, so the engine echoes a `blocked` event after its own write like the mute echo; the
  tracker also keeps a blocked chat's messages out of browser push. A blocked open chat replaces the composer with a
  notice and an Unblock action.
- **Members are a directory read, and managing them is answer-first.** `getChatMembers` (batch-whitelisted) pages
  Telegram's participant list — member as `ChatDto` plus role, rank, join date and rights — clamped to Telegram's
  200-per-call cap, memory-only in the SPA (no IndexedDB kind: a stale roster is worse than the round trip) behind
  the profile popup's Members row, an overlay like the popup itself. The four writes (`setChatMemberRole`,
  `setChatMemberRestricted`, `setChatMemberBanned`, `kickChatMember`) resolve the chat server-side and refuse a
  403 before Telegram unless `ChatDto.canManageMembers` holds (creator, `banUsers`/`addAdmins` administrator, basic
  group's administrator; never a `min` peer or non-member), answer with the member read back, and echo a
  `chat_member` event the open list refolds by re-reading its first page — the raw `updateChannelParticipant` maps
  onto the same event, a `left`/absent participant reading as `member: null`, while basic groups'
  `updateChatParticipants` is not folded live. Rights ride the bridge in the client's own words
  (`ChatAdminRightsDto`, and `ChatMemberPermissionsDto` which the engine inverts onto Telegram's banned-rights
  spelling, fanning coarse permissions over the per-subtype flags). The SPA writes are never optimistic (a refused
  promotion must not repaint as done, the leave rule), and an administrator target gets no actions unless the
  account is the creator.
- **Invite links are the account's own, and managing them is answer-first.** `getChatInviteLinks` (batch-whitelisted)
  reads the links Telegram holds for the account — primary first, revoked ones excluded — behind the profile popup's
  Invite Link row, an overlay like the Members dialog and memory-only (no IndexedDB kind: a revoked link served
  from disk would still look joinable). `createChatInviteLink`, `editChatInviteLink`, `revokeChatInviteLink` and
  `regenerateChatInviteLink` resolve the chat server-side and refuse a 403 before Telegram unless
  `ChatDto.canManageInviteLinks` holds (creator, `inviteUsers` administrator, basic group's administrator; never a
  person, `min` peer, monoforum or non-member). Telegram scopes a links list to one administrator, so this surface
  manages the account's own links only; another administrator's link arrives censored (`link` ending `...`,
  `isMine: false`), is offered no copy, edit or revoke, and the writes refuse a censored address at the bridge.
  Revoking the primary mints a replacement (`primaryReplaced`); the primary cannot be edited and the bridge refuses
  it. Create and edit are raw TL calls carrying the link's admin-only name (`ChatInviteLinkDto.name`, trimmed to 32
  characters) mtcute's wrappers omit, and a cleared edit field sends Telegram's zero (expiry/cap 0, empty title) —
  unverified live until M1. `getChatJoinRequests` (batch-whitelisted) reads who waits on an approval-gated link and
  `answerChatJoinRequest` approves or declines each requester; the pending count rides `ChatInviteLinkDto`. No
  write echoes an update — Telegram sends none for invite links or user join-request answers — so the dialog
  re-reads on open and after its writes; paid links stay out of scope.
- **Active sessions are the account's own logged-in devices, and managing them is answer-first.** `getAuthorizations`
  (batch-whitelisted, `session/authorizations.ts`) reads every session Telegram holds for the account behind Settings →
  Active Sessions (`/settings/sessions`); `terminateAuthorization` and `resetOtherAuthorizations` are writes and stay off
  the batch whitelist. A session's hash crosses the bridge as a decimal string — a 64-bit `long` never survives a JS
  number (`AuthorizationDto.hash`) — and is the only name a terminate accepts. Terminating the **current** session is
  refused engine-side (403) before Telegram is touched, and the SPA never offers it on the current row;
  `auth.resetAuthorizations` keeps the current session by TL definition. The writes are never optimistic (the
  member-writes rule: a refused termination must not repaint as done) and echo nothing — Telegram sends no authorization
  update — so the section re-reads the list after its own write. The SPA surface is memory-only (`useAuthorizations`, no
  IndexedDB kind: a stale session list served from disk would misstate where the account is signed in). Telegram Web
  authorizations (`account.getWebAuthorizations`), an authorization TTL and 2FA password management stay out of scope.
- **Privacy settings are the account's own reachability, and managing them is answer-first.** `getPrivacy`
  (batch-whitelisted, `session/privacy.ts`) reads one key's preset and exception users behind Settings → Privacy
  (`/settings/privacy`); `setPrivacy` is a write and stays off the batch whitelist. The eight keys (`lastSeen`,
  `profilePhoto`, `phoneNumber`, `bio`, `forwardedMessages`, `voiceCalls`, `p2pCalls`, `groupInvites`) each carry a preset
  (`everyone`, `contacts`, `nobody`, `premium`, `closeFriends`) plus Always/Never Allow exception users resolved
  server-side — the account itself and any non-user are refused a 400 before Telegram, the lists are de-duplicated, bounded
  at 100 and refused on overlap — and `premium` is refused engine-side for every key but `groupInvites`. The write is a
  read-modify-write: `account.setPrivacy` replaces the whole rule list, so the engine re-reads the current list and carries
  its chat-participant, bot and `DisallowContacts` rules into the new list verbatim; those rules are not surfaced in
  `PrivacySettingsDto` and ride along untouched. The write answers the fresh setting from Telegram's returned rules (no
  re-read, never optimistic — the dialog holds its draft until the answer folds over the row) and echoes nothing: Telegram
  sends no privacy update, so another tab reconciles on its next read. The SPA surface is memory-only (`usePrivacySettings.ts`,
  `PrivacySection`/`PrivacyKeyDialog`, no IndexedDB kind: a stale exception list served from disk would misstate who can reach
  the account, the authorizations reasoning), reading all eight keys in one batch with per-key failure isolation and retry.
- **Forum topics are a contract, an engine read, and a writable SPA surface.** `ChatDto.isForum`
  (optional, so a cached paint reads false) names a full forum supergroup, and `MessageDto.topicId` /
  `DialogMessageDto.topicId` (optional likewise; null outside a forum, `1` for General, else the topic's opening
  id) are computed engine-side in `session/dto-topic.ts` from the raw reply header — `replyToTopId` first, then a
  `forumTopic` header's reply target, then `1`, with a `topic_created` message as its own topic — never mtcute's
  `replyToMessage.threadId` getter, which invents topics from discussion tops and reply targets. `getTopics`
  (batch-whitelisted, `session/rpc-topics.ts`) pages a forum's topics through mtcute's `getForumTopics`: a resolved
  non-forum chat is a 404 before Telegram, a `min` peer or unresolved chat proceeds, a topic whose top message the
  response lacks lists with `lastMessage: null`, and the pagination triple stays in Telegram's unix seconds while
  `TopicDto.date` is milliseconds. `getHistory`'s `topicId` reads one topic through a thread-filtered
  `searchMessages` (the only high-level read with a thread filter), dropping `offsetDate`; Telegram accepting the
  empty-query search with `topMsgId` and `addOffset` inside a topic are both unverified live until a forum account
  settles them. The SPA surface: the chat route carries `topicId` (`/chat/:id/topic/:topicId[/post/:postId]`, dropped
  on comments), a forum chat route without a topic shows `TopicsView` in the thread pane instead of a thread
  (`useTopics`, memory-only — no IndexedDB kind, like the member list), and a topic route opens the
  topic-filtered thread whose title and `topicReadInboxMaxId` the list row handed over (a deep link names only the
  id, so the dialog's chat-level watermark stands in there). Thread windows are keyed `${chatId}:${topicId ?? 0}`
  in the memory cache and IndexedDB alike (`chatThreadKey`), with a plain read falling back to the legacy
  `String(chatId)` key; live folds match on `(message.topicId ?? null) === (thread.topicId ?? null)`. A plain post
  route into a forum replaces itself with the topic route once the read names a topic above General. Sending
  into a topic passes mtcute's `threadId` **only above General** (`1` passes neither it nor a synthetic reply;
  a real reply inside a named topic passes both, so the wire carries `replyToMsgId` + `topMsgId`): the engine
  validates `topicId` once in `params.ts` (`optionalTopicId`/`topicThreadFragment`) over `sendMessage`,
  `sendPoll`, `sendSticker` and both upload routes (the shared `upload-spec` parser carries the optional
  `topicId` query parameter, pre-flighted at the edge like every other upload field); on a `commentTo`
  (discussion group) branch the topic is omitted — the discussion group wins. Forwards take a `toTopicId`
  destination (mtcute's `toThreadId` only above General), and the picker enters a topics stage for forum
  destinations. A topic-scoped `readHistory` requires `maxId` (the engine 400s the mark-everything form
  from a topic view; per-topic scoping server-side is unverified live, since mtcute's `readHistory` takes no
  topic). Drafts are addressed per topic (`DraftDto.topicId`, from the raw reply header's `topMsgId`): above
  General a save carries `{replyToMsgId: reply ?? topicId, topMsgId: topicId}` — deletes included — while
  General and plain chats keep the plain call byte-for-byte, and the SPA sends `topicId` only above General,
  restoring a draft only into its own topic (a plain/General thread takes the peer and General drafts alike).
  Typing rides the same composite key (`${chatId}:${topicId ?? 0}` in the SPA map): `updateChannelUserTyping`'s
  `topMsgId` now surfaces as `topicId` (a private envelope's stays dropped — bot private forums are out of
  scope), the thread header matches the open topic exactly and the chat-list preview any topic. Outbox entries
  are keyed by chat-and-topic (chains and thread scope alike), and a pending send addressed to any topic —
  General included — never folds into the dialog preview, which stays the last received message; it shows only
  in its own topic's thread. Managing topics is seven writes (`createTopic`, `editTopic`, `setTopicClosed`,
  `setTopicPinned`, `reorderPinnedTopics`, `deleteTopicHistory`, `setGeneralTopicHidden` in
  `session/rpc-topic-writes.ts`, all off the batch whitelist), gated by `ChatDto.canManageTopics` — the creator or a
  `manageTopics` administrator of a full (non-`min`) forum supergroup — which the engine re-checks on the resolved
  chat before Telegram is touched (an unresolved chat is a 404, a chat that may not be managed a 403, the member
  writes' shape). They are answer-first in the SPA (`TopicActionsDialog` behind `TopicsView`'s header and row
  affordances, shown only under that gate): no write echoes, Telegram's `topic_created`/`topic_edited` service
  messages carry the change, the shell folds them into a topic revision the open pane refetches on, and a write's
  own answer refetches the list the same way (the dialog, passed the list's row by id, stays open on the refreshed
  topic for rename/close/pin/move and closes for create/delete). Titles are trimmed to 1..128 characters at the
  bridge, the icon colour is one of the six RGB palette values mtcute names `ForumTopic.COLOR_*` and is set only at creation (mtcute's edit takes a
  custom-emoji icon, never a colour, and Telegram fixes the colour at creation), and a reorder de-duplicates to at
  most 100 ids. Closing the General topic is not special-cased engine-side; the SPA hides that affordance.
  `TopicDto.isGeneralHidden` carries the General row's raw `hidden` flag for the footer's Hide/Show toggle.
  In-chat search and the pinned read take the same `topicId` above General (thread-filtered, so a topic search,
  banner and list show only its own pins), while the scheduled queue stays a chat-level surface with no topic
  filter. Turning the whole forum on or off (`toggleForum`, owner-only) and custom-emoji topic icons stay out of
  scope.
- **Creating a poll is answer-first, and the attach button grew a menu.** `sendPoll` (a write, off the batch whitelist)
  sends mtcute's poll/quiz media: question and answers validated in `session/poll-params.ts` (2–10 trimmed, unrepeated
  answers; a quiz names one `correctIndex` and an optional `solution`, single-choice always), `commentTo` routing a
  comment poll into the discussion group exactly like `sendComment`. A user account cannot poll a private chat
  (`MEDIA_INVALID`), so the SPA offers creation only in groups/channels — the thread view gates on kind, the comments
  composer posts into a supergroup by construction. There is no optimistic row and no outbox entry: the dialog holds
  the form (and one `randomId` per opening, reused on retry) until the bridge answers, then both surfaces fold the
  returned message by id. The dialog opens from the composer's attach menu — the attach button still opens the file
  picker on click; hover (fine pointers, 300 ms intent), touch long-press, right-click and the arrow keys open the menu
  above it — and from a bot's `request_poll` reply-keyboard button where creation is offered (`AttachButton` owns the
  gestures; `useAnchoredMenu`'s `placement: 'above'` and `focusOnOpen: false` exist for it).
- **Leaving is a membership write, and the row leaves every tab.** `leaveChat` calls mtcute's high-level `leaveChat`
  (`channels.leaveChannel` or `messages.deleteChatUser`) and stays off the batch whitelist. `ChatDto.canLeave` gates
  both the thread header's ⋮ menu and the chat-list row's context menu, through `useShellChatLeaving`: a joined group
  or channel the account did not create; a creator, a chat already left and a `min` peer say no. Both menus share one
  controller (`useLeaveChat`) and one `LeaveChatDialog`, as the delete-chat flow does. The action asks in a
  `ConfirmDialog` and the row goes only after the bridge answers — a leave cannot be rolled back the way an archive
  move can. Leaving the open chat closes its thread and routes back to
  the list explicitly, because the 404 `unavailable` fold only drops the row. mtcute swallows the leave's own update,
  so the engine echoes a `left` event; another tab drops the row and retreats from that chat too, while the tab that
  asked folds the same change twice by id. `USER_NOT_PARTICIPANT` maps to `404` and `USER_CREATOR` to `403`.
- **Deleting a chat picks its Telegram call from the resolved peer, and the block is a second call.**
  `deleteChat({chatId, revoke?})` is one bridge method with two shapes: a private chat calls mtcute's
  `deleteHistory` once — `mode: 'delete'` removes the dialog and history on this account, the `revoke` flag on that
  same call deletes for both parties — while a group or channel the account created is deleted itself, for
  everyone (`channels.deleteChannel`; mtcute's legacy deletion for a basic group), because a creator cannot leave
  their own chat. `ChatDto.canDeleteChat` (creator, member, not `min`, not a monoforum) gates the owned form and
  the engine re-checks the resolved chat, refusing a non-creator with a 403 before Telegram is touched, so the
  rule does not depend on the UI's gating; the answer reports `revoke: true` for an owned chat, the mode actually
  applied. The action lives in both the thread header's ⋮ menu and the chat-row context menu but opens one confirm
  dialog: a person's "Also Delete For …" checkbox sets `revoke`, a bot's "Block Bot" checkbox issues a separate
  `blockUser` RPC after the delete succeeds, and an owned chat's dialog has no checkbox — its body says it deletes
  the chat for everyone. A failed block never restores the chat; it toasts on its own, while a refused delete keeps
  the row. Every path answers with a quiet pts step, so the engine echoes `chat_deleted` and every tab drops the
  row, retreats an open thread and prunes the chat's cached projections (`dropChat`); the requesting tab folds the
  echo a second time without a toast.
- **A sticker is named by an id the engine minted, and the picker is a popover.** The composer's emoji button opens
  `apps/web/src/components/StickerPicker.tsx` (stickers) and `EmojiPicker.tsx` (emoji) above the composer — a popover,
  not a `history.state` layer, so Back leaves the thread. The library (`getStickerLibrary`: recents, saved stickers and
  the installed regular packs, one engine event) is read the first time the sticker tab is shown; a _brief_ pack
  carries no stickers, so `getStickerSet` reads it in full when the reader opens it. A sticker crosses the bridge as
  the decimal document id the engine minted (`StickerDto.id`), never as a file id or `file_reference`:
  `session/sticker-registry.ts` keeps the documents it has read (memory-only, bounded), and `GET /user/sticker`
  streams one from there — `thumb=1` answers the thumbnail a picker cell needs, and an id the registry lost is a `404`,
  not a Telegram round trip. Because the registry empties on a Durable Object restart, `sendSticker` also accepts the
  pack identity (`set: {id, accessHash}`) as the cold-start fallback. Installing a `t.me/addstickers` link is the
  whole action that link has (`installStickerSet`); it names no peer. Emoji are content, not chrome: the composer's
  set is `apps/web/src/emoji.ts` (in-repo data with keywords, recents in `localStorage`), and a pick inserts at the caret
  and leaves the panel open, because a message is often several emoji. The picker button renders only when the composer
  was given `onSendSticker`, and the sticker tab is withheld while a message is being edited.

- **The profile popup is a self-contained overlay, not a history layer.** The nav bar of the open chat opens the
  peer's profile — from its picture, from its name, or from the ⋮ menu's "View Profile" — and the popup closes on
  Escape, a backdrop press or its close button. It is deliberately **not** a `history.state` layer (only the media
  viewer is), so Back leaves the thread, as it does for the forward picker. The profile is read on demand
  (`getProfile`, a read-only method on the batch whitelist) rather than with the chat screen: the reader asks for it
  by opening it, and a thread open would otherwise pay for a read nobody looks at. The popup lives in the thread header
  (`apps/web/src/components/ThreadHeader.tsx`), so the signed-in shell does not grow.
- **Settings is a routed screen, not a popup.** `apps/web/src/components/SettingsScreen.tsx` paints
  `/settings` and `/settings/<section>` (`account`, `privacy`, `appearance`, `notifications`, `data`, `storage`, `sessions`) over
  the shell without unmounting it: the chat list and the thread behind it keep their scroll position and loaded window, and
  `useChatNavigation.ts` returns early for a settings route. Two navigations live in one screen — at 900px and up a rail lists
  the sections and choosing one **replaces** the history entry (a tab switch, so leaving settings stays one back press); narrower
  than that the index is the screen and a section is **pushed**, so back returns to the index
  (`useMediaQuery.ts` supplies the width, defaulting to the narrow layout where `matchMedia` is absent). The account
  menu stops owning any settings state (`UserMenu.tsx` calls `onOpenSettings`), and the device choices stay where they
  were: the theme in `useTheme`, the seed and contrast in `useDynamicColor`, every data-saver switch in
  `data-saver.tsx` — whose master switch turns all of `DATA_SAVER_KEYS` on or off and reports the mixed state through
  `ToggleSwitch`'s `indeterminate`.
- **A min peer in mtcute's cache turns a valid chat into `PEER_ID_INVALID`.** Telegram's `min` user/channel carries a
  reduced access hash that only works inside an `inputPeer*FromMessage`, and mtcute's in-memory peer cache hands a
  cached peer back from `storage.peers.getById` without the `isMin` check its SQLite branch has
  (`@mtcute/core@0.32.9`, `highlevel/storage/service/peers.js`), so `resolvePeer` can pass a min hash to a regular call.
  A chat that is a dialog — a full peer in storage — starts failing that way after a min copy of it arrives from a
  group's or channel's message list, which is why the official app still opens it and a reload sometimes does.
  `session/peers.ts` is the guard: `withPeerRetry` wraps every peer-addressed bridge call (the batch's per-call dispatch,
  `driver.rpc`, media streams and avatar reads) and retries **once** on
  `PEER_ID_INVALID`/`CHANNEL_INVALID`/`USER_ID_INVALID`, healing the cache first in escalating steps — re-store the full
  entity mtcute already holds when the cached input hash differs from it (`cache`), refresh through
  `resolvePeer(id, true)` (`resolve`) — and, as the last resort, scan the account's dialog list (`client.iterDialogs`,
  bounded by `DIALOG_SCAN_LIMIT = 500`, `dialogs`). The scan is what recovers a username-less channel: `channels.getChannels`
  refuses its zero access hash, and `findDialogs` throws through the same poisoned cache. `peer.refreshed` names the ids
  and the step; `via: none` means no step found the peer, so the chat really is gone from the account. A rejected peer was
  never acted on, so the retry is safe for writes too. Uploads use `withPeerHeal`: their body cannot be replayed, so the
  peer is healed and the refusal returned, and the outbox's Retry (same `randomId`) sends again. Do not try to solve this
  by upgrading mtcute (0.32.9 has the same cache) or by guarding the peers repository alone — mtcute's `PeersService`
  caches the min input peer independently.
- **The replay of the missed updates runs outside the input gate.** `session/lifecycle.ts` owns the wake and live modes;
  `startLive` connects and then hands the `getDifference` catch-up to `state.waitUntil`, because it is the longest event
  in the system and holding the gate for it queued every bridge call behind it. The engine's storage warms up in
  `blockConcurrencyWhile` in the constructor, so the migrations are not on the first request's critical path.
- **Media routes are gated too.** `<img>`/`<video>`/`<audio>` cannot set headers, so they rely on the same-origin
  Access session cookie the browser sends with every request; Access forwards the assertion for the worker to verify.
  There is no token query parameter. `POST /user/upload` takes the file as the raw request body,
  streams it straight into mtcute's upload pool, and is capped by `UPLOAD_MAX_BYTES` (default 100 MB) — that var is
  also the upload-CPU affordability knob. The upload query is validated a second time in the outer worker (same
  parser, `apps/api/src/endpoints/upload.ts`): workerd reads a request stream after its response when a Durable Object answers
  without consuming the body (cloudflare/workerd#918), so malformed and oversized uploads must never reach it.
- **Albums are one request body, not many.** `POST /user/upload-group` carries 2–10 files concatenated in the order
  the `manifest` query parameter (base64url JSON) declares, and `session/upload.ts` splits that one body back into the
  exact byte ranges (`UploadBodySplitter`) before mtcute's `sendMediaGroup` uploads them in order. The parser
  (`session/upload-spec.ts`) is shared by the engine and the edge, and it enforces the album rules: 2–10 items, one
  media class (photos/videos/GIFs together, documents together), and a total within `UPLOAD_MAX_BYTES`. The split
  streams use `highWaterMark: 0` on purpose — with the default of 1, Web Streams pulls every part at construction, so
  the later files would claim the shared reader before the earlier ones. The composer's upload dialog
  (`apps/web/src/components/UploadDialog.tsx`) is the review step: it caps the selection at 10, offers "Group Items"
  (checked by default when the selection can group) and sends ungrouped files one by one. It also offers "Send As
  File" (off by default, Telegram's own compression default): every item then goes as a `document` with its original
  bytes, name and MIME — no canvas JPEG conversion, no Telegram photo/video transcode — which is the only way an
  original survives, since a photo message has no original on Telegram's side. Its thumbnail column only
  previews raster images (`previewMime` in `apps/web/src/upload.ts`, which keeps SVG out), and the preview blob is built
  with that MIME type, so the object URL behind it can never be read as a document. A paste into the composer opens
  the same review step with the pasted files as the selection (`apps/web/src/clipboard.ts` reads the clipboard): the
  draft rides along as the caption, exactly as it does for the file picker. Only a clipboard without text is taken
  over — a cell copied from a spreadsheet arrives as text _and_ an image of the cell, and there the text is what the
  user meant to paste, so the browser keeps it.
- **A voice note is recorded in the browser and uploaded as one file.** The composer's empty-draft send button is the
  microphone (`apps/web/src/components/Composer.tsx` and `useVoiceRecorder.ts`): pressing it opens the microphone, shows a
  live timer with Cancel/Stop And Send, and hands the finished recording to the same file path an attachment takes, with
  `kind: 'voice'` and the measured duration forced (`apps/web/src/upload.ts`, `apps/web/src/outbox.ts`). The encoder is
  `opus-recorder`, which produces the Ogg/Opus container Telegram's own clients use, and it is loaded lazily through
  `apps/web/src/recorder-loader.ts` on the first press, so its WebAssembly bundle never rides the first paint. That one
  worker script embeds the wasm as a data URI, so `apps/web/build/recorder-plugin.ts` copies only
  `encoderWorker.min.js` into `recorder/` for the build and the dev server. The recording stops by itself at
  `VOICE_MAX_SECONDS` (300 s), the SPA clamps the duration it reports to `1..300`, and the shared parser
  (`session/upload-spec.ts`) refuses a `kind=voice` upload whose duration is absent or past the cap, before the body is
  read. The engine maps it to `InputMedia.voice` (`session/upload.ts`); there is no transcode, no storage and no
  waveform — Telegram generates the waveform. A refused microphone or an unsupported browser is an inline `role="alert"`
  in the composer, never a silent failure or a webm note. A voice note is never grouped into an album: the parser
  refuses it there and `sendUploadBatch` keeps it on the single-file path.
- **The microphone policy must allow the page itself.** `apps/web/public/_headers` keeps `camera=()` and
  `geolocation=()` closed but sets `microphone=(self)`. An empty allowlist disables capture for the top-level document,
  so `getUserMedia()` rejects with `NotAllowedError` before the site can prompt — indistinguishable from a denied
  permission, and the reason calls and voice notes failed together. `apps/web/src/microphone.ts` maps the capture names
  onto the one sentence both call sites show; they must not drift.
- **Media ranges are cut in the engine, never passed to mtcute as `limit`.** `session/media-stream.ts` streams a byte
  window over `downloadAsIterable` — an offset aligned to the part size, dropped prefix, local tail cut, and `throttle`
  backpressure so one chunk is buffered — because mtcute's `limit` accepts only the whole file size (or a ≤1 MB
  divisor) and rejects browser ranges with `MtArgumentError` on the first pull, i.e. after the `206` headers are
  already sent; that is what broke `<video>` after its first buffered seconds and Safari's `bytes=0-1` probe. The
  offset is aligned to the part size mtcute will use for that file (128/256/512/1024 KB, all divisors of 1 MB), so no
  part straddles a 1 MB block and nothing is rejected with `LIMIT_INVALID`, which is how deep seeks into large videos
  broke. Aligning to 1 MB itself was safe but wasteful: a seek into a 200 MB video dragged in up to 896 KB of unwanted
  prefix per request.
- **Sockets use the hibernation API**, so the DO can sleep while a tab is attached; the wire protocol lives in
  `session/socket-hub.ts`. `WebSocketPair` only exists under workerd, which is why the `/user/updates` accept path has no
  unit test — it is covered by the local smoke test. The socket's `hello` answers `ready` and then goes live; the
  browser's **first** `ready` follows the boot's own read, so it does not read the chat list again — only a reconnect
  does, because the list may be stale then.
- **The wasm crypto module is a static import** (`@mtcute/wasm/mtcute.wasm`, instantiated with `initSync`); wrangler's
  default `CompiledWasm` rule bundles it and `wrangler deploy --dry-run` is the check. If a wake's startup CPU ever gets
  tight, move the import behind a dynamic import rather than touching mtcute.
- **A call's key exchange runs in the page, never in the worker.** A 2048-bit modular exponentiation costs ~29 ms of
  CPU and the caller's side needs two of them — 5.7× the Free plan's 10 ms per invocation. The worker only reads
  `messages.getDhConfig` and hands `p`/`g` down; the browser does the arithmetic (`apps/web/src/calls/dh.ts`) and
  **keeps the shared key**. The worker never sees it, and must never be given it: the bytes that cross the bridge
  are only what Telegram's protocol puts on the wire (the commitment, the two public values, the fingerprint).
- **The call's media never transits Cloudflare.** The audio is a WebRTC peer connection between the two browsers:
  Telegram's server hands out the relays (`phoneCall.connections`), the page turns the WebRTC ones into ICE servers,
  and the browser does the rest (Opus over DTLS-SRTP). What crosses Cloudflare is the _signalling_ — the session
  description and the ICE candidates — and that rides the `phone.sendSignalingData` relay, encrypted with the
  call's shared key. The envelope is Telegram's documented one (`apps/web/src/calls/crypto.ts`): the per-message key
  schedule, the 32-bit counter, the 64-message replay window. The `x` offset is anchored to the **caller**: the
  caller's packets use the outgoing offsets (0 transport / 128 signalling) and the callee's the incoming ones (8 /
  136), so both sides agree without negotiating it.
- **The call's signalling rides the updates socket, not `POST /user/rpc`.** A WebSocket message is not a Worker
  request, so a call setup does not spend the Free plan's daily request allowance; and the relay runs outside the
  Durable Object's input gate (`state.waitUntil`), so an ICE-candidate burst does not queue every other bridge call
  behind it. The `call_signaling` frame is the only client→server frame besides `hello` and `ping`.
- **A call is addressed by its id, and the access hash stays in the engine.** The bridge's rule is that peers are
  resolved server-side, and a call is a peer: `CallRegistry` (in the DO's memory) keeps the access hash of every
  call the engine has seen, and the browser only ever names a call by its id. The `call.*` methods are the one
  documented exception to the whitelist — they carry **opaque bytes** (the Diffie-Hellman values, the signalling
  packets), because those belong to the two peers. Everything else still resolves server-side.
- **A call pins the live session.** The signalling rides the account's Telegram connection, so the engine keeps that
  connection up while a call is up — even across a dropped browser socket, which would otherwise take the call with
  it in the gap before the browser reconnects (`session/lifecycle.ts`).
- **The call overlay is not a history layer.** Like the profile popup, it is a self-contained overlay: Back leaves
  the thread rather than closing the call. Only the media viewer is a `history.state` layer.
- **Secrets and deployment-specific Access vars are declared by hand in `packages/backend-runtime/src/env.d.ts`.** The generated
  `worker-configuration.d.ts` only knows the bindings and vars in the template, so `TELEGRAM_API_ID`/`TELEGRAM_API_HASH`
  (secrets) and `TEAM_DOMAIN`/`POLICY_AUD`/`ACCESS_DEV_BYPASS` (per-deployment configuration) are augmented there. The
  Access vars are not in the template because they are supplied through `WRANGLER_VARS_PATCH_JSON`; declaring them in a
  template would make wrangler infer literal `""` types. Any tsconfig whose program uses them must include that file
  (`test/tsconfig.json` does).
- **The test partition is a convention:** the SPA suite lives in `test/web/**` (the `defineRepoVitestConfig` web project's
  shape); everything else in `test/` runs under `node` as the backend half. `test/pwa/**` is the third kind: the
  service worker, the manifest and the icons are SPA code without a DOM, so their tests run under `node` too.
- **The CI workflow's `name:` is `Continuous Integration`** — CD's `workflow_run` trigger matches by workflow _name_, not
  filename. CI is a caller of the SDK's `worker-ci.yml`; its job names are the reusable workflow's (Format, Lint,
  Typecheck, Test, God Files, Locales, Build Web, Doctor) plus two `extra-gates` jobs: `pnpm run check:dead-code` and the
  worker bundle (`rexezuge prepare-wrangler` then `wrangler deploy --dry-run`, which runs on every change now: the
  reusable workflow has no path filter). Re-check the required-check names in branch protection after the first run.
- **`pnpm run lint` uses `--fix`.** Run it locally and commit its fixes; CI's `--quiet` discards warnings, which is why the
  separate `format:check` job exists.
- **The god-file allowlist holds exactly one contract module.** `scripts/god-files.allowlist.json` exempts
  `packages/shared/src/types.ts` from the hard cap: it is one mirrored contract, so splitting it is a contract-wide
  refactor rather than a per-file fix. The SPA's `apps/web/src/types.ts` is a 14-line re-export barrel and needs no
  exemption. The contract is single-sourced in `packages/shared/`, and `apps/web/src/types.ts` re-exports it, so a
  change reaches both ends without a manual mirror. The `rpc-types.ts` split from
  `types.ts`, the later `search-types.ts` and `chat-link-types.ts` splits from `rpc-types.ts`, and the recent
  `update-types.ts` and `chat-action-types.ts` splits, the `batch-types.ts` split from `rpc-types.ts`, and the poll
  extractions (`rpc-polls.ts` from `rpc-messages.ts`, `useComposerPoll.tsx` and `useComposerVoice.ts` from
  `Composer.tsx`) were the last such
  splits; anything else over 400 is split before it lands. `pnpm run check:god-files` passes `--fail-on-hard`, matching
  CI, so a file over the cap fails locally too.
- **No speculative exports.** An export exists because a caller outside its module uses it: a helper only its own module
  calls stays private, and an unreferenced symbol is deleted rather than kept for a later screen. `knip` is not the guard
  here, because it false-positives on the mirrored contract modules — their exports are the contract, not dead code.
- **No `backup-d1.yml`.** The family's database backup exports D1, which this repo does not have; the DO's SQLite is
  covered by Cloudflare's point-in-time recovery, and it holds only the mtcute session, update state and small caches.
  `docs/DEPLOYMENT.md` says so where a reader would look for the CI workflows.
- **Motion is one token system, mirrored in JS.** Durations and easings are tiers in `tokens.css` (`--dur-press/state/enter-sm/enter/pop/page/hero/data/loading/exit`,
  `--ease-enter/exit/standard/pop` over the MD3 scale), named by every legacy sheet; Tailwind inherits the state tier through the `--default-transition-*` theme keys
  in `tailwind.css`, so a bare `transition-*` utility in TSX lands on the same timing as the CSS sheets. `test/web/motion-system.test.ts` fails on a duration literal
  or raw easing keyword outside `tokens.css`. JS timers that wait out a keyframe (the `Presence`/`useExitAnimation` exit beat, the toast preempt beat, the delete
  exit, the reaction burst, the chat-list FLIP) read `EXIT_MS`/`ENTER_MS`/`POP_MS` from `apps/web/src/motion.ts` instead of private literals, and its
  `prefersReducedMotion()` is the one JS reduced-motion check — CSS reduced motion is the `shell.css` kill switch plus the few rules whose end state differs from
  the base style (the landing hero's staggered delays, the launch sheen, the reply-flash outline, the row stagger).
- **pnpm's release-age wait exempts only the kit.** `pnpm-workspace.yaml` keeps the 24-hour `minimumReleaseAge` (pnpm 11
  reads settings from there, not `.npmrc`) as the defence against a freshly published, compromised version, and
  `minimumReleaseAgeExclude: ['@rexezuge/*']` lets a just-published kit release install the day it lands. Dependabot never
  bumps `@mtcute/*` (`.github/dependabot.yml`): the min-peer workaround is written against 0.32.9, so an upgrade is a
  deliberate, hand-run migration.

## Workflows

| Workflow                       | Trigger                                      | What it does                                                                                                                                                                                                                                                                        |
| ------------------------------ | -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `continuous-integration.yml`   | PR, push to `main`, `upstream-sync` dispatch | Caller of the SDK `worker-ci.yml`: one job per gate, plus `extra-gates` for dead code and the worker bundle dry run, Dependabot auto-merge and the upstream-sync deployment dispatch as tails                                                                                       |
| `continuous-deployment.yml`    | CI success on `main`, manual dispatch        | `worker-secrets` (Telegram, VAPID and optional all-or-nothing FCM `wrangler secret put`s), then a caller of the SDK `worker-cd.yml` for the worker and Pages (the SPA's `VITE_*` repository variables, including Android App Links values, go in through its `web-build-env` input) |
| `android-build.yml`            | manual dispatch                              | Per-deployment WebView shell: verifies the live origin, manifest and App Links statement, renders the Gradle project with optional Firebase config, builds the signed APK/AAB, uploads artifacts only                                                                               |
| `backup-main.yml`              | push to `main`, monthly                      | Caller of the SDK `backup-main.yml`: mirrors the repo to Azure DevOps / GitLab, opt-in by secrets                                                                                                                                                                                   |
| `scheduled-version-update.yml` | 1st and 15th                                 | Caller of the SDK `version-update.yml`: stamps `.github/.version`                                                                                                                                                                                                                   |
| `upstream-sync.yml`            | weekly, manual                               | Caller of the SDK `upstream-sync.yml`; a fork of this repo points it at this repo                                                                                                                                                                                                   |

Secrets/variables and the branch-protection checklist live in `docs/DEPLOYMENT.md` (required settings) and are mirrored
in the workflow files themselves.

## Where this is going / out of scope

The session engine, the bridge (`POST /user/rpc`, `WS /user/updates`, the media routes `GET /user/file`,
`GET /user/avatar`, `GET /user/sticker`, `POST /user/upload`, `POST /user/upload-group`), the Pages proxies, and the
worker's Access JWT verification are in place; what remains needs the owner. In order: (1) **M1 acceptance** — real QR
login against the
account, one measured wake cycle — after `api_id`/`api_hash` exist; (2) the **72 h soak** at the 300 s cadence once the
deployment is up. Both acceptance milestones run per `docs/SESSION_ENGINE.md`. Later concerns:
Secrets Store initialization, off-account DO storage backups (nothing to `d1 export`; the platform's
point-in-time recovery is the current answer), further coverage ratchets, end-to-end tests beyond the current seams, and
`@cloudflare/vitest-pool-workers` once real DO tests exist.

**Voice calls are in place, with one honest gap.** The signalling plane (`phone.*` over the bridge, the call
registry, the `call`/`call_signaling` updates, the socket relay), the call UX (the overlay, the ringtone, the
thread header's ☎) and the media plane (the browser-side Diffie-Hellman exchange, the documented packet envelope,
the WebRTC peer connection) are all implemented. A call **between two instances of this client** works. A call
**with Telegram's own clients does not yet**, for two reasons, both in `docs/SESSION_ENGINE.md` under _Milestone 4_:
the payload inside the encrypted signalling envelope is this client's own format (Telegram's native clients speak
tgcalls' message format, which is not publicly specified), and the byte order of the key fingerprint is ambiguous in
Telegram's documentation. Both need a real account to settle.

## SDK conventions

This repo follows the family SDK: [design charter](https://github.com/Rexezuge-CloudflareWorkers/SDK/blob/main/docs/design-charter.md) and [conventions](https://github.com/Rexezuge-CloudflareWorkers/SDK/blob/main/docs/conventions.md). `.rexezuge.jsonc` is the manifest (features, layers, coverage floor); `pnpm exec rexezuge doctor` checks the repo against it. CI and the worker half of CD are thin callers of the SDK's reusable workflows; the Telegram/VAPID/FCM secret step (a reusable workflow cannot enumerate arbitrary secrets) and the Android build are repo-owned. The Pages deploy is the SDK's (manifest `pages: true`), fed the SPA's `VITE_*` variables through `web-build-env` (non-secret keys only, including the App Links package id and certificate), and `android-build.yml` is declared under `workflows.repoOwned` in the manifest. `// TODO(sdk): …` marks a workaround for an SDK gap.

The worker is the kit's `createApiApp` (`apps/api/src/workers/ApiWorker.ts`), and its choices are security decisions worth knowing before changing them:

- **No guard is switched off or excluded anywhere.** Methods are `GET`/`HEAD`/`POST`; JSON bodies are capped at the engine's own 256 KiB; every `/user/*` mutation is origin-checked, and so is the update-socket upgrade (the kit treats `Upgrade: websocket` as a mutation; `test/worker.test.ts` pins foreign Origin, no Origin and the configured allow-list on `/user/updates`; the Durable Object repeats the check); JSON is required for a mutation.
- **The one content-type rule** is `allowByPath` on `/user/upload` and `/user/upload-group`: exactly `application/octet-stream` (the SPA sets it explicitly; JSON is refused there) and a body ceiling of `UPLOAD_MAX_BYTES` on those two paths alone.
- **Strict log redaction.** The kit logger runs in `mode: 'strict'`; `session/log.ts` and mtcute's platform lines go through the same strict redactor, so a log line holds primitives only (an `Error` is its class name). Call sites pass flat primitive fields. `session/log.ts` is the kit's `createLogger` with `createJsonSink` in strict mode (one JSON line for Workers Logs: `{ level, message, timestamp, scope, fields.args }`, the event as `message` and the fields as `key=value` strings); it writes to the console only through the kit.
- **CORP stays `same-origin`, CSP is the kit's strict default, there is no CORS and no `/docs`.** The worker returns no HTML.
- **The bypass is an allow-list** (`development`, `dev`, `local`, `test`), never `!== 'production'`.
- **Contracts.** The session and login plane, the push pair, the operator wake/stats pair (the SPA never calls them; the edge bounds `?days=` to the documented 1–30 and the engine still clamps) and `/api/health` are `@pigeongram/contracts` (`registerContract` on the worker, `createContractClient` in `apps/web/src/api/request.ts` for the session and push planes); the rest are in `docs/agents/contracts-todo.md`.
- **No application-level encryption exists to converge.** The Telegram session lives in the Durable Object's SQLite, protected by the platform; there is no `EncryptedDAO` use. Adding at-rest encryption would be a new feature, not an adoption.

## Keeping AGENTS.md current

Update this file when a change moves a boundary: a new workspace package, a new workflow or secret, a changed
materialization path, a changed test partition, or a copied script diverging further from the kit. The file is the index;
the reasoning belongs beside the code it explains.
