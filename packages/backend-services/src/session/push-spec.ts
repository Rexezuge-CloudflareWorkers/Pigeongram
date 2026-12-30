/**
Validation of the one body a device sends to subscribe to push.

The bridge's other parsers are shared between the edge and the engine
because they read streams. This body is a small JSON object, so the engine
validates it once and the edge only forwards it. The rules matter for two
reasons: a malformed key would fail inside the crypto layer with an opaque
error, and a browser-supplied URL is used by the engine's outbound `fetch`.
The URL is therefore required to be a public HTTPS origin with no
credentials or IP literal — a push service is always such a URL, so the
check costs nothing in compatibility and closes the obvious SSRF shapes.

The Android shell subscribes with an `fcm:<registration-token>` endpoint and
the same key fields. That transport never fetches the endpoint: it encrypts
for the key and posts to Google's fixed FCM URL with the token in the body.
*/

import type { PushSubscriptionDto } from '../types';
import { EngineError } from './errors';
import { base64UrlToBytes } from './push-encoding';

const MAX_ENDPOINT_LENGTH = 1024;
const UA_PUBLIC_KEY_BYTES = 65;
const AUTH_SECRET_BYTES = 16;
const FCM_PREFIX = 'fcm:';
const FCM_TOKEN = /^[\w:-]+$/i;

function invalid(detail: string): EngineError {
  return new EngineError(`Invalid push subscription: ${detail}`, 400, 'validation');
}

/**
A hostname a push service is allowed to have: at least two labels, and an
alphabetic top-level label.

`new URL` normalizes some alternative IPv4 spellings (`0x7f.1`,
`2130706433`) but not all, and a name that resolves through the local
resolver (`.local`, `.internal`, a bare host) is not a push service either.
Requiring a dot and an alphabetic last label closes the shapes a browser would
still hand over as text. The IP-literal checks below catch the rest.
*/
const PUBLIC_HOSTNAME = /^(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z][a-z\d-]*$/i;

/**
The special-use top-level labels a push service never has: they resolve only
through the local resolver (mDNS, a home router, an operator intranet) or are
reserved by the standards and are not reachable from the public edge.
*/
const LOCAL_TOP_LEVEL = new Set([
  'local',
  'localhost',
  'internal',
  'intranet',
  'lan',
  'home',
  'corp',
  'test',
  'invalid',
  'example',
  'onion',
]);

function isIpLiteral(hostname: string): boolean {
  if (/^\[[0-9a-f:.]+\]$/i.test(hostname) || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname)) return true;
  // A single decimal label (`https://2130706433/`) is an integer address in
  // the URL parser's eyes on some engines and a hostname on others.
  return /^\d+$/.test(hostname);
}

/**
The endpoint's host is a public name, or the input is refused.

`localhost` is spelled out because it is the one single-label name a browser
resolves locally and the parser keeps as-is; everything else must look like a
dotted public name whose last label is not a special-use one.
*/
function isPublicHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || !PUBLIC_HOSTNAME.test(host)) return false;
  const topLevel = host.slice(host.lastIndexOf('.') + 1);
  return !LOCAL_TOP_LEVEL.has(topLevel);
}

/**
Parses a `PushSubscription.toJSON()` body into the bridge's DTO.

An absent `expirationTime` is normal — most browsers never set one — and a
value that is not a finite number is rejected rather than silently stored.
*/
export function parsePushSubscription(input: Record<string, unknown>): PushSubscriptionDto {
  const { endpoint, keys, expirationTime } = input;
  if (typeof endpoint !== 'string' || endpoint.length === 0 || endpoint.length > MAX_ENDPOINT_LENGTH) {
    throw invalid('endpoint');
  }
  if (endpoint.startsWith(FCM_PREFIX)) {
    const token = endpoint.slice(FCM_PREFIX.length);
    if (token.length === 0 || token.length > MAX_ENDPOINT_LENGTH - FCM_PREFIX.length || !FCM_TOKEN.test(token)) {
      throw invalid('endpoint');
    }
  } else {
    validateWebEndpoint(endpoint);
  }
  const keyPair = parseKeys(keys);
  const expires = expirationTime === undefined || expirationTime === null ? null : expirationTime;
  if (expires !== null && (typeof expires !== 'number' || !Number.isFinite(expires))) throw invalid('expirationTime');
  return { endpoint, keys: keyPair, expirationTime: expires };
}

function validateWebEndpoint(endpoint: string): void {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw invalid('endpoint');
  }
  if (
    url.protocol !== 'https:' ||
    url.username !== '' ||
    url.password !== '' ||
    isIpLiteral(url.hostname) ||
    !isPublicHost(url.hostname) ||
    url.hash !== ''
  ) {
    throw invalid('endpoint');
  }
}

function parseKeys(keys: unknown): { p256dh: string; auth: string } {
  if (typeof keys !== 'object' || keys === null || Array.isArray(keys)) throw invalid('keys');
  const { p256dh, auth } = keys as Record<string, unknown>;
  if (typeof p256dh !== 'string' || typeof auth !== 'string') throw invalid('keys');
  if (base64UrlToBytes(p256dh)?.length !== UA_PUBLIC_KEY_BYTES) throw invalid('p256dh');
  if (base64UrlToBytes(auth)?.length !== AUTH_SECRET_BYTES) throw invalid('auth');
  return { p256dh, auth };
}
