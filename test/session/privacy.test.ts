import { Long } from '@mtcute/core';
import type { tl } from '@mtcute/core';
import type { TelegramClient } from '@mtcute/core/client.js';
import { describe, expect, it } from 'vitest';
import { EngineError } from '../../packages/backend-services/src/session/errors';
import { getPrivacy, privacyRpcMethods, setPrivacy, toPrivacySettingsDto } from '../../packages/backend-services/src/session/privacy';
import { rpcErrorToEngineError } from '../../packages/backend-services/src/session/rpc-errors';
import type { PrivacyChoice, PrivacyKey } from '../../packages/shared/src/privacy-types';

/**
The account's privacy settings: Telegram's raw rule list mapped onto the
bridge DTO, the read that names a key before Telegram is touched, and the
read-modify-write that rewrites a key while carrying its chat-participant,
bot and contacts-exclusion rules across verbatim. Exception users are
resolved server-side like every peer on the bridge, so the refusals the
write makes before any TL call — a premium preset on the wrong key, an
overlap, a self or non-user exception — are pinned here beside the exact
rule list a successful write sends.
*/

function rawUser(id: number, firstName: string): tl.RawUser {
  return {
    _: 'user',
    id,
    self: false,
    contact: false,
    mutualContact: false,
    deleted: false,
    bot: false,
    botChatHistory: false,
    botNochats: false,
    verified: false,
    restricted: false,
    min: false,
    firstName,
    lastName: undefined,
    username: undefined,
    accessHash: Long.fromNumber(9000 + id),
    status: undefined,
  } as unknown as tl.RawUser;
}

function privacyRules(overrides: Partial<tl.account.RawPrivacyRules> = {}): tl.account.RawPrivacyRules {
  return {
    _: 'account.privacyRules',
    rules: [],
    chats: [],
    users: [],
    ...overrides,
  };
}

interface RecordedCall {
  _: string;
  key?: tl.TypeInputPrivacyKey;
  rules?: tl.TypeInputPrivacyRule[];
}

interface ResolveCall {
  id: number;
  force?: boolean;
}

interface FakeClientOptions {
  getAnswers?: tl.account.RawPrivacyRules[];
  setAnswer?: tl.account.RawPrivacyRules;
  resolvePeer?: (id: number, force?: boolean) => Promise<tl.TypeInputPeer>;
}

function inputUser(userId: number): tl.RawInputUser {
  return { _: 'inputUser', userId, accessHash: Long.fromNumber(9000 + userId) };
}

function fakeClient(options: FakeClientOptions = {}): {
  client: TelegramClient;
  calls: RecordedCall[];
  resolves: ResolveCall[];
} {
  const calls: RecordedCall[] = [];
  const resolves: ResolveCall[] = [];
  const getAnswers = [...(options.getAnswers ?? [privacyRules({ rules: [{ _: 'privacyValueAllowAll' }] })])];
  const client = {
    call: async (request: RecordedCall) => {
      calls.push(request);
      if (request._ === 'account.getPrivacy') {
        return getAnswers.shift() ?? privacyRules({ rules: [{ _: 'privacyValueAllowAll' }] });
      }
      if (request._ === 'account.setPrivacy') {
        return options.setAnswer ?? privacyRules({ rules: [{ _: 'privacyValueAllowAll' }] });
      }
      throw new Error(`unexpected call ${request._}`);
    },
    resolvePeer: async (id: number, force?: boolean) => {
      resolves.push({ id, force });
      if (options.resolvePeer !== undefined) return options.resolvePeer(id, force);
      return { _: 'inputPeerUser', userId: id, accessHash: Long.fromNumber(9000 + id) } as tl.TypeInputPeer;
    },
  } as unknown as TelegramClient;
  return { client, calls, resolves };
}

async function failureOf(run: () => Promise<unknown>): Promise<EngineError> {
  try {
    await run();
  } catch (failure) {
    return failure as EngineError;
  }
  throw new Error('expected the call to fail');
}

describe('toPrivacySettingsDto', () => {
  it.each([
    { rule: { _: 'privacyValueAllowAll' } as tl.TypePrivacyRule, choice: 'everyone' as PrivacyChoice },
    { rule: { _: 'privacyValueAllowContacts' } as tl.TypePrivacyRule, choice: 'contacts' as PrivacyChoice },
    { rule: { _: 'privacyValueDisallowAll' } as tl.TypePrivacyRule, choice: 'nobody' as PrivacyChoice },
    { rule: { _: 'privacyValueAllowPremium' } as tl.TypePrivacyRule, choice: 'premium' as PrivacyChoice },
    { rule: { _: 'privacyValueAllowCloseFriends' } as tl.TypePrivacyRule, choice: 'closeFriends' as PrivacyChoice },
  ])('maps $rule._ to $choice', ({ rule, choice }) => {
    const dto = toPrivacySettingsDto(privacyRules({ rules: [rule] }), 'lastSeen');

    expect(dto.choice).toBe(choice);
    expect(dto.key).toBe('lastSeen');
  });

  it('falls back to everyone when no preset rule is recognised', () => {
    expect(toPrivacySettingsDto(privacyRules(), 'bio').choice).toBe('everyone');
    expect(toPrivacySettingsDto(privacyRules({ rules: [{ _: 'privacyValueDisallowContacts' }] }), 'bio').choice).toBe('everyone');
    expect(toPrivacySettingsDto(privacyRules({ rules: [{ _: 'privacyValueAllowBots' }] }), 'bio').choice).toBe('everyone');
  });

  it('maps allow and disallow exception users from users[]', () => {
    const dto = toPrivacySettingsDto(
      privacyRules({
        rules: [
          { _: 'privacyValueAllowContacts' },
          { _: 'privacyValueAllowUsers', users: [7, 8] },
          { _: 'privacyValueDisallowUsers', users: [9] },
        ],
        users: [rawUser(7, 'Ada'), rawUser(8, 'Bob'), rawUser(9, 'Carol')],
      }),
      'phoneNumber',
    );

    expect(dto.allowUsers.map((user) => [user.id, user.title, user.kind])).toEqual([
      [7, 'Ada', 'user'],
      [8, 'Bob', 'user'],
    ]);
    expect(dto.disallowUsers.map((user) => [user.id, user.title])).toEqual([[9, 'Carol']]);
  });

  it('omits a rule id with no described user, absent or present only as userEmpty', () => {
    const dto = toPrivacySettingsDto(
      privacyRules({
        rules: [{ _: 'privacyValueAllowUsers', users: [7, 8, 9] }],
        users: [rawUser(9, 'Carol'), { _: 'userEmpty', id: 8 } as unknown as tl.TypeUser],
      }),
      'lastSeen',
    );

    expect(dto.allowUsers.map((user) => user.id)).toEqual([9]);
  });

  it('de-duplicates repeated exception ids, keeping the rules order', () => {
    const dto = toPrivacySettingsDto(
      privacyRules({
        rules: [{ _: 'privacyValueAllowUsers', users: [8, 7, 8, 7, 8] }],
        users: [rawUser(7, 'Ada'), rawUser(8, 'Bob')],
      }),
      'lastSeen',
    );

    expect(dto.allowUsers.map((user) => user.id)).toEqual([8, 7]);
  });
});

describe('getPrivacy', () => {
  it('refuses an unknown key before any client call', async () => {
    const { client, calls, resolves } = fakeClient();

    const failure = await failureOf(() => getPrivacy(client, { key: 'shoeSize' }));

    expect(failure.status).toBe(400);
    expect(failure.message).toContain('known privacy key');
    expect(calls).toEqual([]);
    expect(resolves).toEqual([]);
  });

  it.each([
    { key: 'lastSeen' as PrivacyKey, constructorName: 'inputPrivacyKeyStatusTimestamp' },
    { key: 'profilePhoto' as PrivacyKey, constructorName: 'inputPrivacyKeyProfilePhoto' },
    { key: 'phoneNumber' as PrivacyKey, constructorName: 'inputPrivacyKeyPhoneNumber' },
    { key: 'bio' as PrivacyKey, constructorName: 'inputPrivacyKeyAbout' },
    { key: 'forwardedMessages' as PrivacyKey, constructorName: 'inputPrivacyKeyForwards' },
    { key: 'voiceCalls' as PrivacyKey, constructorName: 'inputPrivacyKeyPhoneCall' },
    { key: 'p2pCalls' as PrivacyKey, constructorName: 'inputPrivacyKeyPhoneP2P' },
    { key: 'groupInvites' as PrivacyKey, constructorName: 'inputPrivacyKeyChatInvite' },
  ])('reads $key with its $constructorName constructor and returns the DTO', async ({ key, constructorName }) => {
    const { client, calls } = fakeClient({
      getAnswers: [
        privacyRules({
          rules: [{ _: 'privacyValueAllowContacts' }, { _: 'privacyValueAllowUsers', users: [7] }],
          users: [rawUser(7, 'Ada')],
        }),
      ],
    });

    const result = await getPrivacy(client, { key });

    expect(calls).toEqual([{ _: 'account.getPrivacy', key: { _: constructorName } }]);
    expect(result.settings.key).toBe(key);
    expect(result.settings.choice).toBe('contacts');
    expect(result.settings.allowUsers.map((user) => user.title)).toEqual(['Ada']);
  });
});

describe('setPrivacy validation', () => {
  const base = { key: 'lastSeen', choice: 'everyone', allowUserIds: [] as number[], disallowUserIds: [] as number[] };

  it('refuses premium on a key other than groupInvites before Telegram is touched', async () => {
    const { client, calls, resolves } = fakeClient();

    const failure = await failureOf(() => setPrivacy(client, { ...base, choice: 'premium' }));

    expect(failure.status).toBe(400);
    expect(failure.message).toContain('premium');
    expect(calls).toEqual([]);
    expect(resolves).toEqual([]);
  });

  it('refuses an unknown choice before Telegram is touched', async () => {
    const { client, calls } = fakeClient();

    const failure = await failureOf(() => setPrivacy(client, { ...base, choice: 'everybody' }));

    expect(failure.status).toBe(400);
    expect(calls).toEqual([]);
  });

  it('refuses an allow/disallow overlap before any call', async () => {
    const { client, calls } = fakeClient();

    const failure = await failureOf(() => setPrivacy(client, { ...base, allowUserIds: [7, 8], disallowUserIds: [8] }));

    expect(failure.status).toBe(400);
    expect(calls).toEqual([]);
  });

  it('refuses more than 100 exception ids in one list', async () => {
    const { client, calls } = fakeClient();
    const ids = Array.from({ length: 101 }, (_entry, index) => index + 1);

    const failure = await failureOf(() => setPrivacy(client, { ...base, allowUserIds: ids }));

    expect(failure.status).toBe(400);
    expect(calls).toEqual([]);
  });

  it.each([[0], [1.5], ['7'], [null]])('refuses a malformed exception id entry %j', async (entry) => {
    const { client, calls } = fakeClient();

    const failure = await failureOf(() => setPrivacy(client, { ...base, allowUserIds: [entry] }));

    expect(failure.status).toBe(400);
    expect(calls).toEqual([]);
  });

  it('refuses the account itself as an exception', async () => {
    const { client, calls } = fakeClient({ resolvePeer: async () => ({ _: 'inputPeerSelf' }) });

    const failure = await failureOf(() => setPrivacy(client, { ...base, allowUserIds: [7] }));

    expect(failure.status).toBe(400);
    expect(failure.message).toContain('itself');
    expect(calls).toEqual([]);
  });

  it('refuses the account itself when a refresh resolves to it', async () => {
    const { client, calls } = fakeClient({
      resolvePeer: async (id, force) =>
        force === true
          ? ({ _: 'inputPeerSelf' } as tl.TypeInputPeer)
          : ({
              _: 'inputPeerUserFromMessage',
              peer: { _: 'inputPeerChannel', channelId: 55, accessHash: Long.fromNumber(5500) },
              msgId: 3,
              userId: id,
            } as tl.TypeInputPeer),
    });

    const failure = await failureOf(() => setPrivacy(client, { ...base, allowUserIds: [7] }));

    expect(failure.status).toBe(400);
    expect(failure.message).toContain('itself');
    expect(calls).toEqual([]);
  });

  it('refuses a non-user exception', async () => {
    const { client, calls } = fakeClient({
      resolvePeer: async () => ({ _: 'inputPeerChannel', channelId: 55, accessHash: Long.fromNumber(5500) }) as tl.TypeInputPeer,
    });

    const failure = await failureOf(() => setPrivacy(client, { ...base, disallowUserIds: [55] }));

    expect(failure.status).toBe(400);
    expect(calls).toEqual([]);
  });

  it('refreshes an inputPeerUserFromMessage into a full inputUser', async () => {
    const { client, calls, resolves } = fakeClient({
      resolvePeer: async (id, force) =>
        force === true
          ? ({ _: 'inputPeerUser', userId: id, accessHash: Long.fromNumber(9000 + id) } as tl.TypeInputPeer)
          : ({
              _: 'inputPeerUserFromMessage',
              peer: { _: 'inputPeerChannel', channelId: 55, accessHash: Long.fromNumber(5500) },
              msgId: 3,
              userId: id,
            } as tl.TypeInputPeer),
    });

    const result = await setPrivacy(client, { ...base, allowUserIds: [7] });

    expect(resolves).toEqual([
      { id: 7, force: undefined },
      { id: 7, force: true },
    ]);
    expect(result.settings.choice).toBe('everyone');
    expect(calls.map((call) => call._)).toEqual(['account.getPrivacy', 'account.setPrivacy']);
    expect(calls[1]?.rules).toContainEqual({ _: 'inputPrivacyValueAllowUsers', users: [inputUser(7)] });
  });

  it('refuses a from-message exception that cannot be refreshed in full', async () => {
    const { client, calls, resolves } = fakeClient({
      resolvePeer: async (id, force) => {
        if (force === true) throw new Error('no full peer');
        return {
          _: 'inputPeerUserFromMessage',
          peer: { _: 'inputPeerChannel', channelId: 55, accessHash: Long.fromNumber(5500) },
          msgId: 3,
          userId: id,
        } as tl.TypeInputPeer;
      },
    });

    const failure = await failureOf(() => setPrivacy(client, { ...base, allowUserIds: [7] }));

    expect(failure.status).toBe(400);
    expect(resolves).toEqual([
      { id: 7, force: undefined },
      { id: 7, force: true },
    ]);
    expect(calls).toEqual([]);
  });
});

describe('setPrivacy write shape', () => {
  it('reads the current list, then writes preset, exceptions and the preserved rules verbatim', async () => {
    const current = privacyRules({
      rules: [
        { _: 'privacyValueAllowContacts' },
        { _: 'privacyValueAllowUsers', users: [111] },
        { _: 'privacyValueDisallowUsers', users: [222] },
        { _: 'privacyValueAllowChatParticipants', chats: [555, -100_666] },
        { _: 'privacyValueDisallowChatParticipants', chats: [777] },
        { _: 'privacyValueAllowBots' },
        { _: 'privacyValueDisallowBots' },
        { _: 'privacyValueDisallowContacts' },
      ],
    });
    const { client, calls } = fakeClient({
      getAnswers: [current],
      setAnswer: privacyRules({
        rules: [{ _: 'privacyValueAllowCloseFriends' }, { _: 'privacyValueAllowUsers', users: [7] }],
        users: [rawUser(7, 'Ada')],
      }),
    });

    const result = await setPrivacy(client, {
      key: 'lastSeen',
      choice: 'everyone',
      allowUserIds: [7, 8],
      disallowUserIds: [9],
    });

    expect(calls).toHaveLength(2);
    expect(calls[0]).toEqual({ _: 'account.getPrivacy', key: { _: 'inputPrivacyKeyStatusTimestamp' } });
    expect(calls[1]).toEqual({
      _: 'account.setPrivacy',
      key: { _: 'inputPrivacyKeyStatusTimestamp' },
      rules: [
        { _: 'inputPrivacyValueAllowAll' },
        { _: 'inputPrivacyValueAllowUsers', users: [inputUser(7), inputUser(8)] },
        { _: 'inputPrivacyValueDisallowUsers', users: [inputUser(9)] },
        { _: 'inputPrivacyValueAllowChatParticipants', chats: [555, -100_666] },
        { _: 'inputPrivacyValueDisallowChatParticipants', chats: [777] },
        { _: 'inputPrivacyValueAllowBots' },
        { _: 'inputPrivacyValueDisallowBots' },
        { _: 'inputPrivacyValueDisallowContacts' },
      ],
    });
    // The answer is mapped from Telegram's setPrivacy response, not from the
    // request: closeFriends was never asked for, and no third call re-reads.
    expect(result.settings.choice).toBe('closeFriends');
    expect(result.settings.allowUsers.map((user) => user.id)).toEqual([7]);
  });

  it('omits both exception rules when both lists are empty', async () => {
    const { client, calls } = fakeClient({
      getAnswers: [privacyRules({ rules: [{ _: 'privacyValueAllowAll' }, { _: 'privacyValueAllowBots' }] })],
    });

    await setPrivacy(client, { key: 'bio', choice: 'nobody', allowUserIds: [], disallowUserIds: [] });

    expect(calls[1]?.rules).toEqual([{ _: 'inputPrivacyValueDisallowAll' }, { _: 'inputPrivacyValueAllowBots' }]);
  });

  it('accepts premium for groupInvites', async () => {
    const { client, calls } = fakeClient();

    await setPrivacy(client, { key: 'groupInvites', choice: 'premium', allowUserIds: [], disallowUserIds: [] });

    expect(calls[1]).toEqual({
      _: 'account.setPrivacy',
      key: { _: 'inputPrivacyKeyChatInvite' },
      rules: [{ _: 'inputPrivacyValueAllowPremium' }],
    });
  });
});

describe('RPC registration', () => {
  it('classifies the read as batchable and the write as neither', () => {
    expect(privacyRpcMethods.getPrivacy.readOnly).toBe(true);
    expect(privacyRpcMethods.setPrivacy.readOnly).toBe(false);
  });

  it('runs the read through the method table', async () => {
    const { client, calls } = fakeClient();

    await expect(privacyRpcMethods.getPrivacy.run({ client } as never, { key: 'bio' })).resolves.toEqual({
      settings: { key: 'bio', choice: 'everyone', allowUsers: [], disallowUsers: [] },
    });
    expect(calls.map((call) => call._)).toEqual(['account.getPrivacy']);
  });

  it('runs the write through the method table', async () => {
    const { client, calls } = fakeClient({
      setAnswer: privacyRules({ rules: [{ _: 'privacyValueAllowContacts' }] }),
    });

    await expect(
      privacyRpcMethods.setPrivacy.run({ client } as never, { key: 'bio', choice: 'contacts', allowUserIds: [], disallowUserIds: [] }),
    ).resolves.toEqual({ settings: { key: 'bio', choice: 'contacts', allowUsers: [], disallowUsers: [] } });
    expect(calls.map((call) => call._)).toEqual(['account.getPrivacy', 'account.setPrivacy']);
  });
});

describe('Telegram refusal mapping', () => {
  it('maps PRIVACY_TOO_LONG to a 400 through the shared RPC error mapper', () => {
    // The mapping itself is the pure `rpcErrorToEngineError` the HTTP and
    // batch boundaries use, so it is asserted there rather than through a
    // full driver harness: a too-long rule list is a caller error Telegram
    // names, never a masked 500.
    const failure = rpcErrorToEngineError(Object.assign(new Error('rpc call failed'), { text: 'PRIVACY_TOO_LONG' }));

    expect(failure?.status).toBe(400);
    expect(failure?.type).toBe('validation');
    expect(failure?.message).toContain('PRIVACY_TOO_LONG');
  });
});
