/// <reference lib="webworker" />

import { createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CACHE_PURGE_MESSAGE } from '../src/cache/sw-bridge';
import { applyCacheConfig, handleMediaRequest, isCacheMessage, purgeMedia } from './media';
import { openNotification, showNotification } from './push';
import { SHELL_URL, isCacheableMediaUrl, isPassthroughPath } from './routes';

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
precacheAndRoute(self.__WB_MANIFEST);

/**
The precached shell, bound to the URL the build precached it under.
*/
const shell = createHandlerBoundToURL(SHELL_URL);

/**
The one account-plane exception: media bytes. Every other `/user` request,
including the login navigation, still reaches the Access edge.
*/
registerRoute(
  ({ url }) => isCacheableMediaUrl(url),
  async ({ request, event }) => handleMediaRequest(request, self, (work) => event.waitUntil(work)),
  'GET',
);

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

self.addEventListener('message', (event) => {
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
