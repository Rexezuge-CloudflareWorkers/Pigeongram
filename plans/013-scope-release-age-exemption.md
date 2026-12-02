# Plan 013: pnpm's release-age wait applies to every package except the in-house kit

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat f505b8a..HEAD -- pnpm-workspace.yaml .npmrc`
> If either file changed since this plan was written, compare the excerpts; on a mismatch, STOP.

## Status

- **Priority**: P3
- **Effort**: S
- **Risk**: LOW (worst case: a third-party bump waits a day)
- **Depends on**: none
- **Category**: deps / security
- **Planned at**: commit `f505b8a`, 2026-12-01

## Why this matters

pnpm 11 refuses to install a version published less than 24 hours ago (`minimumReleaseAge`). That is its default defence
against a freshly published, compromised package. This repo sets it to `0` for **every** package, but its own comment
says the only goal is to install a just-published `@rexezuge/*` kit release the same day. Dependabot PRs auto-merge, so
the repo currently has no waiting period at all. Exempting only the kit keeps the convenience and restores the defence.
`.npmrc`'s `minimum-release-age=0` is dead configuration (the comment in `pnpm-workspace.yaml` says pnpm 11 ignores it).

## Current state

- `pnpm-workspace.yaml` (lines 17-21):

```yaml
# pnpm 11 reads settings from this file, not `.npmrc`, so a
# `minimum-release-age` carried there does nothing and pnpm's 24-hour default
# applies instead — which blocks installing a just-published `@rexezuge/tooling`
# release the day it lands.
minimumReleaseAge: 0
```

The same file has `blockExoticSubdeps: false` (needed for the `@telegram/widget-sandbox` git dependency) and a `catalog:` of `@rexezuge/*` at 1.23.0.

- `.npmrc` contains exactly one line: `minimum-release-age=0`.
- pnpm version is pinned by `packageManager: pnpm@11.2.2` in `package.json` and run through Volta.

## Commands you will need

Run `source ~/.customrc` first.

| Purpose                               | Command                                    | Expected                                                                            |
| ------------------------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------- |
| Setting recognised                    | `pnpm config get minimumReleaseAgeExclude` | prints the list (not `undefined`)                                                   |
| Lockfile still satisfiable, no writes | `pnpm install --frozen-lockfile --offline` | exit 0. Run this **inside a disposable worktree**, because it writes `node_modules` |
| Format                                | `pnpm run format:check`                    | exit 0                                                                              |

## Scope

**In scope**: `pnpm-workspace.yaml`, `.npmrc` (delete the file if that line is its only content).
**Out of scope**: `blockExoticSubdeps` (record it in Maintenance notes only), the catalog versions, and Dependabot config.

## Git workflow

- Branch: `chore/deps/scope-release-age-exemption`
- Commit: `CHORE(deps): Exempt Only The Kit From pnpm's Release-Age Wait`
- Do not push or open a PR unless instructed.

## Steps

### Step 1: Confirm the setting exists in this pnpm

Run `pnpm help install 2>/dev/null | grep -i "release-age"`. Also check pnpm's documentation for
`minimumReleaseAgeExclude` (added in pnpm 10.16). If pnpm 11.2.2 does not recognise it, STOP.

### Step 2: Edit the workspace settings

Replace the block above with:

```yaml
# pnpm's 24-hour release-age wait is its defence against a freshly published,
# compromised version. The kit is our own and its releases must install the
# day they land, so only `@rexezuge/*` is exempt. pnpm 11 reads this file, not
# `.npmrc`.
minimumReleaseAge: 1440
minimumReleaseAgeExclude:
  - '@rexezuge/*'
```

(1440 minutes = pnpm's default. Stating it explicitly documents the intent.) Delete `.npmrc` if `minimum-release-age=0` is its only
line. Otherwise remove only that line.

**Verify**: `pnpm config get minimumReleaseAgeExclude` → lists `@rexezuge/*`. `pnpm run format:check` → exit 0.

### Step 3: Install still works

In a disposable worktree (`git worktree add /tmp/rel-age HEAD && cd /tmp/rel-age`), with this change applied, run
`pnpm install --frozen-lockfile`. It must exit 0, which shows that no currently locked version is younger than 24 hours.
Then remove the worktree.

## Done criteria

- [ ] `grep -n "minimumReleaseAge: 0" pnpm-workspace.yaml` returns nothing
- [ ] `grep -n "minimumReleaseAgeExclude" pnpm-workspace.yaml` matches
- [ ] `.npmrc` no longer carries `minimum-release-age`
- [ ] The frozen install in Step 3 exits 0
- [ ] `plans/README.md` row updated

## STOP conditions

- pnpm 11.2.2 does not support `minimumReleaseAgeExclude` (unknown-setting warning, or `config get` prints `undefined`).
- The frozen install fails with a release-age error for a non-kit package. Report the package and its publish time; do not exempt it ad hoc.
- `.npmrc` contains other settings (e.g. a registry token). Remove only the one line, and never print or copy other values.

## Maintenance notes

- `blockExoticSubdeps: false` is also workspace-wide, though only the widget-sandbox git dependency needs it. Revisit it if
  pnpm adds a per-package form.
- If CI uses a different pnpm version than 11.2.2, confirm that it honours the exclude list.
