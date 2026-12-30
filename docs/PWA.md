# The progressive web app

The SPA is installable and boots without a network. This is its runbook: what the service worker does, what it must
never do, and how the pieces are built.

## Shape

```
browser ──▶ service worker (apps/web/sw/sw.ts, built by vite-plugin-pwa)
              │  precache: the build's own files (hashed assets, shell, icons, manifest)
              │  navigations: network first, the precached shell as the offline fallback
              │  push: shows a notification; a click opens /chat/:id
              │  media bytes: /user/file, /user/avatar, /user/sticker into IndexedDB
              └─▶ never caches the account API or /api/*
```

The worker is registered at the origin's root (`/sw.js`, scope `/`), so it sees every request the page makes. That is
why its rules are written down rather than left to the framework's defaults.

## What is cached, and what is not

| Request                                                                   | Answer                                                                   |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| The build's own files (hashed assets, the shell, the icons, the manifest) | from the precache, offline included                                      |
| The app's projections (dialogs, threads, profiles, stickers)              | from IndexedDB, painted before the bridge read; see [CACHE.md](CACHE.md) |
| A navigation (`/`, `/chat/12`, `/archived`, `/settings/storage`)          | from the network; the precached shell when the network is gone           |
| `/user/file`, `/user/avatar`, `/user/sticker` (GET only)                  | from IndexedDB under the reader's cache cap; see [CACHE.md](CACHE.md)    |
| The rest of `/user/*` (the account API and the Access entry point)        | from the network, always; never cached                                   |
| `/api/*` (the public health plane)                                        | from the network, always; never cached                                   |
| A Web Push message                                                        | shown as a notification; never cached, never fetched by the SW           |

**The account API is never cached.** Structured data is read live through Cloudflare Access, and a cached account
response would put one account's chats where the next reader could reach them. Workbox precaches the build's files and
adds no runtime-caching route. The structured projections live in IndexedDB, are written by the page, and are read only
after Access has admitted the reader.

The one exception is the three **media byte routes**. The worker intercepts their GETs and stores the bytes in the same
IndexedDB, under the reader's cap, freshness window and Access identity. A cache miss is answered by the engine's own
ranged response at once, and the bytes are filled in the background, once per key, only for a small file, so a large
video streams instead of being pulled whole. `/user/login`, `/user/state`, `/user/rpc`,
`/user/updates`, the uploads, the push routes and every download link stay network-only. The edge also forces
`Cache-Control: no-store` on `/user/*`, so the browser's own HTTP cache is not the answer here; the worker is.

## The Access rules

`apps/web/sw/routes.ts` holds the rules as pure functions, and `test/pwa/routes.test.ts` asserts them:

- `isPassthroughPath('/user/…')` and `isPassthroughPath('/api/…')` are true. The prefixes are matched on a path
  boundary, so `/usersettings` is the app's own path.
- `isCacheableMediaUrl(url)` is true for exactly the three media GET paths and false for `download=1`, the account API,
  the login entry point and `/api/*`. The media handler lives in `apps/web/sw/media.ts`; the page hands it the
  preferences and the account id over `postMessage`, and a changed identity clears the stored bytes. The worker drops
  any such message whose `origin` is not its own, so only this origin's pages can configure or purge the cache.
- A navigation to `/user/login` therefore reaches the network and never the shell. This is the rule that matters most:
  `/user/login` is where Cloudflare Access runs its login flow, and answering it with the cached document would
  swallow the redirect — the reader would sit on a landing page with no sign-in.
- Every other navigation falls back to the precached `index.html`, which is the very document Cloudflare Pages serves
  for a pathname route. The offline app therefore boots exactly like the online one — the same reason the repo has no
  `404.html`.

Route order is load-bearing here: the `NavigationRoute` is registered **before** the precache route, because Workbox
matches routes in registration order and the precache route's directory-index handling would otherwise claim `/`
itself, answering navigations from whichever build installed the active worker instead of from the network.

## Precache integrity

A hashed asset that misses on Pages is answered by the SPA fallback — `index.html`, status 200, and under `/assets/*`
a year of `immutable` HTTP caching. If such a response is ever stored under a `.js` or `.css` key (an install fetch
that finds it in the HTTP cache, or a fetch inside a deploy window), every later load serves HTML as a module script,
the browser refuses it, and the page is a blank root that only a hard reload escapes. Unregistering the worker does
not cure it: the caches survive, and the reinstall trusts the stored entry.

The precache therefore validates by destination (`isUsablePrecacheResponse` in `./routes.ts`, asserted in
`test/pwa/routes.test.ts`): install and fallback fetches bypass the HTTP cache (`cache: 'reload'`), a response is
stored only when its content type matches its URL, a stored response whose type does not match is treated as a cache
miss and fetched from the network, and activation deletes any invalid entries outright. The page half is in
`src/pwa/register.ts`: `registration.update()` (which bypasses the HTTP cache for `/sw.js`) runs on load and whenever
the tab becomes visible again, and a page that already had a controlling worker reloads itself once when control
changes — never on a first install, where claiming the page needs no reload.

## Notifications

The account engine sends a Web Push message when it sees an incoming message with no browser socket attached — that is,
on the next wake of the 300 s cadence, or when the Android shell's native FCM transport is configured. A hidden browser
tab closes its socket too, so a tab left in the background can receive a push notification instead of staying live. The browser decrypts the RFC 8291 payload before the `push` event reaches
`apps/web/sw/push.ts`, so the worker only reads `{ chatId, title, body }`, shows one notification per chat (`tag`), and
opens `/chat/:id` on a click. A payload it cannot parse becomes a generic "New Message" notification rather than
nothing; a click is an ordinary navigation, so Access still applies.

The toggle lives in the Notifications section of the settings screen (`/settings/notifications`). It asks for notification permission, subscribes `pushManager` with the build-time VAPID
public key, and posts the subscription to the Access-gated `/user/push/subscribe`; turning it off reverses both. The
engine keeps one row per device in `engine_push_subscriptions`, drops a device whose push service answers 404/410, and
clears the table on sign-out. Keys and deployment steps are in [DEPLOYMENT.md](DEPLOYMENT.md); the fan-out's cost and
deduplication rules are in [SESSION_ENGINE.md](SESSION_ENGINE.md). The worker is registered only in a production build,
so the browser half cannot be exercised in development — verify it on a deployed HTTPS origin.

A deployment without `VITE_VAPID_PUBLIC_KEY` says so rather than offering a switch that cannot work: the section reads
"not configured", which is a build setting, not a browser limitation. A browser that has the API but cannot reach its
push service (FCM on Chrome, WNS on Edge, or a network that blocks it) reports a service problem after one retry; that
is also not a permission problem, and no front-end change can substitute for reachability. A subscription failure is
never reported as "unsupported". In the Android WebView shell the same settings screen switches to native FCM
enrollment over the narrow shell channel (`native-push.ts`): the app owns the FCM token and a P-256 key pair, the
engine stores it in `engine_push_subscriptions` with an `fcm:` endpoint and sends the same encrypted payload the APK
decrypts and posts (`PigeongramMessagingService`), so notifications work in the APK itself rather than only in a
browser-installed PWA. Without the Worker's FCM secrets or the app's client config, the section says "not configured"
there too (see [ANDROID.md](ANDROID.md)).

## The build

`vite-plugin-pwa` builds the worker from `apps/web/sw/sw.ts` (`strategies: 'injectManifest'`), injects the precache
manifest, and writes `dist/sw.js`. The rules are ours, in TypeScript, with tests; workbox is the machinery underneath.

The manifest and the icons come from `apps/web/build/pwa/`:

- `mark.ts` holds the mark — the folded paper plane the tab favicon carries — as geometry and as a rasteriser. The
  icons are drawn from it at build time, so the art is one definition rather than a definition plus four binaries.
- `png.ts` is a small PNG encoder (Node's zlib does the deflate); the repo takes no image dependency for four icons.
- `manifest.ts` builds the manifest, used by both the build and the dev server; its `name` and `short_name` are the
  deployment's branding.
- `branding-plugin.ts` writes the product name into the document title.
- `plugin.ts` writes the icons into the bundle and serves the manifest and the icons in development.

The product name lives in `apps/web/branding.ts` and comes from `VITE_APP_NAME` / `VITE_APP_SHORT_NAME` (both default to
`Pigeongram`). The document title, the manifest and the intro read the same values. Continuous deployment passes the
repository variables of the same names; a local build sets them in the environment before
`pnpm --filter @pigeongram/web build`.

`apps/web/public/_headers` gives the worker `Cache-Control: no-cache` (it decides which build the browser runs) and the
hashed assets a year of `immutable`. Verify that live: `/sw.js` has been observed answering `max-age=14400` despite the
rule, which means a zone cache rule is overriding the origin header — remove the override rather than trusting the
file, though `registration.update()` bypassing the HTTP cache (above) keeps update discovery working either way.

## The offline screen

An installed app can be opened with no network, and the app has to say so: the reader is not signed out, the server
is not there. The Access probe and a dead network both fail as a `TypeError` from `fetch` — the first because the
edge redirects to a cross-origin login page, the second because there is no network — so the probe asks the public
`/api/health` endpoint which of the two it is. It answers when the network is up, and the reader is outside the front
door; it fails when the network is gone, and the app shows `OfflineScreen` and waits for the browser's `online` event.

## Development

The worker is **not** registered in development: `import.meta.env.PROD` gates the registration, and
`devOptions.enabled` is off. A worker in the dev server would serve a stale shell over Vite's own modules and break
hot reloading. The dev server still serves the manifest and the icons, so the document's manifest link is not a 404.

## Verifying it

1. `pnpm --filter @pigeongram/web build`, then serve `apps/web/dist/` over HTTP (a service worker needs a
   secure context: `localhost` counts, a plain-HTTP host does not).
2. Chrome DevTools → Application: **Manifest** shows the name, the icons and "Installable"; **Service Workers** shows
   the worker and the precached entries.
3. The deploy swap: replace the served `dist/` with a different build (one changed hashed asset is enough) and
   plain-reload twice — never a hard reload. Both loads must boot the new build with no module MIME error in the
   console; a blank page here is the precache-poisoning failure the guard in `sw.ts` exists to prevent.
4. Application → Service Workers → **Offline** (or DevTools → Network → Offline) and reload: the app shell boots and
   the offline screen appears, because the account API is not reachable.
5. Put the browser back online: the screen retries itself on the `online` event.
6. Install it (the account menu offers "Install App" when the browser raised the prompt) and open the installed app:
   it starts at `/`, which is public, and decides between the intro and the chat list by itself.
7. Turn on Settings → Notifications, close every tab, send a message to the account from Telegram, and wait for one
   wake interval: a notification arrives and clicking it opens the chat. A second message before the wake is coalesced
   into one notification.

## Known limits

- **No offline mode.** The shell is precached and the app's own projections are in IndexedDB, but hydration waits for
  Access and the account reads still go to the edge. A reader without a network sees `OfflineScreen`, not cached chats.
  Media stays in the browser's HTTP cache for a day. See [CACHE.md](CACHE.md).
- **iOS may open the Access login outside the installed app.** That is how iOS handles a cross-origin navigation from a
  standalone web app, and it is not fixable from here.
- **The worker does not call `skipWaiting`.** A new build's worker waits until the last client of the old one is gone,
  so the update lands on the next fresh load. Skipping the wait would purge the old hashed assets while the open tab
  still runs the old JavaScript. Activation does `clients.claim()` (a first install takes control of its page at
  once), and a page that already had a controller reloads itself once when control changes, so taking control of a
  live page lands it on the new build rather than stranding it between generations.
