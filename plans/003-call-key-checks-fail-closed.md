# Plan 003: The call key exchange fails closed on a missing commitment or fingerprint

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat f505b8a..HEAD -- apps/web/src/calls/ test/web/calls.test.ts test/web/call-orchestrator.test.ts`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P2
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none
- **Category**: security
- **Planned at**: commit `f505b8a`, 2026-12-01

## Why this matters

Voice calls do a Diffie-Hellman exchange **in the browser** so that the server (Cloudflare and Telegram) can never hold
the key (AGENTS.md: "A call's key exchange runs in the page, never in the worker"). Two checks make that true against a
hostile relay: the callee checks that the caller's `g_a` hashes to the commitment `g_a_hash` sent earlier, and it checks
the key fingerprint. Today both checks are skipped **silently** when the value is absent (`if (options.commitment)`). The
peer-value range check also lacks the safety margin Telegram documents: `2^{2048-64} < g_a < p - 2^{2048-64}`.
After this change the callee refuses to derive a key without both values, and out-of-margin values are refused.

## Current state

- `apps/web/src/calls/exchange.ts:14-41` defines `KeyOptions` with `commitment?: Uint8Array | null` and
  `expectedFingerprint?: string | null`. Lines 54-66:

```ts
export async function establishKey(options: KeyOptions): Promise<EstablishedKey> {
  if (options.commitment) {
    const hash = await sha256(options.peerValue);
    if (!sameBytes(hash, options.commitment)) {
      throw new Error("The Peer's Key Exchange Value Does Not Match Its Commitment");
    }
  }
  const key = await deriveSharedKey(options.config, options.secret, options.peerValue);
  const fingerprint = await keyFingerprint(key);
  if (options.expectedFingerprint && options.expectedFingerprint !== fingerprint) {
    throw new Error('The Key Fingerprint Does Not Match');
  }
  return { key, fingerprint };
}
```

- `apps/web/src/calls/orchestrator.ts` has two callers:
  - Caller side, `#onAccepted` (~line 328): `establishKey({ config, secret, peerValue })`. The caller has no commitment
    to check, and it _produces_ the fingerprint, so this call legitimately passes neither.
  - Callee side (~lines 362-370): `establishKey({ config, secret, peerValue, commitment: current.gAHash, expectedFingerprint: call.keyFingerprint })`,
    where `current.gAHash` was set at line 283 as `call.gAHash ? fromBase64(call.gAHash) : null`.
- `apps/web/src/calls/dh.ts:204-222`, `checkPeerValue(config, value)`. Its first check is
  `if (v <= 1n || v >= p - 1n) throw new Error("The Peer's Diffie-Hellman Value Is Out Of Range");`, followed by subgroup checks.
  `deriveSharedKey` (line 242) calls `checkPeerValue` first. `createDhKeyPair` (line 229) makes this side's value.
- **Copy rule (important):** every `throw new Error('…')` in `apps/web/src/calls/` must map to a translated sentence in
  `apps/web/src/calls/failure-copy.ts`. `test/web/hardcoded-copy.test.ts` fails on an unmapped one, and a new key would
  need entries in all 12 locale catalogues. **Reuse the existing messages** instead:
  `"The Peer's Key Exchange Value Does Not Match Its Commitment"`, `'The Key Fingerprint Does Not Match'`,
  `"The Peer's Diffie-Hellman Value Is Out Of Range"`. Do not invent new error strings.
- Tests: `test/web/calls.test.ts` `describe('the key exchange guards')` (line 315). Line 335 asserts
  `checkPeerValue(config, bigIntToBytes(11n, 256))` throws `'Wrong Subgroup'`. With the margin check, `11` becomes
  **Out Of Range** instead, so that assertion needs a value inside the margin but in the wrong subgroup (see Step 3).
  Lines 350-375 exercise `establishKey` with and without commitment/fingerprint. `safePrime()` is a test helper in the
  same file that returns a real 2048-bit safe prime.

## Commands you will need

Run `source ~/.customrc` first.

| Purpose                   | Command                                                                                                                          | Expected                      |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| Call tests                | `NODE_ENV=test pnpm exec vitest run test/web/calls.test.ts test/web/call-orchestrator.test.ts test/web/call-controller.test.tsx` | all pass                      |
| Copy gate                 | `NODE_ENV=test pnpm exec vitest run test/web/hardcoded-copy.test.ts`                                                             | pass                          |
| Typecheck / lint / format | `pnpm run typecheck && pnpm run lint && pnpm run format:check`                                                                   | exit 0                        |
| Locales                   | `pnpm run validate:locales`                                                                                                      | exit 0 (should be unaffected) |

## Scope

**In scope**: `apps/web/src/calls/exchange.ts`, `apps/web/src/calls/dh.ts`, `apps/web/src/calls/orchestrator.ts`,
`test/web/calls.test.ts`, `test/web/call-orchestrator.test.ts`.

**Out of scope**: the packet envelope (`crypto.ts`), the fingerprint byte-order question (an open Milestone 4 item in
`docs/SESSION_ENGINE.md`, so do not change how the fingerprint is computed), the engine's `call-*.ts`, and the locale files.

## Git workflow

- Branch: `fix/web/call-key-checks-fail-closed`
- Commit: `FIX(calls): Refuse A Key Exchange Without Its Commitment Or Fingerprint`
- Do not push or open a PR unless instructed.

## Steps

### Step 1: Split the options by role

In `exchange.ts`, make the role explicit so a missing value cannot be mistaken for "not applicable":

```ts
type KeyOptions =
  | { role: 'caller'; config: DhConfig; secret: bigint; peerValue: Uint8Array }
  | {
      role: 'callee';
      config: DhConfig;
      secret: bigint;
      peerValue: Uint8Array;
      commitment: Uint8Array | null;
      expectedFingerprint: string | null;
    };
```

In `establishKey`, for `role === 'callee'`: if `commitment === null` (or empty), throw the existing commitment message.
Otherwise compare as today. After deriving, if `expectedFingerprint === null` or it differs, throw the existing
fingerprint message. For `role === 'caller'`, skip both checks, as today. Keep the existing JSDoc on each field, adapted.

Update the two call sites in `orchestrator.ts` to pass `role: 'caller'` and `role: 'callee'`. Turn the callee's
optional fields into `?? null`.

**Verify**: `pnpm run typecheck` → exit 0.

### Step 2: The safety margin

In `dh.ts` `checkPeerValue`, after the existing `v <= 1n || v >= p - 1n` check, add:

```ts
// Telegram's documented bound: both 2^{2048-64} < v and v < p - 2^{2048-64}.
const margin = 1n << 1984n;
if (v <= margin || v >= p - margin) throw new Error("The Peer's Diffie-Hellman Value Is Out Of Range");
```

In `createDhKeyPair`, apply the same bound to this side's own public value: if it falls outside, throw the same
message. The probability is about 2^-64; do not add a retry loop. The cleanest way is to factor a private
`checkRange(p, v)` helper used by both, and not export it.

**Verify**: `pnpm run typecheck` → exit 0.

### Step 3: Tests

In `test/web/calls.test.ts`:

1. Fix the subgroup assertion at line ~335. Find a wrong-subgroup value inside the margin: start at
   `v = (1n << 1984n) + 1n` and increment until `modPow(v, (p - 1n) / 2n, p) !== 1n` (with `g = 2` on a safe prime, the
   quadratic non-residues are the wrong subgroup). Assert that it throws `'Wrong Subgroup'`.
2. Add: `checkPeerValue(config, bigIntToBytes(2n, 256))` throws `'Out Of Range'` (below the margin), and
   `p - 2n` (as 256 bytes) throws `'Out Of Range'`.
3. Update the existing `establishKey` cases (lines ~350-375) to pass `role`. Add callee cases:
   `commitment: null` rejects with `'Does Not Match Its Commitment'`, and `expectedFingerprint: null` (with a correct
   commitment `await sha256(callee.value)`) rejects with `'The Key Fingerprint Does Not Match'`.
4. In `test/web/call-orchestrator.test.ts`, if an incoming-call fixture omits `gAHash` or `keyFingerprint` and expects
   success, add the values. If a test asserted that a call without them succeeds, change it to expect the failure
   path, and note this in your report.

**Verify**: `NODE_ENV=test pnpm exec vitest run test/web/calls.test.ts test/web/call-orchestrator.test.ts test/web/call-controller.test.tsx test/web/hardcoded-copy.test.ts` → all pass.

### Step 4: Gates

**Verify**: `pnpm run typecheck && pnpm run lint && pnpm run format:check && pnpm run validate:locales` → exit 0.

## Test plan

Covered in Step 3: margin low/high, the wrong subgroup inside the margin, and the callee missing its commitment or
fingerprint. The caller path stays unchanged (existing tests).

## Done criteria

- [ ] `grep -n "if (options.commitment)" apps/web/src/calls/exchange.ts` returns nothing
- [ ] `grep -n "1984n" apps/web/src/calls/dh.ts` returns a match
- [ ] `grep -c "throw new Error" apps/web/src/calls/dh.ts apps/web/src/calls/exchange.ts` shows no new distinct messages (diff the message strings against the planned-at version)
- [ ] All commands in Step 4 and the test command in Step 3 exit 0
- [ ] `git status` shows only in-scope files
- [ ] `plans/README.md` row updated

## STOP conditions

- The incoming `CallDto` (`packages/shared/src/call-types.ts`) does not carry `keyFingerprint` on the update where the
  callee derives the key (i.e. the callee legitimately never has it). Then report this instead of requiring it.
- Any test that runs a real two-instance call flow fails after Step 1 in a way that suggests one side never receives
  `gAHash`. Report the update sequence you observed.
- `hardcoded-copy.test.ts` demands a new mapping. That means a new string slipped in; go back and reuse an existing message.

## Maintenance notes

- Milestone 4 (interop with Telegram's own clients) may change the fingerprint byte order. Keep the fingerprint
  comparison in one place (`establishKey`) so that change has a single site.
- Reviewers: check that the caller path did not gain a commitment check (the caller has nothing to check against).
