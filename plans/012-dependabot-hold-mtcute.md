# Plan 012: Dependabot never bumps the pinned mtcute packages

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat f505b8a..HEAD -- .github/dependabot.yml`
> If the file changed since this plan was written, compare the excerpt below; on a mismatch, STOP.

## Status

- **Priority**: P2
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none
- **Category**: migration / deps
- **Planned at**: commit `f505b8a`, 2026-12-01

## Why this matters

The engine works around an mtcute bug (a "min" peer in the in-memory cache makes valid chats fail with
`PEER_ID_INVALID`). AGENTS.md documents it against `@mtcute/core@0.32.8`'s internals and says: "Do not try to solve this by
upgrading mtcute." The failure only appears with a real Telegram account, so unit tests cannot catch a regression. Dependabot
runs weekly for npm, and CI has a Dependabot **auto-merge** job (`docs/DEPLOYMENT.md`). A routine bump to `@mtcute/*`
could merge on green tests and break chats in production. mtcute upgrades must be deliberate, human-run migrations.

## Current state

- `.github/dependabot.yml` (whole `ignore` block today):

```yaml
# `typescript` stays on 6.x until typescript-eslint supports the TS 7 API
# (it declares a peer range of >=4.8.4 <6.1.0; see typescript-eslint#10940).
ignore:
  - dependency-name: 'typescript'
    update-types: ['version-update:semver-major']
```

- Exact pins today: `packages/backend-services/package.json` (`@mtcute/core` 0.32.8), `packages/provider-clients/package.json`
  (`@mtcute/core`, `@mtcute/wasm` 0.32.8), `test/package.json` (`@mtcute/core` 0.32.8).

## Commands you will need

| Purpose                      | Command                                             | Expected                                                   |
| ---------------------------- | --------------------------------------------------- | ---------------------------------------------------------- |
| YAML parses and is formatted | `pnpm exec prettier --check .github/dependabot.yml` | exit 0 (Prettier parses the YAML; a syntax error fails it) |
| Format                       | `pnpm run format:check`                             | exit 0                                                     |

Run `source ~/.customrc` first.

## Scope

**In scope**: `.github/dependabot.yml`.
**Out of scope**: the package manifests, the pnpm catalog, and any mtcute upgrade.

## Git workflow

- Branch: `chore/deps/hold-mtcute`
- Commit: `CHORE(deps): Hold mtcute Out Of Dependabot Updates`
- Do not push or open a PR unless instructed.

## Steps

### Step 1: Add the ignore rule

Append to the `ignore:` list, with a comment in the file's style. The snippet below is shown unindented; in the real
file, indent the comment lines and the `- dependency-name` item to the same column as the existing
`- dependency-name: 'typescript'` entry (6 spaces):

```yaml
# mtcute is pinned: the engine's min-peer workaround (session/peers.ts) is
# written against 0.32.8's peer cache, and a regression only shows with a
# real account. Upgrade it by hand, per AGENTS.md.
- dependency-name: '@mtcute/*'
```

**Verify**: `pnpm exec prettier --check .github/dependabot.yml` → exit 0; `pnpm run format:check` → exit 0.

## Done criteria

- [ ] `grep -n "@mtcute/\*" .github/dependabot.yml` matches
- [ ] Format check passes; only `.github/dependabot.yml` changed
- [ ] `plans/README.md` row updated

## STOP conditions

- `dependabot.yml` already ignores mtcute, or has been restructured into several `updates` entries. In that case add the rule
  to every npm entry and report it.

## Maintenance notes

- When someone does upgrade mtcute, re-verify `session/peers.ts` against the new `highlevel/storage/service/peers.js` and
  update the version named in AGENTS.md. Remove this ignore only if the min-peer workaround is gone.
