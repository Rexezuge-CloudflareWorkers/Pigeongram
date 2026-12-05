/**
Base64 for the byte payloads the bridge carries.

The bridge is JSON, so the Diffie-Hellman values, the signalling packets, a
callback button's data and an album manifest all travel as text. The codec
itself lives in `@pigeongram/shared` so the SPA and the engine use one
implementation; this module is the engine's name for it, kept so a call site
still imports `./base64` and the contract (`null` for malformed input) is
stated where the caller can read it.
*/

import { decodeBase64 as decode, encodeBase64 as encode } from '@pigeongram/shared';

/**
Decodes a base64 string into bytes, or `null` when it is not base64 at all.
*/
export function decodeBase64(value: string): Uint8Array | null {
  return decode(value);
}

/**
Encodes bytes as base64.
*/
export function encodeBase64(bytes: Uint8Array): string {
  return encode(bytes);
}
