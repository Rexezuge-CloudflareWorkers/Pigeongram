/**
The service worker's routing rules, as pure functions.

They live apart from the worker itself so the node test project can assert
them. These rules are what keep the Cloudflare Access gate intact: a
regression here is a security regression, not a cosmetic one. The only
cached account responses are the three media byte routes, named below.
*/

/**
The precached shell: the document every navigation falls back to when the
network is gone.

It is the very file Cloudflare Pages serves for a pathname route, so the
offline app boots exactly like the online one — the same reason the repo has
no `404.html` and relies on the Pages fallback.
*/
export const SHELL_URL = '/index.html';

/**
The prefixes the service worker never answers from a cache and never falls
back to the shell.

`/user/*` is the account API behind Cloudflare Access, and `/user/login` is a
navigation that has to reach the edge so Access can run its login flow:
answering it with the cached shell would swallow the redirect, and the
sign-in would silently never happen. `/api/*` is the public health plane.
*/
const PASSTHROUGH_PREFIXES = ['/user', '/api'];

/**
Whether a path belongs to the API plane rather than to the app shell.

The prefixes are matched on a path-segment boundary, so `/usersettings` is
the app's own path and not the account plane.
*/
export function isPassthroughPath(pathname: string): boolean {
  return PASSTHROUGH_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

/**
The one exception: account media bytes, and only those three GET routes.
Everything else under `/user` stays network-only — the account API, the
login redirect, the updates socket, the uploads and the push subscription.
A download link is an attachment, not a reusable render, so it stays a
network request too.
*/
const MEDIA_PATHS = new Set(['/user/file', '/user/avatar', '/user/sticker']);

export function isCacheableMediaUrl(url: URL): boolean {
  return MEDIA_PATHS.has(url.pathname) && url.searchParams.get('download') !== '1';
}

/**
Whether a precached response is the kind of thing its URL promises.

The SPA fallback makes this a real question rather than paranoia: a hashed
asset that misses on Pages is answered with `index.html` and a 200, so a
fetch during a deploy window — or a stale HTTP-cache entry for the same URL —
can store HTML under a `.js` key. Served back, the module loader refuses it
(strict MIME checking) and the page is a blank `#root`. The precache guard
plugin in `sw.ts` rejects such responses both when storing and when serving,
so they fall back to the network instead of bricking the load.

Only the extensions the build precaches are classified; anything else (a
navigation's extensionless URL included) is allowed, because there is no
promise to break.
*/
export function isUsablePrecacheResponse(url: string, contentType: string | null): boolean {
  const query = url.search(/[?#]/);
  const pathname = (query === -1 ? url : url.slice(0, query)).toLowerCase();
  const type = (contentType ?? '').toLowerCase();
  if (pathname.endsWith('.js') || pathname.endsWith('.mjs')) return /javascript|ecmascript/.test(type);
  if (pathname.endsWith('.css')) return type.includes('text/css');
  if (pathname.endsWith('.html')) return type.includes('text/html');
  if (pathname.endsWith('.webmanifest')) return type.includes('json');
  if (/\.(?:png|jpe?g|gif|webp|svg|ico|avif)$/.test(pathname)) return type.startsWith('image/');
  if (pathname.endsWith('.wasm')) return type.includes('wasm') || type === 'application/octet-stream';
  return true;
}
