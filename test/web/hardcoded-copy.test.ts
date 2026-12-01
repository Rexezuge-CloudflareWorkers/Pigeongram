import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { callFailureText } from '../../apps/web/src/calls/failure-copy';

/**
The guard `validate:locales` cannot be: it fails when a *literal* reaches the
screen.

`rexezuge locales validate` reads `t('…')` call sites. A translation key that
drifts, a placeholder that changes or a bundle that falls behind all fail there,
but a JSX text node — `<span>Saved</span>` — is invisible to it, because there is
no `t()` call to check. That was the state of the SPA before the catalogue
landed, and nothing stopped it from happening again.

So this walks the AST instead: authored copy in a JSX text node, a visible
attribute or a `document.title` assignment must reach `t()`. Dynamic values
(chat titles, dates, counters) are expressions, not literals, and a unit or a
symbol has no letters in the first place.

The service worker is deliberately out of scope: a push arrives with no page
attached, so `apps/web/sw/push.ts` keeps its two generic strings as authored copy
and `test/pwa/push.test.ts` pins them.

`a11y.*` copy is in the catalogue too, so an accessible attribute is held to the
same rule — its *case* is the only thing that differs, and `copy-style.test.ts`
owns that.
*/

const WEB_SRC = path.resolve(process.cwd(), 'apps/web/src');

/**
Visible attributes whose value a reader sees. `aria-*` and `title` are copy
too, even though they are only announced.
*/
const COPY_ATTRIBUTES = new Set(['title', 'alt', 'placeholder', 'label', 'aria-label', 'aria-description']);

function sourceFiles(directory: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(directory)) {
    const full = path.join(directory, entry);
    if (statSync(full).isDirectory()) {
      out.push(...sourceFiles(full));
      continue;
    }
    if (full.endsWith('.ts') || full.endsWith('.tsx')) out.push(full);
  }
  return out;
}

function hasLetters(text: string): boolean {
  return /\p{L}/u.test(text);
}

/**
The literals an expression can render, arm by arm. A literal, a template's
static halves, or the literals in either branch of a conditional. Each arm is
checked separately, so a translated arm never vouches for a raw one in the
sibling branch. A template that interpolates `t()` is copy with a value in it
(`` `${t('ns.key', 'Default')} · 5` ``), so its separator text is not a finding.
*/
function literalArms(expression: ts.Expression, sourceFile: ts.SourceFile): string[] {
  let node = expression;
  while (ts.isParenthesizedExpression(node) || ts.isAsExpression(node)) node = node.expression;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return [node.text];
  if (ts.isTemplateExpression(node)) {
    if (node.templateSpans.some((span) => callsCatalogue(span.expression, sourceFile))) return [];
    return [node.head.text, ...node.templateSpans.map((span) => span.literal.text)];
  }
  if (ts.isConditionalExpression(node)) {
    return [...literalArms(node.whenTrue, sourceFile), ...literalArms(node.whenFalse, sourceFile)];
  }
  return [];
}

/**
Whether a subtree calls `t()` (`t(…)` or `i18n.t(…)`).
*/
function callsCatalogue(node: ts.Node, sourceFile: ts.SourceFile): boolean {
  let current = node;
  while (ts.isParenthesizedExpression(current) || ts.isAsExpression(current)) current = current.expression;
  if (!ts.isCallExpression(current)) return false;
  const callee = current.expression.getText(sourceFile);
  return callee === 't' || callee.endsWith('.t');
}

/**
Whether an expression renders copy that is not from the catalogue. The arms
are literal text; a `t()` call, an identifier (a computed title) and a call to
a formatting helper all yield no arms, so they are not findings.
*/
function rendersLiteralCopy(expression: ts.Expression, sourceFile: ts.SourceFile): boolean {
  return literalArms(expression, sourceFile).some((text) => hasLetters(text));
}

interface Finding {
  file: string;
  line: number;
  text: string;
}
function scan(file: string): Finding[] {
  return scanSource(file, readFileSync(file, 'utf8'));
}

/**
Split out from `scan` so the guard can be shown to fire on a planted literal.
A scanner that only ever reports nothing would pass forever.
*/
function scanSource(file: string, source: string): Finding[] {
  const sourceFile = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    // Parent pointers are not needed and tripled the parse time over the SPA.
    false,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const findings: Finding[] = [];
  const report = (node: ts.Node, text: string): void => {
    const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
    findings.push({ file: path.relative(process.cwd(), file), line: line + 1, text: text.trim() });
  };

  const walk = (node: ts.Node): void => {
    // 1. A JSX text node with letters is authored copy.
    if (ts.isJsxText(node)) {
      const text = source.slice(node.getStart(sourceFile), node.getEnd());
      if (hasLetters(text)) report(node, text);
    }

    // 2. A visible attribute whose literal is not a `t()` call.
    if (ts.isJsxAttribute(node) && COPY_ATTRIBUTES.has(node.name.getText(sourceFile)) && node.initializer !== undefined) {
      const initializer = node.initializer;
      if (ts.isStringLiteral(initializer) && hasLetters(initializer.text)) report(node, initializer.text);
      else if (ts.isJsxExpression(initializer) && initializer.expression) {
        for (const text of literalArms(initializer.expression, sourceFile)) {
          if (hasLetters(text)) report(node, text);
        }
      }
    }

    // 3. `document.title = '…'` and the toast/notice sinks.
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      const left = node.left.getText(sourceFile);
      if (left === 'document.title' && rendersLiteralCopy(node.right, sourceFile)) {
        for (const text of literalArms(node.right, sourceFile)) if (hasLetters(text)) report(node, text);
      }
    }

    ts.forEachChild(node, walk);
  };

  walk(sourceFile);
  return findings;
}

describe('authored copy reaches the catalogue', () => {
  it('has no literal in a JSX text node, a visible attribute or a title assignment', () => {
    // The whole SPA in one AST walk: slower than the other suites' unit scope,
    // and deliberately so — a per-file opt-in would let a new screen slip past.
    const findings = sourceFiles(WEB_SRC).flatMap(scan);
    // A single readable failure listing is worth more than a truncated diff.
    const offenders = findings.map((finding) => `${finding.file}:${finding.line} — ${finding.text}`);
    expect(offenders).toEqual([]);
  }, 60_000);

  it('translates every call diagnostic the overlay can render', () => {
    // The crypto modules throw English diagnostics; the overlay shows them, so
    // a new throw with no `errors.call*` key would reach a reader untranslated.
    const diagnostics = sourceFiles(path.join(WEB_SRC, 'calls')).flatMap((file) => {
      const source = readFileSync(file, 'utf8');
      return [...source.matchAll(/throw new Error\(\s*(['"])((?:(?!\1).)*)\1\s*\)/g)].map((match) => match[2]);
    });
    expect(diagnostics.length).toBeGreaterThan(10);
    const unmapped = diagnostics.filter((message) => callFailureText(message) === null);
    expect(unmapped).toEqual([]);
  });

  it('leaves a message the catalogue does not own untouched', () => {
    // A bridge refusal or a browser's own WebRTC error is not ours to translate.
    expect(callFailureText('Some Report From The Bridge')).toBeNull();
    expect(callFailureText('The Call Key Must Be 256 Bytes Wide')).toBe('The Call Key Must Be 256 Bytes Wide');
  });

  /**
  A scanner that only ever reports nothing would pass forever, so prove it
  fires. Each case is a shape the rule names, plus the two shapes that must
  not fire: a `t()` call and a dynamic value.
  */
  it('fires on a planted literal and stays quiet on translated and dynamic copy', () => {
    // Built line by line: a template literal would trip lint's
    // `no-incorrect-template-string-interpolation` on the JSX braces.
    const planted = [
      'export function Probe({ title, count }: { title: string; count: number }) {',
      '  return (',
      "    <div title=\"Raw Title\" aria-label={count > 1 ? 'Many Rows' : t('chats.title', 'Chats')}>",
      '      <h1>Saved Changes</h1>',
      "      <p>{t('chats.title', 'Chats')}</p>",
      '      <em>{title}</em>',
      '      <span>{count}</span>',
      '    </div>',
      '  );',
      '}',
    ].join('\n');
    const findings = scanSource('probe.tsx', planted).map((finding) => finding.text);
    expect(findings).toContain('Saved Changes');
    expect(findings).toContain('Raw Title');
    // Both arms of a conditional are checked, and the translated arm is not a
    // finding.
    expect(findings).toContain('Many Rows');
    expect(findings).not.toContain('Chats');
    expect(findings).toHaveLength(3);
  });
});
