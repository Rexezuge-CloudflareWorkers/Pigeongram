/// <reference lib="webworker" />

import { PrecacheController, PrecacheRoute, cleanupOutdatedCaches } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CACHE_PURGE_MESSAGE } from '../src/cache/sw-bridge';
import { applyCacheConfig, handleMediaRequest, isCacheMessage, purgeMedia } from './media';
import { openNotification, showNotification } from './push';
import { SHELL_URL, isCacheableMediaUrl, isPassthroughPath, isUsablePrecacheResponse } from './routes';

/**
The app's service worker.

It does three things, and deliberately nothing else:

1. It precaches the build's own assets — the hashed scripts and stylesheets,
   the shell, the icons — so the app can boot without a network.
2. It answers navigations from the network, and falls back to the precached
   shell when the network is gone.
3. It caches the bytes of the three account media routes so a previously
   viewed image or sticker still paints when the network is gone. The bytes
   live in the page's IndexedDB under the reader's own cap and freshness
   window, keyed to the Access identity that fetched them.
4. It shows a Web Push notification and opens the chat a click names. The
   payload arrives decrypted from the push service, and a click is an
   ordinary navigation through Access.

It never caches the account API. Structured data is read live through
Cloudflare Access, and a cached `/user/*` response would put one account's
chats in a cache the next reader could reach. The one exception is the media
byte routes; the rule lives in `./routes.ts`, where the tests assert it.
*/

interface ManifestEntry {
  readonly url: string;
  readonly revision?: string | null;
}

declare let self: ServiceWorkerGlobalScope & { __WB_MANIFEST: ManifestEntry[] };

// The build's own assets. Workbox rewrites this list at build time with the
// hashed file names of the bundle.
//
// The guard plugin is load-bearing. A hashed asset that misses on Pages is
// answered by the SPA fallback: `index.html` with a 200 (and, under
// `/assets/*`, a year of `immutable` HTTP caching). Without the guard that
// HTML can be stored under a `.js` key — by an install fetch that finds it in
// the HTTP cache, or during a deploy window — and is then served back on
// every load: the module loader refuses it and the page is a blank root.
// So: install and fallback fetches bypass the HTTP cache (`reload`), a
// response is only stored when its type matches its URL, and a stored
// response whose type does not match is treated as a cache miss and fetched
// from the network instead. The status check preserves Workbox's default
// precache cacheability, which adding a `cacheWillUpdate` plugin replaces.
const precacheController = new PrecacheController({
  plugins: [
    {
      async cachedResponseWillBeUsed({ cachedResponse, request }) {
        if (cachedResponse === undefined) return cachedResponse;
        return isUsablePrecacheResponse(request.url, cachedResponse.headers.get('content-type')) ? cachedResponse : null;
      },
      async cacheWillUpdate({ request, response }) {
        if (response.status >= 400) return null;
        return isUsablePrecacheResponse(request.url, response.headers.get('content-type')) ? response : null;
      },
      async requestWillFetch({ request }) {
        return new Request(request, { cache: 'reload' });
      },
    },
  ],
});
precacheController.precache(self.__WB_MANIFEST);
cleanupOutdatedCaches();

/**
The precached shell, bound to the URL the build precached it under.
*/
const shell = precacheController.createHandlerBoundToURL(SHELL_URL);

/**
The one account-plane exception: media bytes. Every other `/user` request,
including the login navigation, still reaches the Access edge.
*/
registerRoute(
  ({ url }) => isCacheableMediaUrl(url),
  async ({ request, event }) => handleMediaRequest(request, self, (work) => event.waitUntil(work)),
  'GET',
);

// Registered before the precache route on purpose: Workbox matches routes in
// registration order, and the precache route's directory-index manipulation
// would otherwise claim `/` itself and answer it from the precache — silently
// replacing the network-first navigation above with whichever build happened
// to install the active worker. Navigations must reach the network (and fall
// back to the shell only when it is gone); the precache route below then
// answers only the document's asset requests.
registerRoute(
  new NavigationRoute(async (options) => {
    const { request, url } = options;
    // The API plane never falls back to the shell: `/user/login` is a
    // navigation that has to reach the Cloudflare Access edge, and answering it
    // with the cached document would swallow the redirect.
    if (isPassthroughPath(url.pathname)) return fetch(request);
    try {
      return await fetch(request);
    } catch {
      // The network is gone: the shell is what the app boots from offline.
      return shell(options);
    }
  }),
);

registerRoute(new PrecacheRoute(precacheController));

/**
Deletes precache entries whose stored body is not the type their URL promises
(see the guard plugin above). The serving guard already refuses such entries,
so this is the cleanup: at activation the poison is removed outright instead
of being re-fetched around on every load.
*/
async function purgeInvalidPrecacheEntries(): Promise<void> {
  for (const name of await caches.keys()) {
    if (!name.startsWith('workbox-precache')) continue;
    const cache = await caches.open(name);
    for (const request of await cache.keys()) {
      const response = await cache.match(request);
      if (response !== undefined && !isUsablePrecacheResponse(request.url, response.headers.get('content-type'))) {
        await cache.delete(request);
      }
    }
  }
}

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async (): Promise<void> => {
      await purgeInvalidPrecacheEntries();
      // Claim uncontrolled clients (a first install) straight away. Controlled
      // clients are not touched — and there is still no `skipWaiting`, so an
      // update waits for the last old client as documented in docs/PWA.md.
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  // Only this origin's own pages may configure or purge the media cache. The
  // worker is addressable only by same-origin clients, but the check keeps a
  // compromised page script from wiping the cache or re-owning it.
  if (event.origin !== self.location.origin) return;
  const messageEvent = event;
  const data = messageEvent.data;
  if (typeof data !== 'object' || data === null) return;
  const type = (data as { type?: unknown }).type;
  if (type === CACHE_PURGE_MESSAGE) messageEvent.waitUntil(purgeMedia(self));
  else if (isCacheMessage(type)) messageEvent.waitUntil(applyCacheConfig(data, self));
});

self.addEventListener('push', (event) => {
  const push = event;
  push.waitUntil(showNotification(push, self));
});

self.addEventListener('notificationclick', (event) => {
  const click = event;
  click.waitUntil(openNotification(click, self));
});
