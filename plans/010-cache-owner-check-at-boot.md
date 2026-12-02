# Plan 010: Every cached projection is purged when a different account boots on the device

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat f505b8a..HEAD -- apps/web/src/useShellBoot.ts apps/web/src/cache/settings.ts apps/web/src/cache/store.ts apps/web/src/cache/db.ts test/web/use-shell-boot.test.tsx test/web/cache.test.ts`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P3
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none
- **Category**: security (privacy)
- **Planned at**: commit `f505b8a`, 2026-12-01

## Why this matters

The SPA caches account data in IndexedDB: dialogs, thread windows, comments, pinned and scheduled lists, profiles,
contacts and media. Only the **dialog snapshot** is checked against the signed-in account (`me.id`) before it paints.
Every other projection is read by `chatId` alone. The full purge only runs from the explicit **Log Out** button. If the
Telegram session is ended elsewhere (another device revokes it) and a different account signs in on this browser, account A's
cached profiles, contacts and thread windows can paint under account B for overlapping peer ids. The code's own comments
promise that "a second identity can never see the first one's cached pixels". The fix is one owner check at boot,
before any cached read.

## Current state

- `apps/web/src/cache/db.ts:51`: `export const OWNER_KEY = 'owner';`. Line 113: `export async function cacheGet<T>(store, key): Promise<CacheRecord<T> | null>`
  returns `null` when IndexedDB is unavailable.
- `apps/web/src/cache/settings.ts:99-113`:

```ts
/**
Names the account whose projections these are. A change purges the media
cache in the worker, so a second Access identity never sees the first one's
pixels.
*/
export function setCacheOwner(id: string | null): void {
  const previous = cacheOwner();
  if (id !== null) {
    const now = Date.now();
    void cachePut('meta', { key: OWNER_KEY, value: id, size: 0, savedAt: now, accessedAt: now });
  }
  postCacheConfig(current, id);
  if (previous !== null && id !== null && previous !== id) postCachePurge();
}
```

`cacheOwner()` (in `cache/sw-bridge.ts`) is a **module variable that starts as `null` on every page load**, so `previous` is
null at boot and the persisted `OWNER_KEY` is never compared.

- `apps/web/src/cache/store.ts:179`: `export async function purgeAll(): Promise<void>` clears every store (including `meta`) and
  tells the service worker to purge media.
- `apps/web/src/useShellBoot.ts:51-69`: the boot effect:

```ts
    void (async () => {
      const ownerId = initialMe?.id ?? null;
      if (initialMe) {
        setMe(initialMe);
        setCacheOwner(String(initialMe.id));
      }
      const target = currentRoute();
      …
      if (ownerId !== null) await hydrateDialogs(ownerId);
```

`initialMe` comes from the `/user/state` probe (server truth), and the boot later calls `setCacheOwner` again with `boot.me`.
Thread/profile/contacts reads happen **after** this effect, when the user opens something.

- Tests: `test/web/use-shell-boot.test.tsx` (boot ordering), `test/web/cache.test.ts` (imports `'fake-indexeddb/auto'`; IndexedDB store tests).

## Commands you will need

Run `source ~/.customrc` first.

| Purpose                   | Command                                                                                                                         | Expected |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | -------- |
| Tests                     | `NODE_ENV=test pnpm exec vitest run test/web/cache.test.ts test/web/use-shell-boot.test.tsx test/web/cache-read-paths.test.tsx` | pass     |
| Typecheck / lint / format | `pnpm run typecheck && pnpm run lint && pnpm run format:check`                                                                  | exit 0   |
| Dead code                 | `pnpm run check:dead-code`                                                                                                      | exit 0   |

## Scope

**In scope**: `apps/web/src/cache/settings.ts` (add one function), `apps/web/src/useShellBoot.ts`, `test/web/cache.test.ts`,
`test/web/use-shell-boot.test.tsx`.

**Out of scope**: per-record owner tagging in the IndexedDB schema (a bigger change; not needed once boot purges), the
service worker's own owner check in `apps/web/sw/media.ts` (already correct), and the logout flow.

## Git workflow

- Branch: `fix/web/cache-owner-check-at-boot`
- Commit: `FIX(web): Purge Another Account's Cache Before The First Paint`
- Do not push or open a PR unless instructed.

## Steps

### Step 1: `claimCacheOwner`

In `cache/settings.ts` add and export (it has one caller, `useShellBoot.ts`):

```ts
/**
Claims the cache for the account that just booted. A store written by a
different account is purged before anything paints from it: the dialog
snapshot checks its owner, but threads, profiles and contacts are keyed by
chat alone, and a session revoked elsewhere never runs the Log Out purge.
*/
export async function claimCacheOwner(id: string): Promise<void> {
  try {
    const stored = await cacheGet<string>('meta', OWNER_KEY);
    if (stored !== null && stored.value !== null && stored.value !== id) await purgeAll();
  } catch {
    // The cache is best-effort; an unreadable store paints nothing anyway.
  }
  setCacheOwner(id);
}
```

Import `cacheGet` from `./db` and `purgeAll` from `./store`. If importing `./store` from `./settings` creates an import
cycle (check whether `store.ts` imports `settings.ts`), put `claimCacheOwner` in `store.ts` instead, export it from the
`cache/index.ts` barrel if the other cache functions are exported that way, and note this in your report.

### Step 2: Use it at boot

In `useShellBoot.ts`, replace `setCacheOwner(String(initialMe.id));` inside `if (initialMe)` with
`await claimCacheOwner(String(initialMe.id));`. It must run **before** `hydrateDialogs`. Leave the later
`setCacheOwner(String(owner.id))` after `fetchBootstrap` as is.

**Verify**: `pnpm run typecheck` → exit 0.

### Step 3: Tests

- `test/web/cache.test.ts`: write a thread/profile record and an `OWNER_KEY` of `'1'`, call `claimCacheOwner('2')` → the record
  is gone and `OWNER_KEY` reads `'2'`. `claimCacheOwner('1')` with owner `'1'` → the record is kept.
- `test/web/use-shell-boot.test.tsx`: if the file mocks the cache modules, assert that `claimCacheOwner` was called before
  `hydrateDialogs`, using the call-order pattern of the existing tests (e.g. `'boots the chat list before the boot read lands'`).

**Verify**: `NODE_ENV=test pnpm exec vitest run test/web/cache.test.ts test/web/use-shell-boot.test.tsx test/web/cache-read-paths.test.tsx` → pass.

### Step 4: Gates

**Verify**: `pnpm run typecheck && pnpm run lint && pnpm run format:check && pnpm run check:dead-code` → exit 0.

## Done criteria

- [ ] `grep -n "claimCacheOwner" apps/web/src/useShellBoot.ts` matches, and it comes before `hydrateDialogs(` in the file
- [ ] New tests pass; Step 4 gates exit 0
- [ ] Only in-scope files changed (plus `cache/index.ts`/`store.ts` if the cycle case applied)
- [ ] `plans/README.md` row updated

## STOP conditions

- `initialMe` turns out to come from the cache rather than from `/user/state`. Then the check would compare the cache to itself; report it.
- `purgeAll()` also clears the device preferences that Settings → Storage keeps (it should not; AGENTS.md says they live in `localStorage`).
  If a test shows the preferences reset, report it.

## Maintenance notes

- New cached kinds are covered automatically, because the purge clears every store.
- If multi-account support is ever added, replace this with per-record owner keys.
