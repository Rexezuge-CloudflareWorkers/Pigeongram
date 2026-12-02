# Plan 007: The live session survives a quick reconnect, a second call and a failed manual wake

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat f505b8a..HEAD -- packages/backend-services/src/session/lifecycle.ts packages/backend-services/src/session/driver.ts packages/backend-services/src/session/socket-hub.ts test/session/lifecycle.test.ts test/session/driver.test.ts test/session/socket-hub.test.ts`
> Plans 004, 005 and 006 are expected to have changed some of these files. Compare only the excerpts below; a mismatch _in
> the excerpted code_ is a STOP condition.

## Status

- **Priority**: P2
- **Effort**: S–M
- **Risk**: MED (the lifecycle is delicate; the tests from plan 004 are the safety net)
- **Depends on**: plan 004 (the wake/alarm tests), plan 005 and plan 006 (same files; run after them)
- **Category**: bug
- **Planned at**: commit `f505b8a`, 2026-12-01

## Why this matters

There are four small defects in how the Durable Object holds the Telegram connection:

1. **`#stopLive` can disconnect under a tab that just reconnected.** It sets `live = false`, then awaits the live task, the
   catch-up (up to 2 s) and more. A `hello` arriving during those awaits starts a new live session (`live = true`, connect),
   and then the stale `#stopLive` calls `driver.disconnect()` underneath it. The tab silently gets no live updates until the
   next alarm (up to 300 s).
2. **`#activeCall` is one boolean overwritten by any call update.** A second incoming call that gets discarded while the
   first is up flips it to `false`. The next socket drop then disconnects mid-call, which is exactly what AGENTS.md says
   must not happen ("A call pins the live session").
3. **A failed manual wake always disconnects**, even while live or during a call.
4. **A `call_signaling` socket frame is not type-checked.** `data: null` throws a `TypeError` out of `webSocketMessage`.

## Current state

- `packages/backend-services/src/session/lifecycle.ts`:

```ts
// lifecycle.ts:191-196
  async ensureLive(): Promise<void> {
    this.liveTask ??= this.startLive().finally(() => { this.liveTask = null; });
    return this.liveTask;
  }

// lifecycle.ts:313-347 (#stopLive)
  async #stopLive(): Promise<void> {
    this.live = false;
    const pending = this.liveTask;
    if (pending) { try { await pending; } catch { /* … */ } }
    const catchUp = this.catchUpTask;
    this.catchUpTask = null;
    if (catchUp) await settleWithin(catchUp, STOP_CATCH_UP_TIMEOUT_MS);
    if (this.host.driver.hasActiveCall) {
      await this.arm(this.host.config.wakeIntervalMs);
      return;
    }
    if (!this.host.login.running) {
      try { await this.host.driver.disconnect(); } catch { /* … */ }
    }
    await this.arm(this.host.config.wakeIntervalMs);
  }

// lifecycle.ts:159-166 (runWake's catch)
    } catch (failure) {
      ok = false;
      error = failure instanceof Error ? failure.message : String(failure);
      try {
        await this.host.driver.disconnect();
      } catch { /* … */ }
    }
```

`startLive` (line 242) sets `this.live = true` first. Note the mirror guard already present at line ~254:
`if (!this.live) { if (!this.host.login.running) await this.host.driver.disconnect(); return; }`.
`this.host.state.getWebSockets()` lists attached sockets (hibernation API).

- `packages/backend-services/src/session/driver.ts`:

```ts
// driver.ts:72
  #activeCall = false;
// driver.ts:86-88
  get hasActiveCall(): boolean { return this.#activeCall; }
// driver.ts:115-120 (inside #ensure's onRawUpdate listener)
      if (mapped?.type === 'call') {
        this.#activeCall = mapped.call.state !== 'empty' && mapped.call.state !== 'discarded';
      }
// logout(): `this.#activeCall = false;` in its finally
```

`CallState` (`packages/shared/src/call-types.ts:29`) is `'empty' | 'waiting' | 'requested' | 'accepted' | 'active' | 'discarded'`.
A `CallDto` has an `id: string` (decimal 64-bit).

- `packages/backend-services/src/session/socket-hub.ts:91-99`:

```ts
    if (typeof parsed !== 'object' || parsed === null) return;
    const frame = parsed as ClientSocketMessage;
    if (frame.type === 'ping') { … }
    if (frame.type === 'call_signaling') {
      this.relaySignaling(frame.callId, frame.data);
      return;
    }
```

`relaySignaling(callId: string, data: string)` calls `decodeBase64(data)`, which reads `data.length`.

- Tests: `test/session/lifecycle.test.ts` (`harness()`; after plan 004 it supports `sockets` and returns `store`),
  `test/session/driver.test.ts` (`fakeBundle`, and `rawListeners` to inject raw updates; see the `requested()` helper used in the
  logout test), `test/session/socket-hub.test.ts` (`'ignores an empty, malformed or oversized signalling packet'`, ~line 92).

## Commands you will need

Run `source ~/.customrc` first.

| Purpose                   | Command                                                                                                                                                     | Expected |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| Tests                     | `NODE_ENV=test pnpm exec vitest run test/session/lifecycle.test.ts test/session/driver.test.ts test/session/socket-hub.test.ts test/session/engine.test.ts` | pass     |
| Typecheck / lint / format | `pnpm run typecheck && pnpm run lint && pnpm run format:check`                                                                                              | exit 0   |
| Coverage                  | `pnpm run test:coverage`                                                                                                                                    | exit 0   |

## Scope

**In scope**: `lifecycle.ts`, `driver.ts` (only `#activeCall` and its uses), `socket-hub.ts` (only the frame check), and the three test files.

**Out of scope**: `engine.ts`, the wake cadence/arming logic, the catch-up timeout values, and the call registry.

## Git workflow

- Branch: `fix/session/lifecycle-races`
- One commit per defect, e.g. `FIX(session): Keep A Reconnected Live Session When A Stale Stop Finishes`
- Do not push or open a PR unless instructed.

## Steps

### Step 1: Stale stop must not disconnect a re-established session

Failing test first (`lifecycle.test.ts`): use `harness()`, and make `driver.catchUp` return a promise you resolve manually.
`await lifecycle.ensureLive()`, start `const stopping = lifecycle.stopLive()` (do not await), then
`await lifecycle.ensureLive()` (it sees `liveTask === null` and goes live again), then resolve the catch-up and
`await stopping`. Expect `driver.disconnect` **not** called and `lifecycle.isLive === true`.

Fix: in `#stopLive`, immediately before the `hasActiveCall` check, add:

```ts
// A socket that said hello while this stop was awaiting started a new
// live session; tearing the connection down now would strand it.
if (this.live || this.liveTask !== null) return;
```

Keep `arm()` behaviour: when returning early because a new live session exists, that session arms its own cadence, so
an early `return` is fine.

**Verify**: the lifecycle test file passes, including all the `stopLive` tests from before.

### Step 2: Track active calls by id

In `driver.ts`, replace `#activeCall = false` with `#activeCalls = new Set<string>()`. In the listener:
`if (state is 'empty' or 'discarded') delete(mapped.call.id) else add(mapped.call.id)`. `hasActiveCall` returns `this.#activeCalls.size > 0`,
and `logout()` calls `this.#activeCalls.clear()`.

Test (`driver.test.ts`): inject a non-terminal update for call `'1'`, a non-terminal update for call `'2'`, then a
`discarded` update for call `'2'` → `hasActiveCall === true`. Then discard `'1'` → `false`. Build the raw updates with the
same helpers the existing call tests use (search the file for `requested()`). If there is no `discarded` helper, add one beside it.

**Verify**: `NODE_ENV=test pnpm exec vitest run test/session/driver.test.ts` → pass.

### Step 3: A failed wake leaves a live/call connection alone

In `runWake`'s `catch`, guard the disconnect: `if (!this.live && !this.host.driver.hasActiveCall) { try { await …disconnect(); } catch {} }`.
Test: `ensureLive()`, then `driver.catchUp.mockRejectedValueOnce(new Error('boom'))`, `await runWake('manual')` → `disconnect`
not called, and the wake recorded `ok: false`.

**Verify**: lifecycle tests pass.

### Step 4: Validate the signalling frame

In `socket-hub.ts`, change the branch to:
`if (frame.type === 'call_signaling') { if (typeof frame.callId === 'string' && typeof frame.data === 'string') this.relaySignaling(frame.callId, frame.data); return; }`.
Test: extend `'ignores an empty, malformed or oversized signalling packet'` with frames `{ type: 'call_signaling', callId: '9', data: null }`
and `{ type: 'call_signaling', callId: 9, data: 'AAAA' }`. Both must resolve without throwing and without relaying.

**Verify**: `NODE_ENV=test pnpm exec vitest run test/session/socket-hub.test.ts` → pass.

### Step 5: Gates

**Verify**: `pnpm run typecheck && pnpm run lint && pnpm run format:check && pnpm run test:coverage` → exit 0.

## Done criteria

- [ ] Four new or extended tests, all passing
- [ ] `grep -n "#activeCall " packages/backend-services/src/session/driver.ts` returns nothing (replaced by `#activeCalls`)
- [ ] `pnpm run test:coverage` exits 0
- [ ] Only in-scope files changed
- [ ] `plans/README.md` row updated

## STOP conditions

- Plan 004's wake/alarm tests are not present in `test/session/lifecycle.test.ts`. Do plan 004 first.
- After Step 1, any pre-existing `stopLive` test fails (in particular `'is idempotent when close and error both report the last socket'`
  or `'does not wait for a replay past the bounded grace'`). Do not adjust those tests; report it.
- The raw call update does not carry the call id in `mapped.call.id`. Report the actual shape.

## Maintenance notes

- The invariant after this plan: only `#stopLive` and a failed _idle_ wake may disconnect, and each re-checks `live`, the
  live task and active calls immediately before doing so. Any new teardown path must do the same.
- A call that never receives a terminal update keeps `#activeCalls` non-empty until logout or eviction. That was already
  true of the boolean; a TTL could be a follow-up if wakes are observed staying connected.
