/**
The privacy-settings half of the RPC contract, split from `rpc-types.ts`
so that module stays under the god-file cap. `rpc-types.ts` re-exports
it, so the method union and its shapes still come from one place. Split
out like `authorization-types.ts` and `story-types.ts`.

A privacy key names one thing other people may or may not learn about
the account — who sees the last-seen time, who may call, who may add the
account to a group — and a privacy setting answers with a preset
choice plus the individual users excepted from it in either direction.
There are no dates in this half of the contract: the ids are marked
peer ids like everywhere else on the bridge (a user exception is its
positive id), and the key and choice words are the bridge's own, mapped
onto Telegram's `inputPrivacyKey*` and `privacyValue*` constructors
engine-side.
*/

import type { ChatDto, PeerId } from './types';

/**
One privacy-covered fact about the account, in the bridge's own words.
The engine maps each word onto Telegram's key constructor:
`lastSeen` → `inputPrivacyKeyStatusTimestamp`, `profilePhoto` →
`inputPrivacyKeyProfilePhoto`, `phoneNumber` →
`inputPrivacyKeyPhoneNumber`, `bio` → `inputPrivacyKeyAbout`,
`forwardedMessages` → `inputPrivacyKeyForwards`, `voiceCalls` →
`inputPrivacyKeyPhoneCall`, `p2pCalls` → `inputPrivacyKeyPhoneP2P` and
`groupInvites` → `inputPrivacyKeyChatInvite`.
*/
export type PrivacyKey =
  'lastSeen' | 'profilePhoto' | 'phoneNumber' | 'bio' | 'forwardedMessages' | 'voiceCalls' | 'p2pCalls' | 'groupInvites';

/**
Who a privacy key's preset lets through, in the bridge's own words.
`premium` is valid only for the `groupInvites` key — Telegram offers
the premium-only invite setting for no other key — and the engine
refuses it for every other key before Telegram is touched.
*/
export type PrivacyChoice = 'everyone' | 'contacts' | 'nobody' | 'premium' | 'closeFriends';

/**
One key's setting as the bridge carries it: the preset `choice` and the
users excepted from it in either direction, as full chat DTOs so the
SPA can render a name-and-avatar row for an exception without a second
read. An exception user Telegram's answer did not describe is omitted
engine-side rather than rendered as a name the bridge never saw.
*/
export interface PrivacySettingsDto {
  key: PrivacyKey;
  choice: PrivacyChoice;
  allowUsers: ChatDto[];
  disallowUsers: ChatDto[];
}

/**
Reads one key's setting. A read, so it may ride a batch — it is a plain
read that touches no account state.
*/
export interface GetPrivacyParams {
  key: PrivacyKey;
}

export interface GetPrivacyResult {
  settings: PrivacySettingsDto;
}

/**
Rewrites one key's setting: the preset `choice` plus the exception
users in each direction, named by their marked peer ids and resolved
server-side like every peer on the bridge. A write, so it never rides
a batch. The engine answers the fresh setting mapped from Telegram's
returned rules — no re-read — and no echo event exists: Telegram sends
no privacy update, so another tab picks the change up on its next read
of the key.
*/
export interface SetPrivacyParams {
  key: PrivacyKey;
  choice: PrivacyChoice;
  allowUserIds: PeerId[];
  disallowUserIds: PeerId[];
}

export interface SetPrivacyResult {
  settings: PrivacySettingsDto;
}
