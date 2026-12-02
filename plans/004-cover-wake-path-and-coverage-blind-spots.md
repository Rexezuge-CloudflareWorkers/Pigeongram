# Plan 004: The authorized wake is tested, and coverage measures the service worker, the Pages Functions and the chat-list reducer

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat f505b8a..HEAD -- test/session/lifecycle.test.ts vitest.config.mts apps/web/src/state/ packages/backend-services/src/session/lifecycle.ts`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P1 (it unblocks plans 007 and 011)
- **Effort**: M
- **Risk**: LOW (tests and coverage configuration only, plus one file rename)
- **Depends on**: none
- **Category**: tests
- **Planned at**: commit `f505b8a`, 2026-12-01

## Why this matters

The product exists to be "always online": a 5-minute alarm wakes the Durable Object, which connects, replays
`getDifference` and disconnects. That authorized wake path (`connect → catchUp → disconnect unless live or a call is up`)
and both early branches of `alarm()` are **never executed by any test**. Every wake test uses an unauthorized driver or
a failing connect. Separately, the coverage gate is blind in three places. `apps/web/src/state/index.ts` (313 lines, the
chat-list folds) is excluded because the kit excludes every `**/index.ts` as a barrel. `apps/web/sw/**` (the service
worker, including the rule that it never caches the account API) and `functions/**` are outside the kit's default
coverage `include`. Regressions there keep CI green. Plans 007 (lifecycle races) and 011 (service-worker media) change
exactly this code, so this safety net has to land first.

## Current state

- `packages/backend-services/src/session/lifecycle.ts` (`SessionLifecycle`):

```ts
// lifecycle.ts:129-138
  async alarm(): Promise<void> {
    if (this.host.login.running) {
      await this.arm(IDLE_RELEASE_MS);
      return;
    }
    if (this.host.state.getWebSockets().length > 0) {
      await this.ensureLive();
      return;
    }
    await this.runWake('alarm');
  }

// lifecycle.ts:143-166 (runWake, abridged)
    try {
      if (await this.host.driver.isAuthorized()) {
        await this.host.driver.connect();
        await this.host.driver.catchUp(CATCH_UP_TIMEOUT_MS);
        if (!this.live && !this.host.driver.hasActiveCall) await this.host.driver.disconnect();
      } else {
        log.info('wake.skipped', { reason: 'not_signed_in' });
      }
    } catch (failure) {
      ok = false;
      error = failure instanceof Error ? failure.message : String(failure);
      try { await this.host.driver.disconnect(); } catch { /* … */ }
    }
    // then: store.recordWake({reason, durationMs, updates, ok, error}); if (!this.live) arm(wakeIntervalMs); return store.counters();
```

`IDLE_RELEASE_MS` and `CATCH_UP_TIMEOUT_MS` are module constants in `lifecycle.ts`. Export one only if the test needs
its value **and** you add a matching use; prefer asserting relative to `Date.now()`.

- `test/session/lifecycle.test.ts` already has a `harness(options)` (lines 51-91) returning
  `{ lifecycle, driver, login, hub, alarms, waitUntil }`. `driver.isAuthorized` defaults to `true`, and `driver.hasActiveCall` is
  a mutable boolean. `state.getWebSockets` is hard-coded to `() => []`, and `store.recordWake` is a `vi.fn()` but is
  **not returned** from the harness. Existing describes: `'SessionLifecycle.stopLive'` (line 102) and
  `'SessionLifecycle wake cadence'` (line 186).
- `vitest.config.mts` calls the kit's `defineRepoVitestConfig({ …, coverageExclude: ['apps/web/src/main.tsx'], thresholds: {…} })`.
  The kit (`node_modules/@rexezuge/tooling/dist/vitest-repo.js`) supports these options:
  - `coverageInclude?: string[]`. The default is `["apps/api/src/**/*.ts","apps/background/src/**/*.ts","apps/web/src/**/*.{ts,tsx}","packages/**/src/**/*.ts"]`.
  - Its canonical exclude list includes `"**/index.ts"` and `"**/types.ts"`. `includeIndexBarrels: true` drops only the
    `**/index.ts` exclusion, for **every** barrel.
- `apps/web/src/state/` contains `deleted.ts index.ts pinned.ts polls.ts reactions.ts`. `index.ts` is real code (19
  exported folds such as `mergeMessages`, `applyUserStatus`), imported as `'./state'` / `'../state'` from ~21 files. The
  threshold block `'apps/web/src/state/**': 95/95/95/95` intends to gate it but cannot see it.
- `apps/web/sw/` contains `media.ts push.ts routes.ts sw.ts`. `functions/` contains `api/[[path]].ts` and `user/[[path]].ts`. Tests
  exist: `test/pwa/*.test.ts`, `test/functions.test.ts`.

## Commands you will need

Run `source ~/.customrc` first.

| Purpose                   | Command                                                             | Expected                                                             |
| ------------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Lifecycle tests           | `NODE_ENV=test pnpm exec vitest run test/session/lifecycle.test.ts` | pass                                                                 |
| Full suite + coverage     | `pnpm run test:coverage`                                            | all pass, thresholds met (~4 min). The text report prints per-file % |
| Typecheck / lint / format | `pnpm run typecheck && pnpm run lint && pnpm run format:check`      | exit 0                                                               |
| Dead code                 | `pnpm run check:dead-code`                                          | exit 0                                                               |

## Scope

**In scope**:

- `test/session/lifecycle.test.ts`
- `vitest.config.mts`
- `apps/web/src/state/index.ts` → move its content to `apps/web/src/state/dialogs.ts`, and leave `index.ts` as a one-line barrel

**Out of scope**: any change to `lifecycle.ts` behaviour (bugs there are plan 007; if a new test reveals a bug, record it
with `it.todo` or a skipped test plus a comment, do **not** fix it here), any import-site changes for `./state`
(the barrel keeps them working), the kit package itself, and lowering any existing threshold.

## Git workflow

- Branch: `test/session/wake-path-and-coverage-scope`
- Commits: `TEST(session): Cover The Authorized Wake And Alarm Branches`, then `TEST(repo): Measure The Service Worker, Functions And Chat-List Folds`
- Do not push or open a PR unless instructed.

## Steps

### Step 1: Make the harness able to drive alarms

In `test/session/lifecycle.test.ts`'s `harness()`:

- Add `HarnessOptions.sockets?: number` and make `state.getWebSockets` return `Array.from({ length: options.sockets ?? 0 }, () => ({}))`.
- Return `store` (the object holding `recordWake`) from the harness and add it to the `Harness` interface.

**Verify**: `NODE_ENV=test pnpm exec vitest run test/session/lifecycle.test.ts` → all existing tests still pass.

### Step 2: Add `describe('SessionLifecycle.runWake and alarm', …)`

Add these cases, each asserting call order with `mock.invocationCallOrder` or a shared `calls: string[]` pushed from the mocks:

1. **Authorized wake**: `await lifecycle.runWake('alarm')`. `connect`, then `catchUp`, then `disconnect`, each once.
   `store.recordWake` gets an object with `ok: true, error: null, reason: 'alarm'`, and an alarm is armed (`alarms.length > 0`).
2. **Active call keeps the connection**: `driver.hasActiveCall = true` → `disconnect` not called.
3. **Live keeps the connection**: `await lifecycle.ensureLive()` first (it connects), then `runWake('manual')` → `disconnect`
   not called during the wake.
4. **Catch-up throws**: `driver.catchUp.mockRejectedValueOnce(new Error('boom'))` → `disconnect` called, `recordWake` gets
   `ok: false, error: 'boom'`, and the promise resolves (it does not reject).
5. **Unauthorized**: `driver.isAuthorized.mockResolvedValue(false)` → `connect` not called, and `recordWake` gets `ok: true`.
6. **recordWake throws** (`store.recordWake.mockImplementation(() => { throw new Error('quota'); })`) → `runWake` still resolves.
7. **alarm() during login**: `login.running = true` → none of `connect`/`catchUp` called; an alarm is armed sooner than the
   300 s cadence (`alarms.at(-1)! - Date.now() < 300_000`).
8. **alarm() with sockets attached**: `harness({ sockets: 1 })` → `connect` called (via `ensureLive`), `lifecycle.isLive === true`,
   and `recordWake` not called.
9. **alarm() idle**: `harness()` → behaves like case 1 with `reason: 'alarm'`.

**Verify**: `NODE_ENV=test pnpm exec vitest run test/session/lifecycle.test.ts` → all pass, 9 new tests.

### Step 3: Make the chat-list folds visible to coverage

`git mv apps/web/src/state/index.ts apps/web/src/state/dialogs.ts`, then create `apps/web/src/state/index.ts` containing
exactly `export * from './dialogs';` (plus a 3-line `/** … */` explaining that it is a barrel so the folds are measured). Fix
relative imports _inside_ `dialogs.ts` if any break. They should not, because the file stays in the same directory.

**Verify**: `pnpm run typecheck` → exit 0; `pnpm run check:dead-code` → exit 0.

### Step 4: Widen the coverage include

In `vitest.config.mts`, add:

```ts
  coverageInclude: [
    'apps/api/src/**/*.ts',
    'apps/web/src/**/*.{ts,tsx}',
    'apps/web/sw/**/*.ts',
    'functions/**/*.ts',
    'packages/**/src/**/*.ts',
  ],
```

(This is the kit default plus the two new globs, minus `apps/background`, which does not exist here.) Update the
comment above `coverageExclude` so it no longer claims that the default include names the whole layout.

Run `pnpm run test:coverage`. If the global floor or the `apps/web/src/state/**` floor now fails:

- Read the per-file numbers for `apps/web/src/state/dialogs.ts`, `apps/web/sw/*.ts` and `functions/**`.
- **Do not lower any existing number.** Instead, add `perFile` entries for the newly measured files at their measured values
  (rounded **down** to an integer). For `state/dialogs.ts`, if it is below the 95/95 `state/**` group floor, add targeted tests to
  `test/web/state.test.ts` for the uncovered folds until the group floor holds. If that takes more than ~10 tests, STOP and report the numbers.
- `apps/web/sw/sw.ts` registers listeners at module top level and may be near 0%. Add it to `coverageExclude` with a comment
  ("registration glue; its rules live in routes.ts/media.ts/push.ts, which are measured") rather than lowering the global floor.

**Verify**: `pnpm run test:coverage` → exit 0.

### Step 5: Gates

**Verify**: `pnpm run typecheck && pnpm run lint && pnpm run format:check && pnpm run check:dead-code` → exit 0.

## Test plan

Step 2 lists nine new lifecycle cases. Steps 3-4 add no behaviour; their test is that `pnpm run test:coverage` reports
lines for `apps/web/src/state/dialogs.ts`, `apps/web/sw/routes.ts` and `functions/user/[[path]].ts`. Check with
`grep -c "SF:.*state/dialogs.ts\|SF:.*sw/routes.ts\|SF:.*functions/user" coverage/lcov.info` → 3.

## Done criteria

- [ ] `NODE_ENV=test pnpm exec vitest run test/session/lifecycle.test.ts` passes with the 9 new tests
- [ ] `pnpm run test:coverage` exits 0
- [ ] `grep -c "SF:.*state/dialogs.ts\|SF:.*sw/routes.ts\|SF:.*functions/user" coverage/lcov.info` prints `3`
- [ ] `git diff f505b8a -- vitest.config.mts | grep '^-' | grep -E '[0-9]{2}'` shows no lowered threshold numbers
- [ ] typecheck, lint, format:check, check:dead-code exit 0
- [ ] `plans/README.md` row updated

## STOP conditions

- A new lifecycle test fails because the code really behaves differently from the case described (e.g. the active-call case
  still disconnects). Do not "fix" `lifecycle.ts`. Mark the test `it.fails(...)` with a comment naming the behaviour and report it;
  plan 007 owns lifecycle fixes.
- `includeIndexBarrels`/`coverageInclude` are not accepted by the installed kit version (a type error in `vitest.config.mts`).
- Raising `state/dialogs.ts` to the group floor needs more than ~10 new tests.

## Maintenance notes

- Any new top-level directory with runtime code (e.g. a second service worker) must be added to `coverageInclude`.
- Future barrels named `index.ts` that hold logic will again be invisible to coverage. Keep logic out of `index.ts`.
