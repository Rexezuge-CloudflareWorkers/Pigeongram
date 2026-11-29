import type { CacheRecord } from './db';

/**
The byte half of the cache, kept free of the SPA's store so the service
worker can import it without pulling React into its bundle.

The worker intercepts only the three account media routes and stores the
bytes itself, under the same cap and freshness window as the structured
projections. Nothing else in `/user/*` is ever cached, and the worker still
forwards every navigation to the Access edge.
*/

export interface MediaValue {
  blob: Blob;
  mime: string;
  etag: string | null;
}

function baseHeaders(value: MediaValue): Headers {
  const headers = new Headers({
    'Content-Type': value.mime || 'application/octet-stream',
    'Accept-Ranges': 'bytes',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'X-Content-Type-Options': 'nosniff',
  });
  if (value.etag !== null) headers.set('ETag', value.etag);
  return headers;
}

/**
Answers a media request from a stored Blob, including byte ranges. A video
that was fetched once can seek offline; a 416 keeps the browser's own range
protocol honest.
*/
export function mediaResponse(record: CacheRecord<MediaValue>, request: Request): Response {
  const value = record.value;
  const size = value.blob.size;
  const headers = baseHeaders(value);
  const range = request.headers.get('range');
  if (range === null) {
    headers.set('Content-Length', String(size));
    return new Response(value.blob, { status: 200, headers });
  }

  const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  const suffix = match !== null && match[1] === '' && match[2] !== '';
  let start = match === null ? NaN : suffix ? 0 : Number(match[1]);
  let end = match === null ? NaN : match[2] === '' ? size - 1 : Number(match[2]);
  if (suffix && match !== null) {
    start = Math.max(0, size - Number(match[2]));
    end = size - 1;
  }
  if (!Number.isInteger(start) || !Number.isInteger(end) || start >= size || start > end) {
    headers.set('Content-Range', `bytes */${size}`);
    return new Response(null, { status: 416, headers });
  }
  end = Math.min(end, size - 1);
  const body = value.blob.slice(start, end + 1, value.mime || undefined);
  headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
  headers.set('Content-Length', String(body.size));
  return new Response(body, { status: 206, headers });
}
