# Plan 008: The album-ledger reconciliation runs once per sign-in per folder, even when the write budget is spent

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat f505b8a..HEAD -- packages/backend-services/src/session/unread-albums.ts packages/backend-services/src/session/rpc-dialogs.ts test/session/unread-albums.test.ts`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P2
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none
- **Category**: perf / bug
- **Planned at**: commit `f505b8a`, 2026-12-01

## Why this matters

Telegram counts each album member as an unread message, so the engine keeps an "album ledger" in the Durable Object's
SQLite and subtracts the surplus. After a fresh sign-in, the first `getDialogs` reconciles the ledger by reading the unread
range of every chat with unread messages (one `getHistory`, limit 100, per chat). This is meant to happen **once per sign-in**, and an
SQLite marker row records that it has happened. There are two defects:

1. **Budget exhaustion turns "once" into "every list load".** The ledger's writes are best-effort: once the Free plan's
   100k rows/day budget is gone, `markReconciled()`'s write is swallowed, `isReconciled()` stays false, and **every** chat-list
   load fans out to up to ~100 Telegram history reads. On exactly the day the budget is spent, the engine also burns CPU (the
   10 ms limit) and Telegram round trips.
2. **The archive is never reconciled.** The marker is global, and the main list (`archived: 'exclude'`) is read first, so by
   the time the archive (`archived: 'only'`) is read the marker says "done". Archived chats keep album-inflated badges.

## Current state

- `packages/backend-services/src/session/unread-albums.ts`:

```ts
// :37
const RECONCILED_KEY = 'albums_reconciled';

// :54-59 constructor (DDL is best-effort through write())
// :64-72
  private write(query: string, ...bindings: unknown[]): void {
    try { this.storage.exec(query, ...bindings); }
    catch (error) { if (this.warned) return; this.warned = true; log.warn('albums.ledger_write_failed', { error }); }
  }

// :136-154
  isReconciled(): boolean {
    const row = this.storage.exec('select value from engine_unread_state where key = ?', RECONCILED_KEY).toArray()[0];
    return row !== undefined;
  }
  markReconciled(): void {
    this.write('insert or replace into engine_unread_state (key, value) values (?, ?)', RECONCILED_KEY, '1');
  }
  clear(): void {
    this.write('delete from engine_unread_albums');
    this.write('delete from engine_unread_state where key = ?', RECONCILED_KEY);
  }

// :201-206
export async function reconcileUnreadAlbums(client: TelegramClient, dialogs: readonly Dialog[], ledger: UnreadAlbumLedger): Promise<void> {
  if (ledger.isReconciled()) return;
  const unread = dialogs.filter((dialog) => dialog.unreadCount > 0);
  await Promise.all(unread.map((dialog) => reconcileChat(client, dialog, ledger)));
  ledger.markReconciled();
}
```

- `packages/backend-services/src/session/rpc-dialogs.ts:169-179`: `collectDialogs(client, limit, albums, archived: boolean)`
  iterates `client.iterDialogs({ limit, archived: archived ? 'only' : 'exclude' })` and then calls
  `await reconcileUnreadAlbums(client, dialogs, albums);`.
- Project rule (AGENTS.md): "Never add a write to a read path". This plan adds **no** new writes. It adds one marker key per
  folder, written exactly where the existing one is written (the documented one-time reconcile).
- Back-compat: deployed Durable Objects already have the `albums_reconciled` row. Keep that exact key for the main folder so
  they do not re-reconcile on deploy.
- Tests: `test/session/unread-albums.test.ts`. The helpers `ledger()` (line 39), `dialog(overrides)` (line 87) and `fakeClient(messages)`
  return `{ client, reads }`. See `describe('the reconciliation')` at line 241 for the pattern.

## Commands you will need

Run `source ~/.customrc` first.

| Purpose                                          | Command                                                                                                  | Expected |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------- | -------- |
| Tests                                            | `NODE_ENV=test pnpm exec vitest run test/session/unread-albums.test.ts test/session/rpc-dialogs.test.ts` | pass     |
| Typecheck / lint / format                        | `pnpm run typecheck && pnpm run lint && pnpm run format:check`                                           | exit 0   |
| Coverage (`rpc-dialogs.ts` has a per-file floor) | `pnpm run test:coverage`                                                                                 | exit 0   |

## Scope

**In scope**: `unread-albums.ts`, `rpc-dialogs.ts` (only the `reconcileUnreadAlbums` call), `test/session/unread-albums.test.ts`.

**Out of scope**: the per-chat `pruneRead` deletes in `collectDialogs` (a separate, documented trade-off), `RECONCILE_LIMIT`,
the SPA, and the DDL-guard inconsistency in other tables.

## Git workflow

- Branch: `fix/session/album-ledger-reconcile-per-folder`
- Commit: `FIX(session): Reconcile The Album Ledger Once Per Folder Even Without Write Budget`
- Do not push or open a PR unless instructed.

## Steps

### Step 1: Failing tests

In `describe('the reconciliation')`:

1. `'does not fan out again when the marker write is refused'`: build a ledger over a storage wrapper whose `exec` throws for
   any statement starting with `insert or replace into engine_unread_state` but delegates otherwise. (Wrap
   `createNodeSqlStorage(openNodeDatabase())` and keep the same `exec` signature; reuse the shape the ledger expects.) Call
   `reconcileUnreadAlbums(client, [dialog()], albums, 'main')` twice → `reads` has length 1.
2. `'reconciles the archive separately from the main list'`: call with `'main'` and then with `'archive'` (with an archived dialog
   whose peer id is 2) → `reads` has length 2. A second `'archive'` call → still 2.
3. `'keeps the existing marker key for the main list'`: after a `'main'` reconcile, `storage.exec("select value from engine_unread_state where key = 'albums_reconciled'")` returns one row.
4. `'clear() forgets both folders'`: reconcile both, `clear()`, and reconcile both again → 4 reads in total.

**Verify**: these fail (signature mismatch or wrong counts).

### Step 2: Per-folder marker with an in-memory twin

In `unread-albums.ts`:

- `export type LedgerFolder = 'main' | 'archive';` (it is used by `rpc-dialogs.ts`, so the export is justified).
- `const reconciledKey = (folder: LedgerFolder) => (folder === 'main' ? 'albums_reconciled' : 'albums_reconciled:archive');`
- Add `private readonly reconciledHere = new Set<LedgerFolder>();` with a JSDoc: the in-memory twin of the marker, so a
  refused marker write cannot cause a second fan-out within this object's lifetime.
- `isReconciled(folder)`: `this.reconciledHere.has(folder) || <row exists for reconciledKey(folder)>`.
- `markReconciled(folder)`: `this.reconciledHere.add(folder);` then the existing write with `reconciledKey(folder)`.
- `clear()`: `this.reconciledHere.clear();` and delete **both** keys (one statement: `delete from engine_unread_state where key in (?, ?)`).
- `reconcileUnreadAlbums(client, dialogs, ledger, folder: LedgerFolder)` passes `folder` through.

Update the existing tests to pass `'main'` where they call `isReconciled`, `markReconciled` or `reconcileUnreadAlbums`.

### Step 3: Wire the folder

In `rpc-dialogs.ts` `collectDialogs`: `await reconcileUnreadAlbums(client, dialogs, albums, archived ? 'archive' : 'main');`.

**Verify**: `NODE_ENV=test pnpm exec vitest run test/session/unread-albums.test.ts test/session/rpc-dialogs.test.ts` → pass.

### Step 4: Gates

**Verify**: `pnpm run typecheck && pnpm run lint && pnpm run format:check && pnpm run test:coverage` → exit 0.

## Done criteria

- [ ] The four new tests pass
- [ ] `grep -n "'albums_reconciled'" packages/backend-services/src/session/unread-albums.ts` still matches (back-compat key kept)
- [ ] `pnpm run test:coverage` exits 0
- [ ] Only in-scope files changed
- [ ] `plans/README.md` row updated

## STOP conditions

- `reconcileUnreadAlbums` or `isReconciled` has other callers besides `rpc-dialogs.ts` and the tests (`grep -rn "reconcileUnreadAlbums\|isReconciled" packages apps`). Report them before changing the signature.
- The ledger's `storage` type cannot be wrapped in a test without touching `provider-clients`. Report it rather than editing that package.

## Maintenance notes

- AGENTS.md's album-ledger bullet says the reconcile happens "once per sign-in". This plan makes that true per folder. If you
  add more folders (Telegram chat folders are a different concept; the peer folder id is only 0 or 1), extend `LedgerFolder`.
