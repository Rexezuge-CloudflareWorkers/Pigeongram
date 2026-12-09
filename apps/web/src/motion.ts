/**
The JS mirror of the motion tiers in `styles/tokens.css`.

CSS owns the durations every keyframe runs; these constants exist only
where a JS timer must hold an element for exactly as long as its keyframe
plays (an overlay's exit beat, a reaction burst, a FLIP cleanup). Keeping
the numbers here — one module, imported by every timer that waits on an
animation — means a retiered token and its JS wait cannot drift apart:
`test/web/motion-system.test.ts` resolves the tokens and compares.
*/
export const EXIT_MS = 150;
export const ENTER_MS = 250;
export const POP_MS = 300;

/**
Whether the reader asked the OS for less motion. The one JS check: CSS
reduced motion is the kill switch in `styles/shell.css`, but a JS timer
cannot see it, so exit beats consult this and skip their wait entirely
instead of holding an invisible overlay mounted.
*/
export function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}
