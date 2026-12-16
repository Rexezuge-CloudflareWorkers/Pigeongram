import { User } from '@mtcute/core';
import type { tl } from '@mtcute/core';
import type { TelegramClient } from '@mtcute/core/client.js';
import type { GetPrivacyResult, PrivacyChoice, PrivacyKey, PrivacySettingsDto, SetPrivacyResult } from '../rpc-types';
import { toChatDto } from './dto-chat';
import { EngineError } from './errors';
import { log } from './log';
import { requireExceptionIds, requirePrivacyChoice, requirePrivacyKey } from './privacy-params';
import type { PartialMethodTable } from './rpc-methods';

/**
The account's privacy settings: read one key's preset and its exception
users, or rewrite them.

mtcute has no high-level privacy read, so both are raw TL calls
(`account.getPrivacy` / `account.setPrivacy`), like the authorization
calls in `authorizations.ts`. Exception users are resolved server-side
like every peer on the bridge — no access hash crosses it.

The write is a read-modify-write: `account.setPrivacy` replaces a key's
whole rule list, so the chat-participant, bot and contacts-exclusion
rules the current list carries are read first and carried into the
write verbatim (their raw→input conversion is field-identical)
instead of being silently dropped by a preset or exception change.
Those rules are not surfaced in the DTO — only the preset and the user
exceptions are — they ride along untouched.

Unverified live until M1: the rule-shape assumptions this mapping
makes — exactly one recognisable preset rule per list, exception users
carried in `users[]` beside the ids the rules name, and a
chat-participant rule's `chats` ids copied verbatim as Telegram sent
them.

`setPrivacy` is answer-first with no echo event: Telegram sends no
privacy update, so the write answers the fresh setting mapped from
Telegram's returned rules, and another tab picks the change up on its
next read of the key.
*/

/**
One key's setting as the bridge carries it, mapped from Telegram's
returned rules.

The response's `users[]` are the users the rules apply to, and
`toChatDto` takes a high-level peer — which `resolvePeer` cannot
hand back (it resolves to an input peer). So the DTO is built straight
from the raw users the answer carried, the `contacts.ts` route: the
raw user whose id a rule names, wrapped as a `User`. A rule id with no
matching raw user — absent from `users[]`, or present only as an empty
placeholder — is omitted: the bridge never renders a row for a user it
cannot describe.
*/
export function toPrivacySettingsDto(raw: tl.account.RawPrivacyRules, key: PrivacyKey): PrivacySettingsDto {
  return {
    key,
    choice: privacyChoiceOf(raw.rules),
    allowUsers: exceptionUsers(raw, 'privacyValueAllowUsers'),
    disallowUsers: exceptionUsers(raw, 'privacyValueDisallowUsers'),
  };
}

/**
Reads one key's setting: one raw call, mapped to the DTO.
*/
export async function getPrivacy(client: TelegramClient, params: Record<string, unknown>): Promise<GetPrivacyResult> {
  const key = requirePrivacyKey(params.key);
  log.info('privacy.get', { key });
  const raw = await client.call({ _: 'account.getPrivacy', key: inputPrivacyKey(key) });
  return { settings: toPrivacySettingsDto(raw, key) };
}

/**
Rewrites one key's setting and answers the fresh state from Telegram's
returned rules — no re-read.

The current list is read first so its chat-participant and bot rules
survive the rewrite (see the module note): the new list is
`[preset, allowUsers?, disallowUsers?, ...preserved]`. `premium` is
valid only for the `groupInvites` key, and every exception user is
resolved server-side before Telegram is touched, so a self or
non-user exception is a 400 here rather than a refusal from Telegram.
*/
export async function setPrivacy(client: TelegramClient, params: Record<string, unknown>): Promise<SetPrivacyResult> {
  const key = requirePrivacyKey(params.key);
  const choice = requirePrivacyChoice(params.choice);
  if (choice === 'premium' && key !== 'groupInvites') {
    throw new EngineError('premium is only valid for group invites', 400);
  }
  const allowIds = requireExceptionIds(params.allowUserIds, 'allowUserIds');
  const disallowIds = requireExceptionIds(params.disallowUserIds, 'disallowUserIds');
  const allowSet = new Set(allowIds);
  if (disallowIds.some((id) => allowSet.has(id))) {
    throw new EngineError('allowUserIds and disallowUserIds must not overlap', 400);
  }
  const [allowUsers, disallowUsers] = await Promise.all([
    Promise.all(allowIds.map((id) => toInputPrivacyUser(client, id))),
    Promise.all(disallowIds.map((id) => toInputPrivacyUser(client, id))),
  ]);
  log.info('privacy.set', { key, choice, allowCount: allowIds.length, disallowCount: disallowIds.length });
  const current = await client.call({ _: 'account.getPrivacy', key: inputPrivacyKey(key) });
  const rules: tl.TypeInputPrivacyRule[] = [
    presetRule(choice),
    ...(allowUsers.length > 0 ? [{ _: 'inputPrivacyValueAllowUsers' as const, users: allowUsers }] : []),
    ...(disallowUsers.length > 0 ? [{ _: 'inputPrivacyValueDisallowUsers' as const, users: disallowUsers }] : []),
    ...preservedPrivacyRules(current.rules),
  ];
  const updated = await client.call({ _: 'account.setPrivacy', key: inputPrivacyKey(key), rules });
  return { settings: toPrivacySettingsDto(updated, key) };
}

/**
The preset a rule list carries, in the bridge's words. The first
recognisable preset wins; a list carrying none of them falls back to
`everyone`, Telegram's own default for a key nobody has set — a
rule-shape assumption that stays unverified live until M1. A list
whose only preset-shaped rule is `privacyValueDisallowContacts`
likewise reads as `everyone` here, while the rule itself is preserved
behind the write (see `preservedPrivacyRules`).
*/
function privacyChoiceOf(rules: readonly tl.TypePrivacyRule[]): PrivacyChoice {
  for (const rule of rules) {
    const choice = PRIVACY_CHOICE_BY_RULE[rule._];
    if (choice !== undefined) return choice;
  }
  return 'everyone';
}

const PRIVACY_CHOICE_BY_RULE: Partial<Record<tl.TypePrivacyRule['_'], PrivacyChoice>> = {
  privacyValueAllowAll: 'everyone',
  privacyValueAllowContacts: 'contacts',
  privacyValueAllowCloseFriends: 'closeFriends',
  privacyValueAllowPremium: 'premium',
  privacyValueDisallowAll: 'nobody',
};

/**
The exception users one kind of rule names, as chat DTOs, in the
rules' order and without repeats.
*/
function exceptionUsers(
  raw: tl.account.RawPrivacyRules,
  ruleKind: 'privacyValueAllowUsers' | 'privacyValueDisallowUsers',
): PrivacySettingsDto['allowUsers'] {
  const byId = new Map<number, tl.RawUser>();
  for (const user of raw.users) {
    if (user._ === 'user') byId.set(user.id, user);
  }
  const seen = new Set<number>();
  const users: PrivacySettingsDto['allowUsers'] = [];
  for (const rule of raw.rules) {
    if (rule._ !== ruleKind) continue;
    for (const userId of rule.users) {
      if (seen.has(userId)) continue;
      seen.add(userId);
      const rawUser = byId.get(userId);
      if (rawUser !== undefined) users.push(toChatDto(new User(rawUser)));
    }
  }
  return users;
}

/**
The current list's chat-participant, bot and contacts-exclusion
rules, carried into a write verbatim: the raw→input conversion is
field-identical (a chat-participant rule's `chats` are Telegram's
verbatim chat/channel ids, copied as sent, never re-marked), so a
preset or exception change never silently drops them.
*/
function preservedPrivacyRules(rules: readonly tl.TypePrivacyRule[]): tl.TypeInputPrivacyRule[] {
  const preserved: tl.TypeInputPrivacyRule[] = [];
  for (const rule of rules) {
    switch (rule._) {
      case 'privacyValueAllowChatParticipants': {
        preserved.push({ _: 'inputPrivacyValueAllowChatParticipants', chats: [...rule.chats] });
        break;
      }
      case 'privacyValueDisallowChatParticipants': {
        preserved.push({ _: 'inputPrivacyValueDisallowChatParticipants', chats: [...rule.chats] });
        break;
      }
      case 'privacyValueAllowBots': {
        preserved.push({ _: 'inputPrivacyValueAllowBots' });
        break;
      }
      case 'privacyValueDisallowBots': {
        preserved.push({ _: 'inputPrivacyValueDisallowBots' });
        break;
      }
      case 'privacyValueDisallowContacts': {
        preserved.push({ _: 'inputPrivacyValueDisallowContacts' });
        break;
      }
    }
  }
  return preserved;
}

/**
Telegram's key constructor for a bridge key, built fresh per call.
*/
function inputPrivacyKey(key: PrivacyKey): tl.TypeInputPrivacyKey {
  return { ...INPUT_PRIVACY_KEYS[key] };
}

const INPUT_PRIVACY_KEYS: Record<PrivacyKey, tl.TypeInputPrivacyKey> = {
  lastSeen: { _: 'inputPrivacyKeyStatusTimestamp' },
  profilePhoto: { _: 'inputPrivacyKeyProfilePhoto' },
  phoneNumber: { _: 'inputPrivacyKeyPhoneNumber' },
  bio: { _: 'inputPrivacyKeyAbout' },
  forwardedMessages: { _: 'inputPrivacyKeyForwards' },
  voiceCalls: { _: 'inputPrivacyKeyPhoneCall' },
  p2pCalls: { _: 'inputPrivacyKeyPhoneP2P' },
  groupInvites: { _: 'inputPrivacyKeyChatInvite' },
};

/**
Telegram's preset rule for a bridge choice.
*/
function presetRule(choice: PrivacyChoice): tl.TypeInputPrivacyRule {
  return { ...PRESET_RULES[choice] };
}

const PRESET_RULES: Record<PrivacyChoice, tl.TypeInputPrivacyRule> = {
  everyone: { _: 'inputPrivacyValueAllowAll' },
  contacts: { _: 'inputPrivacyValueAllowContacts' },
  nobody: { _: 'inputPrivacyValueDisallowAll' },
  premium: { _: 'inputPrivacyValueAllowPremium' },
  closeFriends: { _: 'inputPrivacyValueAllowCloseFriends' },
};

/**
One exception user as Telegram wants it in a rule: a full `inputUser`.
The peer is resolved server-side like every peer on the bridge; the
account itself and any non-user are refused 400 here. An
`inputPeerUserFromMessage` (or mtcute's dummy min peer) carries no
full access hash an `inputUser` could hold, so it is refreshed with a
forced resolve — the cache bypass `peers.ts` heals through — and a
user that still cannot be resolved in full is refused rather than
sent in a form Telegram would reject.
*/
async function toInputPrivacyUser(client: TelegramClient, peerId: number): Promise<tl.RawInputUser> {
  let peer = await client.resolvePeer(peerId);
  if (peer._ === 'inputPeerSelf') {
    throw new EngineError('The account itself cannot be a privacy exception', 400);
  }
  if (peer._ === 'inputPeerUserFromMessage' || peer._ === 'mtcute.dummyInputPeerMinUser') {
    try {
      peer = await client.resolvePeer(peerId, true);
    } catch {
      throw new EngineError('A privacy exception user could not be resolved to a full user peer', 400);
    }
    if (peer._ === 'inputPeerSelf') {
      throw new EngineError('The account itself cannot be a privacy exception', 400);
    }
  }
  if (peer._ !== 'inputPeerUser') {
    throw new EngineError('Only users can be privacy exceptions', 400);
  }
  return { _: 'inputUser', userId: peer.userId, accessHash: peer.accessHash };
}

/**
The privacy methods' place in the bridge table, in the authorizations'
shape: the read may ride a batch, the write never does.
*/
export const privacyRpcMethods = {
  getPrivacy: {
    // The setting read is a plain read: it touches no account state,
    // so it may ride a batch.
    readOnly: true,
    run: async (context, params) => getPrivacy(context.client, params),
  },

  setPrivacy: {
    // Rewriting a privacy rule changes what other people may learn
    // about the account, so the write stays out of a batch like every
    // other write.
    readOnly: false,
    run: async (context, params) => setPrivacy(context.client, params),
  },
} as const satisfies PartialMethodTable;
