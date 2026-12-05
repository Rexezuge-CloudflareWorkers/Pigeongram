/**
One id from a raw TL field, as a decimal string.

Telegram sends ids as numbers, strings, `Long`s and `bigint`s depending on
the constructor, and the bridge's DTOs carry them as text because a 64-bit id
does not fit in a JavaScript number. Both the rich-message mapper and the
widget mapper need exactly this conversion, so it lives here rather than in
each of them.
*/
export function idText(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'bigint') return String(value);
  if (typeof value === 'object' && 'toString' in value) return (value as { toString(): string }).toString();
  return null;
}
