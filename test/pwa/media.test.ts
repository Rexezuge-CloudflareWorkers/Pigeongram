import { describe, expect, it } from 'vitest';
import type { CacheRecord } from '../../apps/web/src/cache/db';
import { mediaResponse } from '../../apps/web/src/cache/media';
import type { MediaValue } from '../../apps/web/src/cache/media';

/**
The byte cache's response shape. Kept in the node project so the range
rules are asserted without a browser.
*/
function record(body: string, etag: string | null = '"v1"'): CacheRecord<MediaValue> {
  return {
    key: '/user/file?chatId=2&messageId=3',
    value: { blob: new Blob([body], { type: 'image/png' }), mime: 'image/png', etag },
    size: body.length,
    savedAt: 1,
    accessedAt: 1,
  };
}

async function text(response: Response): Promise<string> {
  return response.text();
}

describe('cached media responses', () => {
  it('answers a whole request with the stored type and validator', async () => {
    const response = mediaResponse(record('hello world'), new Request('https://example.test/user/file'));
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('image/png');
    expect(response.headers.get('etag')).toBe('"v1"');
    expect(response.headers.get('accept-ranges')).toBe('bytes');
    expect(await text(response)).toBe('hello world');
  });

  it('slices a byte range and reports it', async () => {
    const response = mediaResponse(
      record('hello world'),
      new Request('https://example.test/user/file', { headers: { range: 'bytes=6-10' } }),
    );
    expect(response.status).toBe(206);
    expect(response.headers.get('content-range')).toBe('bytes 6-10/11');
    expect(response.headers.get('content-length')).toBe('5');
    expect(await text(response)).toBe('world');
  });

  it('serves a suffix range from the end', async () => {
    const response = mediaResponse(
      record('hello world'),
      new Request('https://example.test/user/file', { headers: { range: 'bytes=-5' } }),
    );
    expect(response.status).toBe(206);
    expect(response.headers.get('content-range')).toBe('bytes 6-10/11');
    expect(await text(response)).toBe('world');
  });

  it('answers an unsatisfiable range with a 416', () => {
    const response = mediaResponse(
      record('hello world'),
      new Request('https://example.test/user/file', { headers: { range: 'bytes=99-120' } }),
    );
    expect(response.status).toBe(416);
    expect(response.headers.get('content-range')).toBe('bytes */11');
  });

  it('leaves the validator off when the source had none', () => {
    const response = mediaResponse(record('hello', null), new Request('https://example.test/user/file'));
    expect(response.headers.get('etag')).toBeNull();
  });

  it('serves an open-ended range as the rest of the blob', async () => {
    const response = mediaResponse(
      record('hello world'),
      new Request('https://example.test/user/file', { headers: { range: 'bytes=6-' } }),
    );
    expect(response.status).toBe(206);
    expect(response.headers.get('content-range')).toBe('bytes 6-10/11');
    expect(await text(response)).toBe('world');
  });

  it('rejects a range it cannot parse', () => {
    const response = mediaResponse(
      record('hello world'),
      new Request('https://example.test/user/file', { headers: { range: 'bytes=abc' } }),
    );
    expect(response.status).toBe(416);
    expect(response.headers.get('content-range')).toBe('bytes */11');
  });

  it('falls back to an octet stream when the source had no type', () => {
    const untyped: CacheRecord<MediaValue> = {
      key: '/user/file',
      value: { blob: new Blob(['hello']), mime: '', etag: null },
      size: 5,
      savedAt: 1,
      accessedAt: 1,
    };
    const response = mediaResponse(untyped, new Request('https://example.test/user/file'));
    expect(response.headers.get('content-type')).toBe('application/octet-stream');
  });
});
