import { describe, expect, it } from 'vitest';
import { decodeSegment, positiveSegment } from '../../apps/web/src/url-segments';

/**
The two questions the route and link grammars ask of a pathname segment.
*/

describe('positiveSegment', () => {
  it('accepts a plain positive integer', () => {
    expect(positiveSegment('42')).toBe(42);
  });

  it('refuses an absent, signed, fractional or oversized segment', () => {
    for (const value of [undefined, null, '', '0', '-1', '+1', '1.5', '1e3', '0x10', '99999999999999999999']) {
      expect(positiveSegment(value), String(value)).toBeNull();
    }
  });
});

describe('decodeSegment', () => {
  it('percent-decodes a segment', () => {
    expect(decodeSegment('hello%20world')).toBe('hello world');
  });

  it('keeps a malformed segment as it was written', () => {
    // A lone `%` throws in `decodeURIComponent`; the link degrades to text
    // rather than disappearing.
    expect(decodeSegment('100%')).toBe('100%');
    expect(decodeSegment('%E0%A4%A')).toBe('%E0%A4%A');
  });
});
