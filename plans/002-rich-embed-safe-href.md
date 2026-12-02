# Plan 002: Rich-message embed links go through the `safeHref` allowlist

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat f505b8a..HEAD -- apps/web/src/components/RichMessage.tsx test/web/rich-message.test.tsx`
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

`apps/web/src/safe-url.ts` is the SPA's single allowlist for every URL a bot or Telegram puts in a message. Inline
keyboards, reply keyboards, callback answers and rich-text entities all pass through it. The rich-message `embed`
block is the one bot-supplied URL that skips it: it renders `href={block.url}` directly. React 19 neutralizes
`javascript:`, but `data:`, `blob:`, relative paths and unknown schemes still become live links in bot-authored
content. After this change no bot URL bypasses the allowlist.

## Current state

- `apps/web/src/safe-url.ts`: the allowlist (unchanged by this plan):

```ts
const SAFE_SCHEME = /^(?:https?|mailto|tel|tg):/i;
export function safeHref(url: string): string | null {
  const trimmed = url.trim();
  return SAFE_SCHEME.test(trimmed) ? trimmed : null;
}
```

- `apps/web/src/components/RichMessage.tsx:146-157`: the embed block:

```tsx
    case 'embed': {
      return (
        <div className="mx-3 my-1" data-rich-block="embed">
          <RichTextValue value={block.caption} />
          {block.url === null ? null : (
            <a className="text-primary hover:underline" href={block.url} target="_blank" rel="noreferrer">
              {block.url}
            </a>
          )}
        </div>
      );
    }
```

- Exemplar of the house pattern: `apps/web/src/components/MessageButtons.tsx:4` imports `import { safeHref } from '../safe-url';`
  and line 72 computes `const href = … ? safeHref(button.url) : null;` before rendering.
- `packages/backend-services/src/session/dto-rich.ts:165` passes `pageBlockEmbed.url` through as any string. Leave it: the SPA is the
  rendering boundary, and the safe-url module's comment says the check belongs there.
- Test: `test/web/rich-message.test.tsx:68-85`, `'loads a rich photo by its id and renders embeds as links only'`. It renders
  `{ kind: 'embed', url: 'https://example.com', caption: { text: '', entities: [] } }` and checks the anchor's `href`.

## Commands you will need

Run `source ~/.customrc` first (puts Volta's Node 24 / pnpm 11 on PATH).

| Purpose    | Command                                                                                          | Expected |
| ---------- | ------------------------------------------------------------------------------------------------ | -------- |
| Test file  | `NODE_ENV=test pnpm exec vitest run test/web/rich-message.test.tsx`                              | all pass |
| Typecheck  | `pnpm run typecheck`                                                                             | exit 0   |
| Lint       | `pnpm run lint`                                                                                  | exit 0   |
| Format     | `pnpm run format:check`                                                                          | exit 0   |
| Copy gates | `NODE_ENV=test pnpm exec vitest run test/web/hardcoded-copy.test.ts test/web/copy-style.test.ts` | pass     |

## Scope

**In scope**: `apps/web/src/components/RichMessage.tsx`, `test/web/rich-message.test.tsx`.

**Out of scope**: `apps/web/src/safe-url.ts` (do not widen or narrow the allowlist), `packages/backend-services/**`,
and the locale catalogues. No new visible copy is needed: an unsafe URL is rendered as plain text, which is user content,
not authored copy.

## Git workflow

- Branch: `fix/web/rich-embed-safe-href`
- Commit: `FIX(web): Run Rich Embed Links Through The URL Allowlist`
- Do not push or open a PR unless instructed.

## Steps

### Step 1: Failing test

In `test/web/rich-message.test.tsx` add `it('renders an embed with an unsafe scheme as inert text', …)`. Render embeds
with `url: 'data:text/html,hi'` and `url: '/relative/path'`. Assert that neither has an anchor under
`[data-rich-block="embed"]` (`container.querySelectorAll('[data-rich-block="embed"] a').length === 0`) and that the URL text is
still visible (`screen.getByText('data:text/html,hi')`).

**Verify**: `NODE_ENV=test pnpm exec vitest run test/web/rich-message.test.tsx` → the new test FAILS.

### Step 2: Use `safeHref`

In `RichMessage.tsx`, import `safeHref` from `'../safe-url'`. In the `embed` case, compute
`const href = block.url === null ? null : safeHref(block.url);`. Then:

- `block.url === null` → render nothing (as today);
- `href === null` → render `<span className="break-all">{block.url}</span>` (inert text);
- otherwise → the existing `<a … href={href} …>{block.url}</a>`.

Because a `case` body now declares a `const`, keep the existing braces around the case.

**Verify**: `NODE_ENV=test pnpm exec vitest run test/web/rich-message.test.tsx` → all pass (old + new).

### Step 3: Gates

**Verify**: `pnpm run typecheck && pnpm run lint && pnpm run format:check` → exit 0; then
`NODE_ENV=test pnpm exec vitest run test/web/hardcoded-copy.test.ts test/web/copy-style.test.ts` → pass.

## Test plan

- Unsafe `data:` and relative URLs render as text with no anchor (new).
- The existing `https://example.com` case still renders an anchor with that `href` (regression).

## Done criteria

- [ ] `grep -n "safeHref" apps/web/src/components/RichMessage.tsx` shows the import and the use
- [ ] `grep -n "href={block.url}" apps/web/src/components/RichMessage.tsx` returns nothing
- [ ] The test file passes, including the new case; typecheck, lint and format exit 0
- [ ] `git status` shows only the two in-scope files
- [ ] `plans/README.md` row updated

## STOP conditions

- The embed case no longer matches the excerpt.
- `test/web/hardcoded-copy.test.ts` flags the new `<span>`. It should not, because it renders a variable, not a literal. If it does, report it and do not add a catalogue key.

## Maintenance notes

- Any new rich block that carries a URL (e.g. a future `pageBlockAudio` link) must use `safeHref` too. Reviewers should run
  `grep -n "href={" apps/web/src/components/RichMessage.tsx` and check every hit.
