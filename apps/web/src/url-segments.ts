/**
The URL-segment helpers the route grammar and the Telegram link grammar share.

Both parse a pathname into segments and then ask the same two questions: is
this segment a positive integer, and what does the percent-decoded text say?
A segment that is not valid UTF-16 after decoding is kept as it was written
rather than dropped, so a malformed link degrades to plain text instead of
disappearing.
*/

/**
A positive safe integer from a URL segment, or `null` for anything else —
including a segment that is absent, signed, fractional or too large to index
a message id.
*/
export function positiveSegment(value: string | null | undefined): number | null {
  if (value === null || value === undefined || !/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

/**
A percent-decoded segment, or the raw segment when decoding fails.
*/
export function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}
