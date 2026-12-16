import type { PrivacyChoice, PrivacyKey } from '../rpc-types';
import { EngineError } from './errors';
import { requirePeerId } from './params';

/**
Validation for the privacy settings' bridge parameters, split from
`privacy.ts` so that module stays under the god-file cap. The keys and
choices are closed vocabularies, so an unknown word is a 400 here
rather than a refusal from Telegram.
*/

/**
The keys the bridge exposes, validated before Telegram is touched.
*/
const PRIVACY_KEYS: readonly PrivacyKey[] = [
  'lastSeen',
  'profilePhoto',
  'phoneNumber',
  'bio',
  'forwardedMessages',
  'voiceCalls',
  'p2pCalls',
  'groupInvites',
];

const PRIVACY_CHOICES: readonly PrivacyChoice[] = ['everyone', 'contacts', 'nobody', 'premium', 'closeFriends'];

/**
How many exception users one list may name. A privacy picker holds a
shortlist, not a directory; 100 mirrors the bridge's other per-call
caps (a forward's messages, a dialog page) and keeps one bridge call
from becoming a fan-out of resolutions — Telegram would refuse a
longer rule list with `PRIVACY_TOO_LONG` in any case.
*/
const MAX_PRIVACY_EXCEPTION_USERS = 100;

/**
A bridge key, or a 400: an unknown key never reaches Telegram.
*/
export function requirePrivacyKey(value: unknown): PrivacyKey {
  if (typeof value !== 'string' || !(PRIVACY_KEYS as readonly string[]).includes(value)) {
    throw new EngineError('key must be a known privacy key', 400);
  }
  return value as PrivacyKey;
}

/**
A bridge choice, or a 400: an unknown choice never reaches Telegram.
*/
export function requirePrivacyChoice(value: unknown): PrivacyChoice {
  if (typeof value !== 'string' || !(PRIVACY_CHOICES as readonly string[]).includes(value)) {
    throw new EngineError('choice must be a known privacy choice', 400);
  }
  return value as PrivacyChoice;
}

/**
One exception list: marked peer ids, de-duplicated and bounded. An
absent list is empty; anything else malformed is a 400 naming the
field, checked with the same marked-id rule `requirePeerId` makes.
*/
export function requireExceptionIds(value: unknown, field: 'allowUserIds' | 'disallowUserIds'): number[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    throw new EngineError(`${field} must be an array of marked Telegram peer ids`, 400);
  }
  if (value.length > MAX_PRIVACY_EXCEPTION_USERS) {
    throw new EngineError(`${field} must hold at most ${MAX_PRIVACY_EXCEPTION_USERS} peer ids`, 400);
  }
  const ids = value.map((entry) => {
    try {
      return requirePeerId(entry);
    } catch {
      throw new EngineError(`${field} must hold marked Telegram peer ids`, 400);
    }
  });
  return [...new Set(ids)];
}
