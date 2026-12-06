/**
The floating date pill's rules.

Telegram's clients do not pin an in-flow day separator to the top of a thread:
they show a transient pill with the day currently at the top while the reader
scrolls, then fade it out once scrolling stops. The in-flow separators stay
where the messages put them, so this module only answers which day belongs to
the top edge of the scroll viewport.
*/

/**
Until the first separator has scrolled above the viewport's top edge there is
no floating date: the separator itself is still in view.
*/
const DAY_PILL_TOP_OFFSET = 4;

/**
How long the pill stays up after the last scroll. Long enough to read, short
enough that it does not loiter over the messages like the old sticky divider.
*/
export const DAY_PILL_IDLE_MS = 1800;

/**
The label of the last date separator at or above the scroll viewport's top,
or null while the first one is still below it. Separators are passed in DOM
order; the walk stops at the first one below the edge.
*/
export function dayLabelAtTop(container: HTMLElement, separators: readonly HTMLElement[]): string | null {
  const top = container.getBoundingClientRect().top + DAY_PILL_TOP_OFFSET;
  let label: string | null = null;
  for (const separator of separators) {
    if (separator.getBoundingClientRect().top > top) break;
    const text = separator.textContent?.trim();
    if (text) label = text;
  }
  return label;
}
