import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ENTER_MS, EXIT_MS, POP_MS } from '../../apps/web/src/motion';

/**
The guard that keeps motion one system instead of thirty.

Every duration and easing in the SPA is a tier token in
`styles/tokens.css` (`--dur-enter`, `--ease-exit`, … over the MD3 scale).
That was already the intent before — the tokens existed — but each sheet
was free to write `140ms var(--ease-out)` instead of naming a tier, and
the app quietly grew a private timing per component. This test is what
stops the next one: a duration literal or a raw easing keyword outside
`tokens.css` fails, as does an `animation`/`transition` shorthand that
names no duration token at all.

The JS half of the system is held to the same standard: timers that wait
out a keyframe read `EXIT_MS`/`ENTER_MS`/`POP_MS` from `motion.ts`, and
the last test resolves the CSS tokens and checks the numbers agree, so a
retiered token cannot leave a JS wait holding (or dropping) an overlay
early. Tailwind's utilities inherit the state tier through the
`--default-transition-*` theme keys in `tailwind.css`; the final test
pins that wiring.

`tokens.css` is exempt because it is where the literals live. The
`0.01ms` in `shell.css` is exempt because it is the reduced-motion kill
switch, a mechanism rather than a timing. Comments are stripped before
scanning, so rationale prose may still mention the milliseconds it
replaced.
*/

const STYLES_DIR = path.resolve(process.cwd(), 'apps/web/src/styles');
const TOKENS = 'tokens.css';

function stripComments(css: string): string {
  return css.replaceAll(/\/\*[\s\S]*?\*\//g, '');
}

function styleFiles(): string[] {
  return readdirSync(STYLES_DIR).filter((file) => file.endsWith('.css'));
}

function codeOf(file: string): string {
  return stripComments(readFileSync(path.join(STYLES_DIR, file), 'utf8'));
}

describe('motion tokens', () => {
  it('keeps every duration a token outside tokens.css', () => {
    const offenders: string[] = [];
    for (const file of styleFiles()) {
      if (file === TOKENS) continue;
      // The reduced-motion kill switch collapses durations to 0.01ms on
      // purpose; that one literal is the mechanism, not a timing choice.
      const code = file === 'shell.css' ? codeOf(file).replaceAll('0.01ms', '') : codeOf(file);
      const literals = code.match(/\b\d+(?:\.\d+)?(?:ms|s)\b/g) ?? [];
      if (literals.length > 0) offenders.push(`${file}: ${literals.join(', ')}`);
    }
    expect(offenders).toEqual([]);
  });

  it('keeps every easing a token outside tokens.css', () => {
    const offenders: string[] = [];
    for (const file of styleFiles()) {
      if (file === TOKENS) continue;
      const code = codeOf(file);
      const keywords = code.match(/(?<![\w-])(?:ease-in-out|ease-out|ease-in|ease|linear)(?![\w-])/g) ?? [];
      const curves = code.match(/cubic-bezier\(/g) ?? [];
      const found = [...keywords, ...curves.map(() => 'cubic-bezier(')];
      if (found.length > 0) offenders.push(`${file}: ${found.join(', ')}`);
    }
    expect(offenders).toEqual([]);
  });

  it('gives every animation and transition shorthand a duration token', () => {
    const offenders: string[] = [];
    for (const file of styleFiles()) {
      if (file === TOKENS) continue;
      const code = codeOf(file);
      for (const match of code.matchAll(/(animation|transition)\s*:([^;]+);/g)) {
        const value = match[2].trim();
        if (value === 'none') continue;
        if (!/var\(--(?:dur-|md-sys-motion-duration-)/.test(value)) {
          offenders.push(`${file}: ${match[1]}: ${value}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('mirrors the CSS tiers in the JS constants', () => {
    const css = stripComments(readFileSync(path.join(STYLES_DIR, TOKENS), 'utf8'));
    const resolve = (name: string, seen: string[]): number => {
      const marker = `${name}:`;
      const at = css.indexOf(marker);
      if (at === -1 || seen.includes(name)) throw new Error(`unresolved token ${name}`);
      const rest = css.slice(at + marker.length);
      const value = rest.slice(0, rest.indexOf(';')).trim();
      const ref = /^var\((--[\w-]+)\)$/.exec(value);
      if (ref !== null) return resolve(ref[1], [...seen, name]);
      const amount = Number.parseFloat(value);
      if (Number.isNaN(amount) || !/(?:ms|s)$/.test(value)) throw new Error(`token ${name} is not a duration: ${value}`);
      return value.endsWith('ms') ? amount : amount * 1000;
    };

    expect(resolve('--dur-exit', [])).toBe(EXIT_MS);
    expect(resolve('--dur-enter', [])).toBe(ENTER_MS);
    expect(resolve('--dur-pop', [])).toBe(POP_MS);
  });

  it('points the Tailwind transition defaults at the state tier', () => {
    const css = readFileSync(path.join(STYLES_DIR, 'tailwind.css'), 'utf8');
    expect(css).toContain('--default-transition-duration: var(--dur-state);');
    expect(css).toContain('--default-transition-timing-function: var(--ease-standard);');
  });
});
