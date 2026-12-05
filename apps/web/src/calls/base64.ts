import { decodeBase64, encodeBase64 } from '@pigeongram/shared';

/**
Base64 for the byte payloads a call carries.

The Diffie-Hellman values are 256-byte numbers and the signalling packets
are opaque, so they travel as text. The codec lives in
`@pigeongram/shared`, which the engine imports too, so the two ends cannot
drift on padding or on what counts as malformed.
*/

/**
Decodes a base64 string into bytes, or returns `null` when it is not
base64 at all.
*/
export function fromBase64(value: string): Uint8Array | null {
  return decodeBase64(value);
}

/**
Encodes bytes as base64.
*/
export function toBase64(bytes: Uint8Array): string {
  return encodeBase64(bytes);
}
