# Plan 006: A peer-rejected upload heals the peer and fails cleanly instead of re-reading a spent body

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat f505b8a..HEAD -- packages/backend-services/src/session/peers.ts packages/backend-services/src/session/driver.ts test/session/peers.test.ts test/session/driver.test.ts AGENTS.md`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P2
- **Effort**: S
- **Risk**: LOW
- **Depends on**: plan 005 (same file `driver.ts`; run sequentially to avoid conflicts)
- **Category**: bug
- **Planned at**: commit `f505b8a`, 2026-12-01

## Why this matters

mtcute's in-memory peer cache can hand out a "min" access hash, which makes Telegram reject a valid chat with
`PEER_ID_INVALID`/`CHANNEL_INVALID`/`USER_ID_INVALID`. `session/peers.ts` `withPeerRetry` repairs the cache and **re-runs
the same closure once**. That works for reads, but uploads are wrapped too. An upload's closure consumes the request
body (`ReadableStream`, up to 100 MB) _before_ `messages.sendMedia` is rejected, because mtcute uploads first and sends
second. On retry, the single-file path re-reads an exhausted stream (an empty or truncated upload), and the album path calls
`getReader()` on a locked stream, which throws a `TypeError` that surfaces as an opaque `500 internal` and hides the
real mapped error.

The fix keeps the heal and drops the retry for uploads: heal the cache, then rethrow the original Telegram error. The
SPA's outbox already shows a failed send as a "Not sent" bubble with **Retry**. A retry reuses the same `randomId`, and
the cache is healed by then, so the second attempt succeeds.

## Current state

- `packages/backend-services/src/session/peers.ts:148-169`:

```ts
/**
Runs a peer-addressed call and retries it once when Telegram rejects the
input peer it carried, after refreshing that peer.
…
*/
export async function withPeerRetry<T>(client: TelegramClient, peerIds: readonly number[], run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (peerIds.length === 0 || !isPeerRejected(error)) throw error;
    const healed = await Promise.all(peerIds.map(async (peerId) => refreshPeer(client, peerId)));
    const via = healed.includes('cache')
      ? 'cache'
      : healed.includes('resolve')
        ? 'resolve'
        : healed.includes('dialogs')
          ? 'dialogs'
          : 'none';
    log.warn('peer.refreshed', { peerIds: peerIds.join(','), error: rpcErrorText(error), via });
    return run();
  }
}
```

(The real code formats the `via` ternary across lines.) `isPeerRejected`, `refreshPeer` and `PeerHeal` are exported from the same file.

- `packages/backend-services/src/session/driver.ts:359-367`:

```ts
  async sendUpload(spec: UploadSpec, body: ReadableStream<Uint8Array>, signal?: AbortSignal): Promise<MessageDto> {
    const { client } = this.#ensure();
    return withPeerRetry(client, [spec.chatId], () => sendUploadedMedia(client, spec, body, signal));
  }

  async sendUploadGroup(spec: UploadGroupSpec, body: ReadableStream<Uint8Array>, signal?: AbortSignal): Promise<MessageDto[]> {
    const { client } = this.#ensure();
    return withPeerRetry(client, [spec.chatId], () => sendUploadedMediaGroup(client, spec, body, signal));
  }
```

- The error mapping already turns a peer rejection into `404 not_found` at the HTTP boundary (`session/rpc-errors.ts`), so a
  rethrown error reaches the SPA as a mapped failure.
- AGENTS.md, in the bullet starting "**A min peer in mtcute's cache turns a valid chat into `PEER_ID_INVALID`.**", says
  `withPeerRetry` wraps "(the batch's per-call dispatch, `driver.rpc`, media streams, avatar reads, uploads) and retries **once**".
  That sentence must be updated.
- Tests: `test/session/peers.test.ts` covers `withPeerRetry`. `test/session/driver.test.ts` mocks `../session/upload` with
  `vi.hoisted` (`upload.sendUploadedMedia`, `upload.sendUploadedMediaGroup`). See `'retries an avatar read once when Telegram rejects the peer'`
  (~line 389) for the pattern of an error with `{ text: 'CHANNEL_INVALID' }`.

## Commands you will need

Run `source ~/.customrc` first.

| Purpose                   | Command                                                                                                                 | Expected |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------- | -------- |
| Tests                     | `NODE_ENV=test pnpm exec vitest run test/session/peers.test.ts test/session/driver.test.ts test/session/upload.test.ts` | pass     |
| Typecheck / lint / format | `pnpm run typecheck && pnpm run lint && pnpm run format:check`                                                          | exit 0   |
| Coverage                  | `pnpm run test:coverage`                                                                                                | exit 0   |

## Scope

**In scope**: `packages/backend-services/src/session/peers.ts`, `packages/backend-services/src/session/driver.ts` (the two
upload methods only), `test/session/peers.test.ts`, `test/session/driver.test.ts`, and AGENTS.md (that one sentence).

**Out of scope**: `session/upload.ts`, the SPA outbox, and every other `withPeerRetry` call site (reads are safe to retry).

## Git workflow

- Branch: `fix/session/upload-peer-heal-no-retry`
- Commit: `FIX(session): Heal A Rejected Upload Peer Without Re-Reading The Body`
- Do not push or open a PR unless instructed.

## Steps

### Step 1: Factor the heal and add `withPeerHeal`

In `peers.ts`, extract the heal-and-log part of the `catch` into a private `async function healPeers(client, peerIds, error): Promise<void>`.
It runs `refreshPeer` for each id, computes `via`, and logs `peer.refreshed`. Add a `retried: true|false` field to the log
fields. Then:

```ts
/**
Runs a peer-addressed call that cannot be replayed — an upload consumes its
request body — and heals the peer when Telegram rejects it, then rethrows.
The client's own retry (the outbox's Retry, which reuses the random id) is
what sends it again, over the healed cache.
*/
export async function withPeerHeal<T>(client: TelegramClient, peerIds: readonly number[], run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (peerIds.length > 0 && isPeerRejected(error)) await healPeers(client, peerIds, error, false);
    throw error;
  }
}
```

`withPeerRetry` keeps its behaviour and calls `healPeers(…, true)` before `return run();`.

**Verify**: `NODE_ENV=test pnpm exec vitest run test/session/peers.test.ts` → existing tests pass. If a test asserts the exact
`peer.refreshed` field set, extend it with `retried: true`.

### Step 2: Use it for uploads

In `driver.ts`, switch `sendUpload` and `sendUploadGroup` from `withPeerRetry` to `withPeerHeal`. Update the import.

**Verify**: `pnpm run typecheck` → exit 0.

### Step 3: Tests

- `test/session/peers.test.ts`: `withPeerHeal` with a run that rejects once with a peer error. Assert that `run` is called
  **once**, that the rejection is the original error, and that the heal ran (e.g. the fake client's
  `storage.peers.getCompleteById` or `resolvePeer` was called; follow the existing `withPeerRetry` test's fake). A non-peer error →
  rethrown without healing.
- `test/session/driver.test.ts`: `upload.sendUploadedMedia.mockRejectedValueOnce(Object.assign(new Error('Telegram API error 400: PEER_ID_INVALID'), { text: 'PEER_ID_INVALID' }))`
  → `driver.sendUpload(...)` rejects with that error, and `upload.sendUploadedMedia` was called **once**. Do the same for
  `sendUploadGroup`. Your fake client needs whatever `refreshPeer` touches. Copy the avatar-retry test's setup.

**Verify**: `NODE_ENV=test pnpm exec vitest run test/session/peers.test.ts test/session/driver.test.ts test/session/upload.test.ts` → pass.

### Step 4: Update AGENTS.md

In the min-peer bullet, change the parenthesised list so it reads that `withPeerRetry` wraps "the batch's per-call
dispatch, `driver.rpc`, media streams and avatar reads". Add one sentence: "Uploads use `withPeerHeal`: their body cannot be
replayed, so the peer is healed and the refusal returned, and the outbox's Retry (same `randomId`) sends again."
Keep the file's line-wrapping style (~120 columns).

**Verify**: `pnpm run format:check` → exit 0.

### Step 5: Gates

**Verify**: `pnpm run typecheck && pnpm run lint && pnpm run test:coverage` → exit 0.

## Done criteria

- [ ] `grep -n "withPeerRetry" packages/backend-services/src/session/driver.ts` shows no match on the two upload methods; `grep -n "withPeerHeal" …/driver.ts` shows two
- [ ] New tests pass; `pnpm run test:coverage` exits 0
- [ ] AGENTS.md mentions `withPeerHeal`
- [ ] Only in-scope files changed
- [ ] `plans/README.md` row updated

## STOP conditions

- `driver.ts`'s upload methods or `withPeerRetry` differ from the excerpts.
- You find evidence that mtcute 0.32.8 rejects the peer _before_ reading the upload stream (e.g. `sendMedia` resolves the
  peer first and throws before `_normalizeInputMedia`). Then the retry might be safe. Report this before changing anything. To check,
  open `node_modules/.pnpm/@mtcute+core@0.32.8*/node_modules/@mtcute/core/highlevel/methods/messages/send-media.js`
  and read the order of the upload and the `messages.sendMedia` call.

## Maintenance notes

- Any future write whose input is a stream (or otherwise non-replayable) must use `withPeerHeal`, not `withPeerRetry`.
- Reviewers: check that the rethrown error is the _original_ Telegram error, so `rpcErrorToEngineError` maps it to `404`.
