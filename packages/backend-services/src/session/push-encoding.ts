import { textBytes } from '@pigeongram/shared';

/**
The two byte encodings Web Push needs, taken from the shared codec.

The VAPID key, the subscription's `p256dh`/`auth` and the encrypted payload
all cross JSON as base64url, while the JWT's signing input is UTF-8 text. The
implementation lives in `@pigeongram/shared` so the SPA's call envelope and
this module cannot drift in how they treat padding.
*/

/**
UTF-8 bytes, for the JWT signing input and the payload record.
*/
export function pushText(value: string): Uint8Array {
  return textBytes(value);
}

export { base64UrlToBytes, concatBytes, bytesToBase64Url } from '@pigeongram/shared';
