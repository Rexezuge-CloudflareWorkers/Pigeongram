/**
The VAPID public key the browser subscribed with.

It is a build-time `VITE_*` variable: public by design, safe to inline in
the bundle, and paired with the worker's private key secret. An absent or
malformed key disables the notification toggle rather than presenting a
switch that cannot work.
*/

import { base64UrlToBytes } from '@pigeongram/shared';

/**
A raw uncompressed P-256 point: `0x04 | X (32) | Y (32)`.
*/
const PUBLIC_KEY_BYTES = 65;

export function vapidPublicKey(): Uint8Array<ArrayBuffer> | null {
  const value = import.meta.env.VITE_VAPID_PUBLIC_KEY;
  if (typeof value !== 'string' || value.length === 0) return null;
  const decoded = base64UrlToBytes(value);
  if (decoded === null || decoded.length !== PUBLIC_KEY_BYTES || decoded[0] !== 4) return null;
  // Copied into a plain buffer: the browser APIs that take the key want an
  // `ArrayBuffer`-backed view, not one over a shared pool.
  return new Uint8Array(decoded);
}
