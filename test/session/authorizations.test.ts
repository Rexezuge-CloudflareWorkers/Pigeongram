import { Long } from '@mtcute/core';
import type { tl } from '@mtcute/core';
import type { TelegramClient } from '@mtcute/core/client.js';
import { describe, expect, it } from 'vitest';
import {
  authorizationRpcMethods,
  readAuthorizations,
  resetOtherAuthorizations,
  terminateAuthorization,
  toAuthorizationDto,
} from '../../packages/backend-services/src/session/authorizations';

/**
The account's logged-in sessions: Telegram's raw list mapped onto the
bridge DTO, the current session refused before any write reaches
Telegram, and the hash validation that keeps a malformed bridge call
out of the raw layer.
*/

const CURRENT_HASH = '8123456789012345678';
const OTHER_HASH = '7123456789012345678';

function fakeAuthorization(overrides: Partial<tl.RawAuthorization> = {}): tl.RawAuthorization {
  return {
    _: 'authorization',
    hash: Long.fromString(CURRENT_HASH),
    deviceModel: 'Pixel 8',
    platform: 'Android',
    systemVersion: '14',
    apiId: 12_345,
    appName: 'Telegram Android',
    appVersion: '11.0',
    dateCreated: 1_700_000_000,
    dateActive: 1_800_000_000,
    ip: '203.0.113.7',
    country: 'Netherlands',
    region: 'North Holland',
    ...overrides,
  };
}

interface RecordedCall {
  _: string;
  hash?: Long;
}

function fakeClient(authorizations: tl.RawAuthorization[] = []): { client: TelegramClient; calls: RecordedCall[] } {
  const calls: RecordedCall[] = [];
  const client = {
    call: async (request: RecordedCall) => {
      calls.push(request);
      if (request._ === 'account.getAuthorizations') {
        return { _: 'account.authorizations', authorizationTtlDays: 180, authorizations };
      }
      if (request._ === 'account.resetAuthorization' || request._ === 'auth.resetAuthorizations') {
        return true;
      }
      throw new Error(`unexpected call ${request._}`);
    },
  } as unknown as TelegramClient;
  return { client, calls };
}

describe('toAuthorizationDto', () => {
  it('carries the hash as a decimal string and the times in milliseconds', () => {
    const dto = toAuthorizationDto(fakeAuthorization());

    expect(dto).toEqual({
      hash: CURRENT_HASH,
      current: false,
      officialApp: false,
      passwordPending: false,
      unconfirmed: false,
      appName: 'Telegram Android',
      appVersion: '11.0',
      deviceModel: 'Pixel 8',
      platform: 'Android',
      systemVersion: '14',
      apiId: 12_345,
      dateCreated: 1_700_000_000_000,
      dateActive: 1_800_000_000_000,
      ip: '203.0.113.7',
      country: 'Netherlands',
      region: 'North Holland',
    });
  });

  it('carries every flag Telegram set, and reads absent flags as false', () => {
    const dto = toAuthorizationDto(fakeAuthorization({ current: true, officialApp: true, passwordPending: true, unconfirmed: true }));

    expect(dto.current).toBe(true);
    expect(dto.officialApp).toBe(true);
    expect(dto.passwordPending).toBe(true);
    expect(dto.unconfirmed).toBe(true);
  });

  it('keeps a negative hash negative, string for string', () => {
    const dto = toAuthorizationDto(fakeAuthorization({ hash: Long.fromString('-8123456789012345678') }));

    expect(dto.hash).toBe('-8123456789012345678');
  });
});

describe('readAuthorizations', () => {
  it('reads the list in Telegram’s own order, current session wherever it sits', async () => {
    const { client, calls } = fakeClient([fakeAuthorization({ hash: Long.fromString(OTHER_HASH) }), fakeAuthorization({ current: true })]);

    const result = await readAuthorizations(client);

    expect(result.authorizations.map((authorization) => authorization.hash)).toEqual([OTHER_HASH, CURRENT_HASH]);
    expect(result.authorizations[1]?.current).toBe(true);
    expect(calls).toEqual([{ _: 'account.getAuthorizations' }]);
  });
});

describe('terminateAuthorization', () => {
  it('refuses the current session’s hash before any write call', async () => {
    const { client, calls } = fakeClient([fakeAuthorization({ hash: Long.fromString(OTHER_HASH) }), fakeAuthorization({ current: true })]);

    await expect(terminateAuthorization(client, { hash: CURRENT_HASH })).rejects.toMatchObject({ status: 403 });

    expect(calls).toEqual([{ _: 'account.getAuthorizations' }]);
  });

  it('terminates another session with the hash as a Long', async () => {
    const { client, calls } = fakeClient([fakeAuthorization({ current: true }), fakeAuthorization({ hash: Long.fromString(OTHER_HASH) })]);

    const result = await terminateAuthorization(client, { hash: OTHER_HASH });

    expect(result).toEqual({ hash: OTHER_HASH, terminated: true });
    expect(calls).toHaveLength(2);
    expect(calls[1]?._).toBe('account.resetAuthorization');
    expect(calls[1]?.hash?.toString()).toBe(OTHER_HASH);
  });

  it.each([
    ['an empty hash', ''],
    ['a non-numeric hash', 'abc'],
    ['a fractional hash', '12.5'],
    ['a hash with a leading zero', '0123'],
    ['a hash past the 64-bit range', '9999999999999999999'],
    ['a numeric hash', 42],
    ['a missing hash', undefined],
  ])('rejects %s at validation, before Telegram is touched', async (_label, hash) => {
    const { client, calls } = fakeClient([fakeAuthorization({ current: true })]);

    await expect(terminateAuthorization(client, { hash })).rejects.toMatchObject({ status: 400 });
    expect(calls).toEqual([]);
  });
});

describe('resetOtherAuthorizations', () => {
  it('calls Telegram’s reset-all-but-current and answers reset', async () => {
    const { client, calls } = fakeClient();

    const result = await resetOtherAuthorizations(client);

    expect(result).toEqual({ reset: true });
    expect(calls).toEqual([{ _: 'auth.resetAuthorizations' }]);
  });
});

describe('RPC registration', () => {
  it('classifies the read as batchable and the writes as neither', () => {
    expect(authorizationRpcMethods.getAuthorizations.readOnly).toBe(true);
    expect(authorizationRpcMethods.terminateAuthorization.readOnly).toBe(false);
    expect(authorizationRpcMethods.resetOtherAuthorizations.readOnly).toBe(false);
  });

  it('dispatches each method to its engine function', async () => {
    const { client, calls } = fakeClient([fakeAuthorization({ current: true }), fakeAuthorization({ hash: Long.fromString(OTHER_HASH) })]);
    const context = { client } as never;

    const list = await authorizationRpcMethods.getAuthorizations.run(context);
    expect(list).toMatchObject({
      authorizations: [
        { hash: CURRENT_HASH, current: true },
        { hash: OTHER_HASH, current: false },
      ],
    });

    await authorizationRpcMethods.terminateAuthorization.run(context, { hash: OTHER_HASH });
    await authorizationRpcMethods.resetOtherAuthorizations.run(context);

    expect(calls.map((call) => call._)).toEqual([
      'account.getAuthorizations',
      'account.getAuthorizations',
      'account.resetAuthorization',
      'auth.resetAuthorizations',
    ]);
  });
});
