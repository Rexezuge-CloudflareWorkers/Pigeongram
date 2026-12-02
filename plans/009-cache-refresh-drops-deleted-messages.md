# Plan 009: A fresh bridge read removes cached messages that no longer exist

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat f505b8a..HEAD -- apps/web/src/thread-cache.ts apps/web/src/useThreadPaging.ts apps/web/src/useComments.ts apps/web/src/useScheduledMessages.ts apps/web/src/state/ test/web/thread-cache.test.ts test/web/state.test.ts test/web/use-scheduled-messages.test.tsx`
> Plan 004 moves `apps/web/src/state/index.ts` to `state/dialogs.ts` (with `index.ts` re-exporting it). That is expected.
> Any other mismatch with the excerpts below is a STOP condition.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: MED (the merges also protect live messages that arrive during a read)
- **Depends on**: plan 004 (only for the `state/` file location; it can also run before it if you adapt the path)
- **Category**: bug
- **Planned at**: commit `f505b8a`, 2026-12-01

## Why this matters

The SPA paints chats from an IndexedDB cache before the bridge answers. AGENTS.md: "The browser cache is a paint, never
an answer … The engine remains the truth." When the fresh read arrives, it is **merged by id** into the painted window
with `mergeMessages`, which never removes anything. A message deleted since the cache was written (by the peer, from
another device, or while no tab was open) is therefore kept, re-rendered, and written back to IndexedDB by the
debounced thread write. It reappears on every reopen until the cache expires. Account-level deletes (private chats and
basic groups) carry `chatId: null` in the update stream, so the live prune in `useShellCache.ts` can never catch them. The
fresh read is the only reliable correction. The same keep-everything merge exists for the older-page paint, the comments
paint and the scheduled-messages queue.

## Current state

- `apps/web/src/state/index.ts:122-127` (after plan 004: `state/dialogs.ts`):

```ts
/**
Merges message batches by id, oldest first (ids are monotonic per chat).
*/
export function mergeMessages(existing: MessageDto[], incoming: MessageDto[]): MessageDto[] {
  const byId = new Map<number, MessageDto>();
  for (const message of existing) byId.set(message.id, message);
  for (const message of incoming) byId.set(message.id, message);
  return [...byId.values()].sort((a, b) => a.id - b.id);
}
```

- `apps/web/src/thread-cache.ts:105-150`, `mergeCacheRefresh(current, fresh, dialog, openingReadInboxMaxId)`. `fresh` is the
  newest page (ascending ids) read without a cursor. The **overlap** branch (line ~140):

```ts
const messages = mergeMessages(current.messages, [...fresh]);
```

The non-overlap branch already drops the stale window (it keeps only `current.messages` with `id > freshNewest`). Leave it.

- `apps/web/src/useThreadPaging.ts` `loadOlder`: first paints a cached older page (`mergeMessages(current.messages, cached.messages)`, ~line 68),
  then fetches `fetchHistory(chat.id, { limit: PAGE_LIMIT, offsetId: oldest.id, … })` and folds
  `mergeMessages(current.messages, result.messages)` (~line 99). The fetched page covers ids **below** `oldestId`. When
  `result.messages.length < PAGE_LIMIT`, it is the start of history, so everything below `oldestId` is in it.
- `apps/web/src/useComments.ts` `applyComments` (~line 137): `comments: mergeMessages(open.comments, result.comments)` after a
  fresh comments read. `paintComments` (~line 108) is the cache paint. Leave that one as a merge.
- `apps/web/src/useScheduledMessages.ts` (~lines 145-152): the fresh read folds
  `mergeScheduledMessages(current.messages, result.messages)` and **writes it back to the cache**. `fetchScheduledMessages`
  returns the **whole** queue, so it is a full replacement, not a page. `mergeScheduledMessages` is in `apps/web/src/scheduled-state.ts:16`.
- Live messages and own sends: message ids are monotonic per chat, so a message that arrives after a read was served has an
  id **greater** than every id in that read. Pending (optimistic) sends are a separate layer (`outbox.ts`) and never enter
  `messages`. So "drop cached ids that fall inside the fresh page's id range but are absent from it" cannot drop a live
  message.
- Tests: `test/web/thread-cache.test.ts` (`thread()`, `message(id)` and `dialog()` helpers; see `'extends the cached range when the fresh page overlaps it'`, line 175),
  `test/web/state.test.ts` (pure folds), `test/web/use-scheduled-messages.test.tsx` (`'reads the queue on demand and folds a fresh read by id'`, line 58).

## Commands you will need

Run `source ~/.customrc` first.

| Purpose                   | Command                                                                                                                                                                                                                      | Expected |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| Tests                     | `NODE_ENV=test pnpm exec vitest run test/web/thread-cache.test.ts test/web/state.test.ts test/web/use-scheduled-messages.test.tsx test/web/thread-paging.test.ts test/web/use-comments-poll.test.ts test/web/pages.test.tsx` | pass     |
| Typecheck / lint / format | `pnpm run typecheck && pnpm run lint && pnpm run format:check`                                                                                                                                                               | exit 0   |
| God files (400-line cap)  | `pnpm run check:god-files`                                                                                                                                                                                                   | exit 0   |
| Coverage                  | `pnpm run test:coverage`                                                                                                                                                                                                     | exit 0   |

## Scope

**In scope**: `apps/web/src/state/dialogs.ts` (or `state/index.ts` if plan 004 has not run), `apps/web/src/thread-cache.ts`,
`apps/web/src/useThreadPaging.ts`, `apps/web/src/useComments.ts` (only `applyComments`), `apps/web/src/useScheduledMessages.ts`,
and tests in `test/web/state.test.ts`, `test/web/thread-cache.test.ts` and `test/web/use-scheduled-messages.test.tsx`.

**Out of scope**: `mergeMessages` itself (live folds rely on it, so do not change its behaviour), `useShellCache.ts`'s live prune,
the IndexedDB schema (`cache/*`), the engine, and the cache-paint merges (`paintComments`, the cached older-page paint). A paint
is allowed to be stale; the fresh read is what corrects it.

## Git workflow

- Branch: `fix/web/cache-refresh-drops-deleted`
- Commit: `FIX(web): Drop Cached Messages A Fresh Read No Longer Returns`
- Do not push or open a PR unless instructed.

## Steps

### Step 1: A pure range-replace helper

Next to `mergeMessages` add:

```ts
/**
Folds a fresh read over a window that may hold stale copies: every existing
message whose id falls inside `[from, to]` but is missing from the read is
gone on the server, so it is dropped; everything outside the range is kept.
Ids are monotonic per chat, so a live message that arrived after the read
sits above `to` and survives.
*/
export function replaceRange(existing: MessageDto[], fresh: readonly MessageDto[], from: number, to: number): MessageDto[] {
  const present = new Set(fresh.map((message) => message.id));
  const kept = existing.filter((message) => message.id < from || message.id > to || present.has(message.id));
  return mergeMessages(kept, [...fresh]);
}
```

Tests in `test/web/state.test.ts`: existing `[1..10]`, fresh `[3,4,6,7]` with range `3..7` → `[1,2,3,4,6,7,8,9,10]`. An empty fresh
list with range `5..4` (empty) → unchanged. A fresh copy replaces an existing one with the same id (edited text wins).

**Verify**: `NODE_ENV=test pnpm exec vitest run test/web/state.test.ts` → pass.

### Step 2: The thread refresh

In `mergeCacheRefresh`'s overlap branch, replace `mergeMessages(current.messages, [...fresh])` with
`replaceRange(current.messages, fresh, freshOldest, freshNewest)`. `freshOldest`/`freshNewest` are already computed above it.

Test in `test/web/thread-cache.test.ts`: `'drops a cached message the overlapping fresh page no longer has'`. Use a current
window of 1..20 and a fresh page of 15..25 without 17 → 17 is absent, 1..14 are kept, 18..25 are present.

**Verify**: `NODE_ENV=test pnpm exec vitest run test/web/thread-cache.test.ts` → pass (all old tests too).

### Step 3: Older pages

In `useThreadPaging.ts` `loadOlder`, replace the fetched-page fold `mergeMessages(current.messages, result.messages)` with:
`replaceRange(current.messages, result.messages, result.messages.length < PAGE_LIMIT ? Number.MIN_SAFE_INTEGER : (result.messages[0]?.id ?? oldestId), oldestId - 1)`.
If `result.messages` is empty and shorter than the limit, everything below `oldestId` is gone, which this expression handles.
Leave the cached-page paint as `mergeMessages`.

**Verify**: `NODE_ENV=test pnpm exec vitest run test/web/thread-paging.test.ts test/web/pages.test.tsx` → pass.

### Step 4: Comments

In `useComments.ts` `applyComments`, use `replaceRange(open.comments, result.comments, min, max)` when `result.comments`
is non-empty (with `min`/`max` the first and last ids after sorting ascending), and keep `mergeMessages` when it is empty.
Before relying on the order, check that comment ids are ascending in `result.comments`, as `mergeMessages`' sort implies.

**Verify**: `NODE_ENV=test pnpm exec vitest run test/web/use-comments-poll.test.ts test/web/use-comments-send.test.tsx test/web/pages.test.tsx` → pass.

### Step 5: Scheduled queue = replacement

In `useScheduledMessages.ts`, the fresh-read fold becomes: keep `current.messages` whose id is **greater than** the
largest id in `result.messages` (a `scheduled_new` echo that raced the read), and replace the rest with `result.messages`:

```ts
const newest = result.messages.reduce((max, message) => Math.max(max, message.id), 0);
const messages = mergeScheduledMessages(
  result.messages,
  current.messages.filter((message) => message.id > newest),
);
```

Test in `test/web/use-scheduled-messages.test.tsx`: paint a cached queue with ids `[5, 6]`, answer the fresh read with `[6]` →
the view holds only `[6]`, and the cache write (`writeScheduled`, already mocked in that file, or the IndexedDB fake) receives `[6]`.

**Verify**: `NODE_ENV=test pnpm exec vitest run test/web/use-scheduled-messages.test.tsx` → pass.

### Step 6: Gates

**Verify**: `pnpm run typecheck && pnpm run lint && pnpm run format:check && pnpm run check:god-files && pnpm run test:coverage` → exit 0.

## Done criteria

- [ ] `grep -n "replaceRange" apps/web/src/thread-cache.ts apps/web/src/useThreadPaging.ts apps/web/src/useComments.ts` → 3+ matches
- [ ] New tests in `state.test.ts`, `thread-cache.test.ts`, `use-scheduled-messages.test.tsx` pass
- [ ] All commands in Step 6 exit 0
- [ ] Only in-scope files changed
- [ ] `plans/README.md` row updated

## STOP conditions

- `check:god-files` fails because a file passes 400 lines (`useComments.ts` is 335 and `state/index.ts` is 313; both should fit). If one
  does not fit, report it and do not split files on your own.
- Any existing test that asserts a cached message _survives_ a fresh read that lacks it. Read its intent; if it encodes the
  old behaviour on purpose, report it.
- Comment or scheduled ids turn out not to be monotonic (e.g. a test fixture shows a later comment with a smaller id).

## Maintenance notes

- The invariant: **paints merge, reads replace their range**. Any new cached projection (pinned, search results) should follow it.
- Reviewers: check that `replaceRange` is never used for a _live_ event fold. A single live message is not a range read.
