# Plan 005: Log Out revokes the Telegram session even after a failed wake dropped the client

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat f505b8a..HEAD -- packages/backend-services/src/session/driver.ts test/session/driver.test.ts`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P1
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none (execute before plan 007, which also edits `driver.ts`)
- **Category**: bug / security
- **Planned at**: commit `f505b8a`, 2026-12-01

## Why this matters

`TelegramDriver.disconnect()` drops its mtcute bundle (`#bundle = null`) when a connection never established update
state, which is what a failed wake or catch-up leaves behind. `TelegramDriver.logout()` returns immediately when
`#bundle` is null. So after a failed wake, "Log Out" never calls `client.logOut()`, yet the engine answers `{ ok: true }`
and clears `me`. The auth key stays in the Durable Object's SQLite, and the next `isAuthorized()` rebuilds the bundle from
storage and reports the account as **still signed in**. The user believes they signed out, but the account stays
reachable through the bridge. The album ledger and call/sticker registries of the old session are also kept.

## Current state

- `packages/backend-services/src/session/driver.ts`:

```ts
// driver.ts:101-125 — #ensure() lazily builds the bundle (createBundle(env, storage)) and wires onRawUpdate.

// driver.ts:165-169
  async isAuthorized(): Promise<boolean> {
    const { base } = this.#ensure();
    await base.prepare();
    return (await base.storage.self.fetch()) !== null;
  }

// driver.ts:247-262 (disconnect)
  async disconnect(): Promise<void> {
    const bundle = this.#bundle;
    if (!bundle) return;
    await bundle.base.stopUpdatesLoop();
    await bundle.base.disconnect();
    if (bundle.base.destroyed || bundle.base.updates?.pts !== undefined) {
      return;
    }
    this.#bundle = null;
    try { await bundle.base.destroy(); } catch { /* best effort */ }
  }

// driver.ts:369-393 (logout)
  async logout(): Promise<void> {
    const bundle = this.#bundle;
    if (!bundle) return;
    this.#bundle = null;
    try {
      await bundle.client.logOut();
    } finally {
      this.#albums.clear();
      this.#calls.clear();
      this.#stickers.clear();
      this.#mediaTargets.clear();
      this.#activeCall = false;
      try { await bundle.base.destroy(); } catch { /* … */ }
    }
  }
```

- `packages/backend-services/src/session/engine.ts:274-293`, `logout()`, calls `await this.driver.logout()` and then clears `me` and
  re-arms. Do not change it.
- `test/session/driver.test.ts`: `fakeBundle(options)` (line 100) returns `{ driver, createBundle, base, client, … }`.
  `createBundle` returns the **same** `base`/`client` on every call. `fakeBundle({ authorized: true })` makes
  `base.storage.self.fetch` resolve `{ id: 1 }`, and `fakeBundle({ pts: undefined })` (the default) makes `disconnect()` drop the
  bundle. Existing tests at lines ~400-422:
  - `'signs out on the server, clears the account state and drops the bundle'`
  - `'does nothing when signing out an unused driver'`, which asserts `createBundle` is **not** called. This test pins
    the buggy shortcut and must change (Step 2).

## Commands you will need

Run `source ~/.customrc` first.

| Purpose                                    | Command                                                                                      | Expected |
| ------------------------------------------ | -------------------------------------------------------------------------------------------- | -------- |
| Driver tests                               | `NODE_ENV=test pnpm exec vitest run test/session/driver.test.ts test/session/engine.test.ts` | pass     |
| Typecheck / lint / format                  | `pnpm run typecheck && pnpm run lint && pnpm run format:check`                               | exit 0   |
| Coverage (driver has a 95% per-area floor) | `pnpm run test:coverage`                                                                     | exit 0   |

## Scope

**In scope**: `packages/backend-services/src/session/driver.ts` (only `logout()`), `test/session/driver.test.ts`.

**Out of scope**: `engine.ts`, `lifecycle.ts`, `disconnect()`'s bundle-dropping rule (documented as necessary in its JSDoc,
because mtcute's updates loop otherwise retries forever), and `#activeCall` semantics (plan 007).

## Git workflow

- Branch: `fix/session/logout-after-dropped-client`
- Commit: `FIX(session): Revoke The Stored Session When Logging Out A Dropped Client`
- Do not push or open a PR unless instructed.

## Steps

### Step 1: Failing test

In `test/session/driver.test.ts` add:

```ts
it('signs out a session that a failed wake left only in storage', async () => {
  const harness = fakeBundle({ authorized: true });
  await harness.driver.connect();
  await harness.driver.disconnect(); // pts undefined → the bundle is dropped
  await harness.driver.logout();
  expect(harness.client.logOut).toHaveBeenCalledTimes(1);
});
```

**Verify**: `NODE_ENV=test pnpm exec vitest run test/session/driver.test.ts` → this new test FAILS (`logOut` called 0 times).

### Step 2: Rebuild the client when storage still holds a session

Rewrite `logout()`:

```ts
  /**
  Signs out on the server, then drops this driver's client entirely.

  A client a failed wake dropped is rebuilt from storage first: the auth key
  is still there, and returning early would leave the account signed in
  while the engine reports a logout.
  */
  async logout(): Promise<void> {
    const hadBundle = this.#bundle !== null;
    const signedIn = hadBundle || (await this.isAuthorized());
    const bundle = this.#bundle;
    this.#bundle = null;
    try {
      if (signedIn && bundle) await bundle.client.logOut();
    } finally {
      // (keep the existing clearing + destroy block, guarded by `if (bundle)` for destroy)
    }
  }
```

The clearing of `#albums`, `#calls`, `#stickers`, `#mediaTargets` and `#activeCall` must run on **every** path, including when
nothing was signed in. Keep the existing comments in the `finally`.

Then update `'does nothing when signing out an unused driver'`: rename it to `'does not call Telegram when no session is stored'`
and assert `harness.client.logOut` was **not** called. Drop the `createBundle` not-called assertion, because building the
bundle to read storage is now expected.

**Verify**: `NODE_ENV=test pnpm exec vitest run test/session/driver.test.ts test/session/engine.test.ts` → all pass.

### Step 3: Gates

**Verify**: `pnpm run typecheck && pnpm run lint && pnpm run format:check` → exit 0. Then `pnpm run test:coverage` → exit 0,
which means the `driver.ts` 95/88/95/95 floor still holds.

## Test plan

- New: logout after a dropped bundle with a stored session calls `logOut` once.
- Changed: no stored session → no `logOut`.
- Existing: the normal signed-in logout still calls `logOut` and `destroy` once each, and `hasActiveCall` becomes false.

## Done criteria

- [ ] The new test exists and passes; `grep -n "if (!bundle) return;" packages/backend-services/src/session/driver.ts` no longer matches inside `logout`
- [ ] `pnpm run test:coverage` exits 0
- [ ] typecheck, lint, format:check exit 0
- [ ] Only the two in-scope files changed
- [ ] `plans/README.md` row updated

## STOP conditions

- `driver.ts` `logout`/`disconnect` differ from the excerpts.
- `isAuthorized()` throws in the engine's logout tests (e.g. a config error). In that case logout would now fail where it used
  to "succeed". Report it and do not wrap it in a silent catch.
- `engine.test.ts` has a test asserting that logout succeeds with no bundle and no storage. Read it, and report it if its intent conflicts.

## Maintenance notes

- mtcute's `logOut()` performs a network call. If it throws (offline), the engine's logout throws too, which is the
  honest answer. Do not swallow it.
- If `disconnect()`'s drop rule changes, revisit this method: the invariant is "logout must act on the stored session,
  not on the in-memory client".
