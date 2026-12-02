# Plan 001: `/user/login?next=` can never redirect off-site

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat f505b8a..HEAD -- apps/api/src/endpoints/login.ts test/worker.test.ts`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P1
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none
- **Category**: security
- **Planned at**: commit `f505b8a`, 2026-12-01

## Why this matters

`GET /user/login` is where Cloudflare Access sends the browser after sign-in. It redirects to a
same-origin path given in `next`, so a bookmarked chat survives the Access round trip. The guard
only checks the _raw_ `next` for a leading `//`, but WHATWG URL normalization can _produce_ a
leading `//` from an input that does not start with one: `next=/.//evil.example` and
`next=/a/..//evil.example` both resolve to pathname `//evil.example`. The handler returns that
pathname, and the browser treats `Location: //evil.example` as a protocol-relative URL to
another host. A phishing link on the deployment's trusted hostname would land the user on an
attacker's page right after a real Access login. AGENTS.md promises a "validated same-origin
`next`".

Reproduce the parser behaviour (read-only, prints `//evil.example` twice):

```bash
node -e 'for (const n of ["/.//evil.example","/a/..//evil.example"]) console.log(new URL(n,"https://h.example").pathname)'
```

## Current state

- `apps/api/src/endpoints/login.ts` — the whole handler (29 lines):

```ts
// apps/api/src/endpoints/login.ts:11-29
export function loginHandler(c: ApiContext): Response {
  return c.redirect(safeReturnPath(c.req.raw));
}

function safeReturnPath(request: Request): string {
  const next = new URL(request.url).searchParams.get('next');
  if (next === null || !next.startsWith('/') || next.startsWith('//') || next.includes('\\') || /[\r\n]/.test(next)) {
    return '/';
  }
  const origin = new URL(request.url).origin;
  let target: URL;
  try {
    target = new URL(next, origin);
  } catch {
    return '/';
  }
  if (target.origin !== origin || target.pathname === '/user/login' || target.pathname.startsWith('/user/login/')) return '/';
  return `${target.pathname}${target.search}${target.hash}`;
}
```

- `test/worker.test.ts` — the worker's integration-style tests. The relevant helper and cases:

```ts
// test/worker.test.ts:59-64
async function loginRedirect(next: string | null): Promise<string | null> {
  const query = next === null ? '' : `?next=${encodeURIComponent(next)}`;
  const response = await signedIn(`/user/login${query}`, configured());
  expect(response.status).toBe(302);
  return response.headers.get('location');
}

// test/worker.test.ts:164-169
it('never redirects off-origin or back into the entry point', async () => {
  const rejected = ['https://evil.example', '//evil.example', String.raw`/\evil.example`, '/\r\nX-Test: 1', '/user/login'];
  for (const next of rejected) {
    await expect(loginRedirect(next)).resolves.toBe('/');
  }
});
```

Conventions: JSDoc-style block comments (`/** … */` with no leading `*` on each line) explain the
_why_. Keep the function private, because AGENTS.md says "No speculative exports".

## Commands you will need

Run `source ~/.customrc` once per shell first. It puts the Volta-managed Node 24 / pnpm 11 on PATH.

| Purpose               | Command                                                  | Expected on success               |
| --------------------- | -------------------------------------------------------- | --------------------------------- |
| Single test file      | `NODE_ENV=test pnpm exec vitest run test/worker.test.ts` | all tests pass                    |
| Typecheck             | `pnpm run typecheck`                                     | exit 0 (~65 s)                    |
| Lint (fixes in place) | `pnpm run lint`                                          | exit 0                            |
| Format                | `pnpm run format:check`                                  | exit 0                            |
| Full suite + coverage | `pnpm run test:coverage`                                 | all pass, thresholds met (~4 min) |

## Scope

**In scope**:

- `apps/api/src/endpoints/login.ts`
- `test/worker.test.ts` (extend the existing `rejected` list / add a case)

**Out of scope**:

- `apps/web/**`: the SPA builds the `next` value but is not the security boundary.
- `apps/api/src/endpoints/rawRoutes.ts`: route registration is correct.
- Any change to the accepted-path behaviour: `/chat/2`, `/chat/2/post/5?x=1#y` must still round-trip.

## Git workflow

- Branch: `fix/api/login-next-normalized-path`
- Commit message style (from `git log`): `FIX(api): Validate The Normalized Login Return Path`
- Do NOT push or open a PR unless the operator instructed it.

## Steps

### Step 1: Add the failing regression cases

In `test/worker.test.ts`, extend the `rejected` array in `'never redirects off-origin or back into the entry point'` with:
`'/.//evil.example'`, `'/a/..//evil.example'`, `'/%2e//evil.example'`, `'/./\u0009/evil.example'`. Also add a separate
`it('keeps a same-origin path with a query and a hash', …)` asserting `loginRedirect('/chat/2/post/5?x=1#y')`
resolves to `'/chat/2/post/5?x=1#y'`.

**Verify**: `NODE_ENV=test pnpm exec vitest run test/worker.test.ts` → the off-origin case FAILS (at least the
`/.//evil.example` entry yields `//evil.example`), and the new same-origin case passes.

### Step 2: Validate the normalized pathname

In `safeReturnPath`, after computing `target`, reject the result when the **normalized** pathname starts with `//`
or contains a backslash. The function should end like this:

```ts
if (target.origin !== origin) return '/';
const path = target.pathname;
// Normalization can produce a leading `//` from input that had none
// (`/.//host`, `/a/..//host`), and a browser reads that Location as another host.
if (path.startsWith('//') || path.includes('\\') || path === '/user/login' || path.startsWith('/user/login/')) return '/';
return `${path}${target.search}${target.hash}`;
```

Keep the existing pre-parse checks on the raw `next`. They are cheap and they document intent.

**Verify**: `NODE_ENV=test pnpm exec vitest run test/worker.test.ts` → all pass.

### Step 3: Gates

**Verify**: `pnpm run typecheck && pnpm run lint && pnpm run format:check` → exit 0. Then `git status` shows only the two in-scope files modified.

## Test plan

- New rejected inputs: `/.//evil.example`, `/a/..//evil.example`, `/%2e//evil.example` (percent-encoded dot segment), and
  a tab-containing variant. All must resolve to `/`.
- Positive control: a path with query and hash survives unchanged.
- Pattern: the existing `loginRedirect` helper in `test/worker.test.ts:59`.

## Done criteria

- [ ] `NODE_ENV=test pnpm exec vitest run test/worker.test.ts` exits 0 with the new cases present
- [ ] `grep -n "path.startsWith('//')" apps/api/src/endpoints/login.ts` returns one match
- [ ] `pnpm run typecheck`, `pnpm run lint`, `pnpm run format:check` exit 0
- [ ] `git status` lists only `apps/api/src/endpoints/login.ts` and `test/worker.test.ts`
- [ ] `plans/README.md` status row updated

## STOP conditions

- `login.ts` no longer matches the excerpt (someone already changed it).
- The positive-control test fails after Step 2. That means legitimate deep links would break, so do not loosen the check to make it pass.
- `c.redirect` turns out to resolve the path to an absolute URL itself. In that case report what `Location` looks like instead of guessing.

## Maintenance notes

- Any future change that lets `next` carry an absolute URL (e.g. a multi-host deployment) must keep the same-origin check
  on the _normalized_ URL.
- Reviewers: confirm that the check runs on `target.pathname`, not on the raw `next`.
