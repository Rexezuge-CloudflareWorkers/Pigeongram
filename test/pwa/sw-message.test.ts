import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
The service worker's `message` handler accepts cache configuration and purge
requests from the page. `sw.ts` cannot be imported here — it runs the
precache on load — so the guard is asserted in source: it must stay inline
in the handler (before `data` is read) for CodeQL's missing-origin-check
query to recognize it.
*/
const SW = readFileSync(path.resolve(process.cwd(), 'apps/web/sw/sw.ts'), 'utf8');
const HANDLER_START = SW.indexOf("self.addEventListener('message'");
const HANDLER = SW.slice(HANDLER_START, SW.indexOf("self.addEventListener('push'", HANDLER_START));

describe('the service worker message handler', () => {
  it('drops messages that did not come from the worker origin', () => {
    expect(HANDLER_START).toBeGreaterThanOrEqual(0);
    expect(HANDLER).toContain('if (event.origin !== self.location.origin) return;');
  });

  it('checks the origin before reading the message data', () => {
    const guard = HANDLER.indexOf('event.origin !== self.location.origin');
    const data = HANDLER.indexOf('messageEvent.data');
    expect(guard).toBeGreaterThanOrEqual(0);
    expect(data).toBeGreaterThan(guard);
  });
});
