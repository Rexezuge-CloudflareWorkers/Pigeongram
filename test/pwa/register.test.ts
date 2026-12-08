import { describe, expect, it } from 'vitest';
import { shouldReloadOnControllerChange } from '../../apps/web/src/pwa/register';

/**
The page's half of a service-worker update: when a new worker takes control
of a page that already had one, the page reloads into the new build once —
never on a first install (where claiming the page needs no reload) and never
twice (a second change of control must not loop the page).
*/
describe('the service worker update reload', () => {
  it('reloads a controlled page when control changes to the new worker', () => {
    expect(shouldReloadOnControllerChange(true, false)).toBe(true);
  });

  it('does not reload twice', () => {
    expect(shouldReloadOnControllerChange(true, true)).toBe(false);
  });

  it('does not reload on a first install', () => {
    expect(shouldReloadOnControllerChange(false, false)).toBe(false);
    expect(shouldReloadOnControllerChange(false, true)).toBe(false);
  });
});
