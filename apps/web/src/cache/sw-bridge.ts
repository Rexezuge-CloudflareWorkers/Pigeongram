import type { CachePreferences } from './preferences';

/**
The page's side of the media-cache contract with the service worker.

The worker stays the only place account data is fetched from, and it never
caches anything but the three media byte routes. These messages only hand it
the device preferences and the account id, so a second identity can never
see the first one's cached pixels.
*/

export const CACHE_CONFIG_MESSAGE = 'pigeongram-cache-config';
export const CACHE_PURGE_MESSAGE = 'pigeongram-cache-purge';
export const CACHE_USAGE_MESSAGE = 'pigeongram-cache-usage';

let owner: string | null = null;

export function cacheOwner(): string | null {
  return owner;
}

export function postCacheConfig(preferences: CachePreferences, nextOwner?: string | null): void {
  if (nextOwner !== undefined) owner = nextOwner;
  const controller = typeof navigator === 'undefined' ? undefined : navigator.serviceWorker?.controller;
  controller?.postMessage({ type: CACHE_CONFIG_MESSAGE, ownerId: owner, preferences });
}

export function postCachePurge(): void {
  const controller = typeof navigator === 'undefined' ? undefined : navigator.serviceWorker?.controller;
  controller?.postMessage({ type: CACHE_PURGE_MESSAGE });
}
