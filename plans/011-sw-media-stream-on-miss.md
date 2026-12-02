# Plan 011: On a cache miss the service worker streams media straight through and fills the cache only for small files

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat f505b8a..HEAD -- apps/web/sw/media.ts apps/web/sw/sw.ts test/pwa/`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P2
- **Effort**: M
- **Risk**: MED (it changes how cached media is filled; offline playback of already cached files must keep working)
- **Depends on**: plan 004 (coverage now measures `apps/web/sw/**`, so this plan's tests count)
- **Category**: bug / perf
- **Planned at**: commit `f505b8a`, 2026-12-01

## Why this matters

The engine streams media by byte range so that `<video>` can start and seek without pulling the whole file. AGENTS.md
explains why ("Media ranges are cut in the engine…"). The service worker undoes that. On a cache miss for any
`/user/file`/`/user/avatar`/`/user/sticker` GET, it strips the `Range` header, fetches the **whole** file and awaits
`response.blob()` before answering. A 200 MB video therefore will not start until 200 MB have gone through Telegram, the
worker and the service worker's memory. Each concurrent range probe the browser sends starts its own full download, and a
file larger than the cache cap is downloaded in full and evicted immediately. After this plan, a miss is answered by the
network directly (ranges intact), and the cache is filled in the background, once per key, only for files small enough
to be worth keeping.

## Current state

- `apps/web/sw/media.ts:85-118`, `handleMediaRequest(request, scope)`:

```ts
export async function handleMediaRequest(request: Request, scope: ServiceWorkerGlobalScope): Promise<Response> {
  const url = new URL(request.url);
  const key = `${url.pathname}${url.search}`;
  const prefs = await preferences();
  if (!prefs.kinds.media || prefs.size === 0) return fetch(request);

  const storedOwner = await owner();
  if (config?.ownerId != null && storedOwner !== null && config.ownerId !== storedOwner) await cacheClear(['media']);
  if (config?.ownerId != null && storedOwner !== config.ownerId) await saveOwner(config.ownerId);

  const cached = await cacheGet<MediaValue>('media', key);
  if (cached !== null && Date.now() - cached.savedAt < ttlMs(prefs.ttl)) {
    await cachePut('media', { ...cached, accessedAt: Date.now() });
    return mediaResponse(cached, request);
  }

  const response = await fetch(stripRange(request));
  if (!response.ok) return response;
  const blob = await response.blob();
  const record: CacheRecord<MediaValue> = { key, value: { blob, mime: …, etag: … }, size: blob.size, savedAt: Date.now(), accessedAt: Date.now() };
  try {
    await cachePut('media', record);
    await evict(prefs);
    await notifyUsage(scope);
  } catch { /* A quota refusal costs the faster paint, never the response. */ }
  return mediaResponse(record, request);
}
```

`stripRange(request)` (line ~68) copies the headers without `range`/`if-range`. `evict(prefs)` enforces the combined cap
(`prefs.size` is in MB; `CachePreferences.size` defaults to 100). `mediaResponse(record, request)` (in `apps/web/src/cache/media.ts`)
answers a full or ranged response from a stored Blob and is already tested in `test/pwa/media.test.ts`.

- `apps/web/sw/sw.ts:52-56` registers the route through Workbox:

```ts
registerRoute(
  ({ url }) => isCacheableMediaUrl(url),
  async ({ request }) => handleMediaRequest(request, self),
  'GET',
);
```

Workbox route handlers also receive `event` (`({ request, event })`), whose `waitUntil` keeps the worker alive for background work.

- `test/pwa/media.test.ts` tests only `mediaResponse`; `handleMediaRequest` has no test. `test/package.json` already depends on
  `fake-indexeddb` (`test/web/cache.test.ts` uses `import 'fake-indexeddb/auto';`). `test/pwa/**` runs under the `node` project.
- Rules that must not change (AGENTS.md): the service worker caches only these three GET routes, never other `/user/*`
  routes, and the bytes stay under the reader's cap, TTL and owner scope.

## Commands you will need

Run `source ~/.customrc` first.

| Purpose                   | Command                                                        | Expected |
| ------------------------- | -------------------------------------------------------------- | -------- |
| PWA tests                 | `NODE_ENV=test pnpm exec vitest run test/pwa/`                 | pass     |
| SW typecheck              | `pnpm run typecheck:web-build`                                 | exit 0   |
| Typecheck / lint / format | `pnpm run typecheck && pnpm run lint && pnpm run format:check` | exit 0   |
| Coverage                  | `pnpm run test:coverage`                                       | exit 0   |

## Scope

**In scope**: `apps/web/sw/media.ts`, `apps/web/sw/sw.ts` (only the media route registration), `test/pwa/sw-media.test.ts` (create).

**Out of scope**: `apps/web/sw/routes.ts` (which URLs are cacheable stays exactly as is), `apps/web/src/cache/media.ts`
(`mediaResponse`), the engine's media routes, and the page-side cache code.

## Git workflow

- Branch: `fix/pwa/media-stream-on-miss`
- Commit: `FIX(pwa): Stream Media On A Cache Miss And Fill Small Files In The Background`
- Do not push or open a PR unless instructed.

## Steps

### Step 1: Characterization + failing tests

Create `test/pwa/sw-media.test.ts`, starting with `import 'fake-indexeddb/auto';`. Stub `globalThis.fetch` with `vi.fn` returning
`new Response(bytes, { status: 200, headers: { 'content-type': 'video/mp4', 'content-length': String(bytes.length) } })`
for a full request, or a `206` with `content-range` for a ranged one. Build a minimal `scope` object:
`{ clients: { matchAll: async () => [] } } as unknown as ServiceWorkerGlobalScope`.

Write these tests:

1. **Hit**: pre-populate the `media` store (use `cachePut` from `apps/web/src/cache/db`) → `handleMediaRequest` answers from
   the cache and calls `fetch` zero times. This test should pass now (characterization).
2. **Ranged miss streams through**: request with `Range: bytes=0-1` → the response status is the network's `206`, and the
   _first_ `fetch` call received the original `Range` header. This FAILS today.
3. **Small file fills once**: two concurrent ranged misses for the same key, with a 10-byte file → after awaiting the
   `waitUntil` promises, the `media` store holds one record, and `fetch` was called for the background fill exactly once.
4. **Large file never fills**: `content-length` above the fill limit → no record is stored.
5. **Media cache disabled** (`prefs.kinds.media === false`) → plain `fetch(request)` pass-through. This should pass now.

To drive preferences, write `PREFERENCES_KEY` into `meta` the way `applyCacheConfig` does, or call `applyCacheConfig` with a
`CACHE_CONFIG_MESSAGE` payload.

**Verify**: `NODE_ENV=test pnpm exec vitest run test/pwa/sw-media.test.ts` → 1 and 5 pass, 2–4 fail.

### Step 2: New miss handling

Change the signature to `handleMediaRequest(request, scope, waitUntil: (work: Promise<unknown>) => void)`, and update `sw.ts`:
`async ({ request, event }) => handleMediaRequest(request, self, (work) => event.waitUntil(work))`. If `event` is typed as
optional in Workbox's handler, fall back to `void work` with a comment.

Add module state and constants with JSDoc:

```ts
/**
The largest file the worker copies into the cache. Above it, a fill would
pull the whole file through the worker's memory for a single view; the
engine's ranged stream is the better answer every time.
*/
const MAX_FILL_BYTES = 25 * 1024 * 1024;

/**
Fills in flight, by cache key, so concurrent range probes for one file start
one download rather than one each.
*/
const filling = new Map<string, Promise<void>>();
```

On a miss (after the cache lookup):

1. `const response = await fetch(request);` — the original request, ranges intact. Return it as is.
2. Before returning, if `!filling.has(key)`, start `fill(key, request, prefs, scope)`, store the promise in `filling`
   (removing it in `finally`), and hand it to `waitUntil`.
3. `fill` does `fetch(stripRange(request))`. If the response is not ok, or `content-length` is missing or larger than
   `Math.min(MAX_FILL_BYTES, prefs.size * 1024 * 1024)`, it calls `await response.body?.cancel()` and returns. Otherwise it reads
   the blob, `cachePut`s the record, runs `evict`, then `notifyUsage`, all inside the existing try/catch.

Optimization (keep it simple and correct): when the miss is **not** ranged and the file is small (check the miss response's
`content-length`), you may instead clone the miss response for the fill (`response.clone()`) and skip the second network
fetch. Do this only if test 3 still passes. Otherwise use the two-fetch version.

Update the JSDoc above `handleMediaRequest` ("A miss fetches the whole file rather than the requested range…") to describe
the new behaviour.

**Verify**: `NODE_ENV=test pnpm exec vitest run test/pwa/` → all pass, including tests 2–4.

### Step 3: Gates

**Verify**: `pnpm run typecheck:web-build && pnpm run typecheck && pnpm run lint && pnpm run format:check && pnpm run test:coverage` → exit 0.

## Done criteria

- [ ] `grep -n "await response.blob()" apps/web/sw/media.ts` matches only inside the background fill function
- [ ] `grep -n "MAX_FILL_BYTES\|filling" apps/web/sw/media.ts` matches
- [ ] `test/pwa/sw-media.test.ts` exists with 5 passing tests
- [ ] All Step 3 commands exit 0
- [ ] Only in-scope files changed
- [ ] `plans/README.md` row updated

## STOP conditions

- Workbox's route handler does not expose `event` in this version. Check the type in `node_modules/workbox-core/types.d.ts`
  (`RouteHandlerCallbackOptions`). Report it before restructuring to a raw `fetch` listener.
- `fake-indexeddb` does not work under the node project for `apps/web/src/cache/db.ts` (e.g. `openCacheDb` checks `window`).
  Report it rather than changing `db.ts`.
- Any existing `test/pwa/*` test fails.

## Maintenance notes

- `MAX_FILL_BYTES` is a judgment call: avatars, stickers, photos and voice notes fit, while most videos do not, so they always stream.
  If offline video becomes a goal, raise it deliberately and consider a ranged, chunked store instead.
- Reviewers: check that a miss never awaits the fill before returning, and that the fill never runs for non-ok responses.
