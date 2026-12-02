# Plan 014: The docs and comments say what the code does

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat f505b8a..HEAD -- AGENTS.md docs/SESSION_ENGINE.md docs/agents/contracts-todo.md .dev.vars.example packages/backend-runtime/src/env.d.ts apps/api/wrangler.template.jsonc apps/api/src/endpoints/contractRoutes.ts`
> Plan 006 edits one AGENTS.md sentence (the min-peer bullet). That is expected. For every edit below, find the quoted text
> first; if it is not there, skip that edit and list it in your report.

## Status

- **Priority**: P3
- **Effort**: S
- **Risk**: LOW (comments and docs only; no code behaviour changes)
- **Depends on**: none (run last to avoid conflicts with plan 006's AGENTS.md edit)
- **Category**: docs
- **Planned at**: commit `f505b8a`, 2026-12-01

## Why this matters

AGENTS.md (also symlinked as `CLAUDE.md`) is the index agents read before changing code, and several of its statements are
now false. The worst is a security comment. `.dev.vars.example` and `env.d.ts` say the Access dev bypass is honoured while
`ENVIRONMENT` "is not production", which is the deny-list shape AGENTS.md explicitly forbids. Someone "fixing" the code to
match that comment would make the bypass fail-open on any staging environment. Other drift sends readers to files that do
not exist, or describes a media alignment rule the code deliberately replaced.

## Current state and edits

Every item below gives the file, the text that is there now, and what the text should say instead.
Keep each file's line-wrapping (~120 columns in AGENTS.md and docs; the comment style of the source file elsewhere).

1. **`.dev.vars.example` (~lines 16-18)**: today: _"The bypass is honored only while ENVIRONMENT is not "production"; in a real
   deployment it fails closed."_ The truth is in `apps/api/src/app/access.ts:18`: an allow-list
   `['development', 'dev', 'local', 'test']`. Rewrite it to say the bypass is honoured only while `ENVIRONMENT` is one of
   `development`, `dev`, `local` or `test`, that any other value (or none) answers `503 access_config`, and that the rule is in
   `apps/api/src/app/access.ts`.
2. **`packages/backend-runtime/src/env.d.ts` (~lines 31-36, the `ACCESS_DEV_BYPASS` JSDoc)**: today: _"Honored only when
   `ENVIRONMENT` is not `production`; enabling it in production makes `/user/*` fail closed."_ Use the same allow-list wording.
   In the `ACCESS_DEV_EMAIL` JSDoc (~line 39-41), replace _"enabled outside production"_ with _"honoured (see the allow-list above)"_.
3. **AGENTS.md, storage bullet (~line 372)**: `` `session/mtproto/sqlite.ts` `` → `` `packages/provider-clients/src/mtproto/sqlite.ts` ``.
   Confirm it exists with `ls packages/provider-clients/src/mtproto/sqlite.ts`.
4. **AGENTS.md, media-ranges bullet (~lines 529-536)** and **`docs/SESSION_ENGINE.md` (~lines 167-168)**: both say the offset is
   "1 MB-block-aligned". The code (`packages/backend-services/src/session/media-window.ts:1-20, 59-67`) aligns to **the part size
   mtcute will use for that file (128/256/512/1024 KB, all divisors of 1 MB)**, so a part can never straddle a 1 MB block. Read
   that file's header comment, then rewrite both passages to say "aligned to the chosen part size, which divides 1 MB, so no part
   straddles a 1 MB block (`LIMIT_INVALID`)". Keep the existing explanation of why mtcute's `limit` is never used.
5. **AGENTS.md, "Where this is going" (~lines 619-621)**: the list of bridge media routes omits `GET /user/sticker`. Add it
   after `GET /user/avatar`. **Do not touch the `telegram-tt` fork item.** Whether that plan is still alive is an owner decision
   (see `plans/README.md`).
6. **AGENTS.md, the `docs/` layout bullet (~lines 152-157)**: add `CACHE.md` (the browser-cache runbook, which AGENTS.md cites
   elsewhere) with one clause, e.g. "`CACHE.md`: the IndexedDB projections, their preferences and the purge rules."
   Confirm it exists with `ls docs/CACHE.md`.
7. **`apps/api/wrangler.template.jsonc` (lines 3-4)**: _"(see scripts/prepare-wrangler-config.ts)"_ names a deleted script. Replace it with
   _"(by `pnpm exec rexezuge prepare-wrangler`)"_. Confirm the script is gone: `ls scripts/prepare-wrangler-config.ts` → no such file.
8. **`docs/agents/contracts-todo.md` (line 7)**: _"That is 10 of the bridge's 19 `/user` paths plus health."_ Count the
   `/user` paths registered by contracts: run `grep -n "path:" packages/contracts/src/*.ts` and count the `/user` entries. Write the true
   number, and mention that `GET /user/login` is a raw redirect route (`apps/api/src/endpoints/rawRoutes.ts`) and not a contract.
   If your count differs from 9, use your count and note it in the report.
9. **`apps/api/src/endpoints/contractRoutes.ts` (~lines 13-15)**: _"The engine remains the authority on the values (a phone
   number's shape, a push endpoint's host)"_. The engine (`packages/backend-services/src/session/push-spec.ts:48-57`) only
   requires https, no credentials, no localhost or IP literal, and no fragment. It does not allowlist push-service hosts.
   Change "a push endpoint's host" to "a push endpoint's scheme and host form".

## Commands you will need

Run `source ~/.customrc` first.

| Purpose                                           | Command                                                         | Expected |
| ------------------------------------------------- | --------------------------------------------------------------- | -------- |
| Format                                            | `pnpm run format:check`                                         | exit 0   |
| Typecheck (the edits touch two TS comment blocks) | `pnpm run typecheck`                                            | exit 0   |
| Lint                                              | `pnpm run lint`                                                 | exit 0   |
| Path taxonomy test                                | `NODE_ENV=test pnpm exec vitest run test/path-taxonomy.test.ts` | pass     |

## Scope

**In scope**: exactly the seven files named in the drift check.
**Out of scope**: any code change; the `telegram-tt` roadmap item; restructuring AGENTS.md; adding new docs files.

## Git workflow

- Branch: `docs/repo/fix-drift`
- Commit: `DOCS(repo): Correct Drifted Paths, Bypass Wording And Media Alignment`
- Do not push or open a PR unless instructed.

## Steps

### Step 1: Apply edits 1–9

Do them in order. After each one, re-read the surrounding paragraph to check that it still reads as one sentence flow.

**Verify after all**: `pnpm run format:check && pnpm run typecheck && pnpm run lint` → exit 0.

### Step 2: Grep checks

- `grep -n "is not \"production\"\|is not \`production\`\|outside production" .dev.vars.example packages/backend-runtime/src/env.d.ts` → no matches
- `grep -n "session/mtproto/sqlite.ts" AGENTS.md` → no matches
- `grep -n "1 MB-block-aligned" AGENTS.md docs/SESSION_ENGINE.md` → no matches
- `grep -n "prepare-wrangler-config" apps/api/wrangler.template.jsonc` → no matches
- `grep -n "GET /user/sticker" AGENTS.md` → at least one match in "Where this is going"

## Done criteria

- [ ] All Step 2 greps give the expected results
- [ ] `pnpm run format:check`, `pnpm run typecheck`, `pnpm run lint` exit 0
- [ ] `git diff --stat` touches only the seven in-scope files
- [ ] `plans/README.md` row updated

## STOP conditions

- `apps/api/src/app/access.ts` no longer uses an allow-list (if the code changed, the comment fix is wrong).
- `media-window.ts` no longer aligns to the part size (then the old docs may be right again).

## Maintenance notes

- Consider a follow-up test, modelled on `test/path-taxonomy.test.ts`, that checks every backticked repo path in AGENTS.md and
  `docs/*.md` exists. It would have caught items 3 and 7. That is out of scope here, so propose it rather than add it.
