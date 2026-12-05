import { describe, expect, it } from 'vitest';
import {
  base64UrlToBytes,
  bytesToBase64Url,
  concatBytes,
  decodeBase64,
  encodeBase64,
  LruCache,
  stripControlCharacters,
  textBytes,
} from '../../packages/shared/src';

/**
The byte and text helpers the SPA and the engine share. They carry payloads
across JSON on both sides of the bridge, so a drift in padding or in what
counts as malformed is a wire incompatibility rather than a style choice.
*/

describe('standard base64', () => {
  it('round-trips bytes with the padded alphabet', () => {
    const bytes = Uint8Array.from([0, 1, 2, 250, 251, 252]);
    expect(encodeBase64(bytes)).toBe('AAEC+vv8');
    expect(decodeBase64('AAEC+vv8')).toEqual(bytes);
  });

  it('refuses the shapes a bridge caller must not smuggle through', () => {
    for (const value of ['A', 'AAEC+vv', 'AAEC vv8', 'AAEC+vv8\n', '!!!!', 'AAEC-vv8']) {
      expect(decodeBase64(value), value).toBeNull();
    }
  });
});

describe('base64url', () => {
  it('drops padding and uses the URL-safe alphabet', () => {
    const bytes = Uint8Array.from([250, 251, 252, 253]);
    expect(bytesToBase64Url(bytes)).toBe('-vv8_Q');
    expect(base64UrlToBytes('-vv8_Q')).toEqual(bytes);
  });

  it('accepts the padded form a browser may store', () => {
    expect(base64UrlToBytes('AQIDBA==')).toEqual(Uint8Array.from([1, 2, 3, 4]));
  });

  it('refuses malformed input instead of throwing', () => {
    for (const value of ['-vv8_Q!', '=', 'A', 'abc$']) {
      expect(base64UrlToBytes(value), value).toBeNull();
    }
  });
});

describe('byte helpers', () => {
  it('joins byte arrays in order', () => {
    expect(concatBytes(Uint8Array.from([1, 2]), Uint8Array.from([]), Uint8Array.from([3]))).toEqual(Uint8Array.from([1, 2, 3]));
    expect(concatBytes()).toEqual(new Uint8Array(0));
  });

  it('encodes text as UTF-8', () => {
    expect(textBytes('é')).toEqual(Uint8Array.from([0xc3, 0xa9]));
  });
});

describe('stripControlCharacters', () => {
  it('drops control characters and keeps the rest', () => {
    expect(stripControlCharacters('a\0b\u007Fc\nd')).toBe('abcd');
    expect(stripControlCharacters('  padded  ')).toBe('  padded  ');
  });
});

describe('LruCache', () => {
  it('evicts the least recently used entry at the cap, and a read counts as a use', () => {
    const cache = new LruCache<number, string>(2);
    cache.set(1, 'one');
    cache.set(2, 'two');
    expect(cache.get(1)).toBe('one');
    cache.set(3, 'three');

    expect(cache.get(2)).toBeNull();
    expect(cache.get(1)).toBe('one');
    expect(cache.get(3)).toBe('three');
  });

  it('replaces a value in place and moves it to the newest position', () => {
    const cache = new LruCache<number, string>(2);
    cache.set(1, 'one');
    cache.set(2, 'two');
    // Overwriting a key is the behaviour under test, not an accidental
    // repeat of the line above.
    // eslint-disable-next-line sonarjs/no-element-overwrite
    cache.set(1, 'uno');
    cache.set(3, 'three');

    expect(cache.get(1)).toBe('uno');
    expect(cache.get(2)).toBeNull();
  });
  it('drops an expired entry on read and keeps the rest', () => {
    let now = 1000;
    const cache = new LruCache<string, string>(4, 500, () => now);
    cache.set('a', 'first');
    now += 400;
    cache.set('b', 'second');
    now += 200;

    expect(cache.get('a')).toBeNull();
    expect(cache.get('b')).toBe('second');
    expect(cache.size).toBe(1);
  });

  it('deletes and clears', () => {
    const cache = new LruCache<number, string>(4);
    cache.set(1, 'one');
    cache.set(2, 'two');
    cache.delete(1);
    expect(cache.get(1)).toBeNull();
    cache.clear();
    expect(cache.size).toBe(0);
  });
});
