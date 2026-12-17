import type { GetPrivacyResult, PrivacyKey, PrivacySettingsDto, RpcBatchCall, SetPrivacyParams, SetPrivacyResult } from '../types';
import { failureText } from '../failure';
import { t } from '../i18n';
import { batchResult, rpc, rpcBatch } from './request';

/**
The privacy half of the bridge client: who may learn each fact about the
account, read one key at a time or all eight in one batch, and rewritten
one key at a time. The read is batch-whitelisted (it touches no account
state); the write never rides a batch, because a batch runs its calls
concurrently and a rewrite has no defined completion order against its
neighbours.
*/

/**
The keys in the order the settings screen lists them: from the most
visible fact about the account to the least.
*/
export const PRIVACY_KEYS: readonly PrivacyKey[] = [
  'lastSeen',
  'profilePhoto',
  'phoneNumber',
  'bio',
  'forwardedMessages',
  'voiceCalls',
  'p2pCalls',
  'groupInvites',
];

/**
One key's answer to the batch read: the setting when Telegram answered,
or why it did not. A failed key never fails its neighbours — the batch
reports per call, and this shape keeps that isolation honest all the way
to the screen, where each row retries on its own.
*/
interface PrivacySettingsEntry {
  key: PrivacyKey;
  settings: PrivacySettingsDto | null;
  error: string | null;
}

export const getPrivacy = async (key: PrivacyKey): Promise<PrivacySettingsDto> => {
  const result = await rpc<GetPrivacyResult>('getPrivacy', { key });
  return result.settings;
};

/**
Every key's setting in one request: one Durable Object event, eight
concurrent Telegram reads over the one connection. A call that fails is
captured per key through `batchResult`'s thrown error, so one broken
read leaves seven settings on screen and one retryable row; a batch
that never ran at all (a dead network, a refused request) marks every
key with that failure instead of rejecting, so the section's per-key
state is the only shape a reader of this answer ever has to handle.
*/
export async function fetchPrivacySettings(): Promise<PrivacySettingsEntry[]> {
  const calls: RpcBatchCall[] = PRIVACY_KEYS.map((key) => ({ method: 'getPrivacy', params: { key } }));
  let outcomes;
  try {
    outcomes = await rpcBatch(calls);
  } catch (failure: unknown) {
    return PRIVACY_KEYS.map((key) => ({ key, settings: null, error: failureText(failure) }));
  }
  return PRIVACY_KEYS.map((key, index) => {
    try {
      const result = batchResult<GetPrivacyResult>(outcomes[index], t('privacy.loadFailed', 'Privacy Settings Could Not Be Loaded.'));
      return { key, settings: result.settings, error: null };
    } catch (failure: unknown) {
      return { key, settings: null, error: failureText(failure) };
    }
  });
}

/**
Rewrites one key's setting. The answer is the setting as Telegram now
holds it, mapped engine-side from the returned rules — the caller folds
the answer rather than guessing ahead of it, so the write is
answer-first like the member and invite-link writes.
*/
export const setPrivacy = async (params: SetPrivacyParams): Promise<PrivacySettingsDto> => {
  const result = await rpc<SetPrivacyResult>('setPrivacy', { ...params });
  return result.settings;
};
