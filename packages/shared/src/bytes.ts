/**
The byte and text-encoding helpers both ends of the bridge need.

Base64 appears wherever a payload has to cross JSON: a callback button's
opaque data, an album manifest, the call's Diffie-Hellman values and
signalling packets, a VAPID key, a push subscription. Each of those used to
carry its own copy of the same codec, and the copies had drifted in how they
treated padding and malformed input.

The two alphabets stay separate on purpose:

- **Standard base64** (`encodeBase64`/`decodeBase64`) is the padded form the
  family codec produces, and a decoder that refuses anything but that shape.
- **base64url** (`bytesToBase64Url`/`base64UrlToBytes`) is the unpadded,
  URL-safe alphabet Web Push and the album manifest use.

`concatBytes` lives here too because the call envelope's key schedule and the
push record both join byte strings, and neither needs its own loop.
*/

import { base64ToBytes, bytesToBase64 } from '@rexezuge/shared';

/**
Encodes bytes as padded standard base64.
*/
export function encodeBase64(bytes: Uint8Array): string {
  return bytesToBase64(bytes);
}

/**
Decodes padded standard base64, or `null` when the input is not that shape.

The guard runs first because `atob` accepts some strings it should not (it
ignores whitespace), and `null` is the answer every bridge caller expects.
*/
export function decodeBase64(value: string): Uint8Array | null {
  if (value.length % 4 !== 0 || !/^[A-Z0-9+/]*={0,2}$/i.test(value)) return null;
  try {
    return base64ToBytes(value);
  } catch {
    return null;
  }
}

/**
Encodes bytes as unpadded base64url.
*/
export function bytesToBase64Url(bytes: Uint8Array): string {
  return encodeBase64(bytes).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

/**
Decodes unpadded (or padded) base64url, or `null` when the input is not one.
*/
export function base64UrlToBytes(value: string): Uint8Array | null {
  if (!/^[\w-]*={0,2}$/.test(value) || value.length % 4 === 1) return null;
  const normalized = value.replaceAll('-', '+').replaceAll('_', '/');
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
  return decodeBase64(padded);
}

/**
Concatenates byte arrays into one buffer.
*/
export function concatBytes(...parts: readonly Uint8Array[]): Uint8Array {
  let length = 0;
  for (const part of parts) length += part.length;
  const out = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/**
UTF-8 bytes of a string, for signing inputs and record bodies.
*/
export function textBytes(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}
