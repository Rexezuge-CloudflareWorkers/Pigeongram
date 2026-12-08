import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
Text selection is off app-wide and on only inside message bubbles (plus
editable fields and the media viewer's caption), so a reader can copy a
message but cannot select the surrounding chrome. jsdom cannot compute
`user-select`, so this pins the source rules — and, load-bearingly, the
import order in `tailwind.css`: `thread.css` (which turns selection on for
`.message`) must precede `menu.css` (whose coarse-pointer ban turns it back
off on touch), or the equal-specificity touch rule would lose.
*/

// The suite's working directory is the repository root (Vitest's `root`), and
// an `import.meta.url` under the test transform is not a file URL.
const STYLES = path.resolve(process.cwd(), 'apps/web/src/styles');

function readStyles(name: string): string {
  return readFileSync(path.resolve(STYLES, name), 'utf8');
}

const BASE = readStyles('base.css');
const THREAD = readStyles('thread.css');
const VIEWER = readStyles('viewer.css');
const MENU = readStyles('menu.css');
const TAILWIND = readStyles('tailwind.css');

describe('text selection', () => {
  it('reads stylesheets that actually carry the rules', () => {
    // A guard over a missing or empty sheet would pass forever.
    for (const sheet of [BASE, THREAD, VIEWER, MENU, TAILWIND]) expect(sheet.length).toBeGreaterThan(200);
  });

  it('disables selection by default on the body', () => {
    expect(BASE).toMatch(/body \{[^}]*-webkit-user-select: none;[^}]*user-select: none;/);
  });

  it('keeps editable fields selectable', () => {
    expect(BASE).toMatch(/\[contenteditable\]:not\(\[contenteditable='false'\]\) \{[^}]*-webkit-user-select: text;[^}]*user-select: text;/);
  });

  it('allows selection inside a whole message bubble', () => {
    expect(THREAD).toMatch(/\.message \{[^}]*-webkit-user-select: text;[^}]*user-select: text;/);
  });

  it('allows selection in the media viewer caption', () => {
    expect(VIEWER).toMatch(/\.media-viewer-caption \{[^}]*-webkit-user-select: text;[^}]*user-select: text;/);
  });

  it('keeps the message menu unselectable inside a selectable bubble', () => {
    expect(MENU).toMatch(/\.message-menu \{[^}]*-webkit-user-select: none;[^}]*user-select: none;/);
  });

  it('keeps the coarse-pointer ban on bubbles for touch long-press', () => {
    expect(MENU).toMatch(/@media \(pointer: coarse\) \{[^}]*\.message \{[^}]*user-select: none;/s);
  });

  it('imports thread.css before menu.css so the touch ban wins at equal specificity', () => {
    const threadImport = TAILWIND.indexOf("@import './thread.css'");
    const menuImport = TAILWIND.indexOf("@import './menu.css'");
    expect(threadImport).toBeGreaterThanOrEqual(0);
    expect(menuImport).toBeGreaterThan(threadImport);
  });
});
