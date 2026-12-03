import { deriveSharedKey, keyFingerprint } from './dh';
import type { DhConfig } from './dh';
import { sha256 } from './hash';

/**
The key establishment of a call.

Both peers end up with the same key and the same fingerprint of it, and
each of them can check that the value the other side sent is the one it
committed to. This module is that check, so the controller only has to say
*when* it happens.
*/

/**
What a peer sends along with the key exchange.

The role is explicit: the caller has nothing to check against — it sends
the commitment and learns the fingerprint — while the callee must have both
of the caller's values, so a missing one is a refusal rather than a skipped
check.
*/
type KeyOptions =
  | {
      /**
      This side is the caller.
      */
      role: 'caller';
      /**
      The public parameters of the exchange.
      */
      config: DhConfig;
      /**
      This side's private exponent.
      */
      secret: bigint;
      /**
      The other side's public value.
      */
      peerValue: Uint8Array;
    }
  | {
      /**
      This side is the callee.
      */
      role: 'callee';
      /**
      The public parameters of the exchange.
      */
      config: DhConfig;
      /**
      This side's private exponent.
      */
      secret: bigint;
      /**
      The other side's public value.
      */
      peerValue: Uint8Array;
      /**
      The commitment the caller sent. The caller's public value must hash
      to it, so a callee without one refuses the exchange.
      */
      commitment: Uint8Array | null;
      /**
      The fingerprint the server relayed. It must be the fingerprint of the
      derived key, so a callee without one refuses the exchange.
      */
      expectedFingerprint: string | null;
    };

/**
The key the two peers share, and its fingerprint.
*/
interface EstablishedKey {
  key: Uint8Array;
  fingerprint: string;
}

/**
Derives the shared key and checks it against everything the other side
committed to.

The caller has nothing to check: it produced the commitment and the
fingerprint. The callee checks both, and a missing commitment or
fingerprint is a refusal — never a silently skipped check.
*/
export async function establishKey(options: KeyOptions): Promise<EstablishedKey> {
  if (options.role === 'callee') {
    if (!options.commitment || options.commitment.length === 0) {
      throw new Error("The Peer's Key Exchange Value Does Not Match Its Commitment");
    }
    const hash = await sha256(options.peerValue);
    if (!sameBytes(hash, options.commitment)) {
      throw new Error("The Peer's Key Exchange Value Does Not Match Its Commitment");
    }
  }
  const key = await deriveSharedKey(options.config, options.secret, options.peerValue);
  const fingerprint = await keyFingerprint(key);
  if (options.role === 'callee' && options.expectedFingerprint !== fingerprint) {
    throw new Error('The Key Fingerprint Does Not Match');
  }
  return { key, fingerprint };
}

/**
Whether two byte arrays are the same.
*/
function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (const [index, element] of a.entries()) {
    difference |= element ^ b[index];
  }
  return difference === 0;
}
