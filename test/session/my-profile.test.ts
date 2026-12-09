import type { TelegramClient } from '@mtcute/core/client.js';
import type { tl } from '@mtcute/core';
import { describe, expect, it, vi } from 'vitest';
import { CallRegistry } from '../../packages/backend-services/src/session/call-registry';
import type { EngineError } from '../../packages/backend-services/src/session/errors';
import { dispatchRpc } from '../../packages/backend-services/src/session/rpc';
import { StickerRegistry } from '../../packages/backend-services/src/session/sticker-registry';
import { echoEvent } from '../../packages/backend-services/src/session/updates';
import { albumLedger } from './rpc-dispatch';

/**
The account's own profile writes across the real dispatch path: the TL
calls they send, the fresh profile they answer, and the refusals they
validate before Telegram sees them. Name/bio and username are separate
methods on purpose — a refused username must not un-save a landed name.
*/
const RAW_ME = {
  _: 'user',
  id: 9,
  self: true,
  contact: false,
  mutualContact: false,
  deleted: false,
  bot: false,
  verified: false,
  restricted: false,
  min: false,
  firstName: 'Ada',
  lastName: 'Lovelace',
  username: 'ada',
} as unknown as tl.RawUser;

function stubClient(): { client: TelegramClient; call: ReturnType<typeof vi.fn> } {
  const call = vi.fn(async () => RAW_ME);
  const self = { update: vi.fn(async () => {}) };
  return { client: { call, storage: { self } } as unknown as TelegramClient, call };
}

function dispatch(target: TelegramClient, method: string, params: Record<string, unknown>): Promise<unknown> {
  return dispatchRpc(target, method, params, albumLedger(), new CallRegistry(), new StickerRegistry());
}

describe('updateMyProfile dispatch', () => {
  it('sends account.updateProfile with only the supplied fields and answers the fresh profile', async () => {
    const { client, call } = stubClient();
    await expect(dispatch(client, 'updateMyProfile', { firstName: 'Grace', about: 'Compilers.' })).resolves.toEqual({
      me: { id: 9, firstName: 'Ada', lastName: 'Lovelace', username: 'ada', phone: null, photo: null },
    });
    // mtcute's helper takes `bio`; the TL wire field it sends is `about`.
    expect(call.mock.calls[0]?.[0]).toMatchObject({ _: 'account.updateProfile', firstName: 'Grace', about: 'Compilers.' });
    // mtcute's helper always keys the three fields; an unsupplied one is
    // `undefined` on the wire object, which its writer omits.
    expect((call.mock.calls[0]?.[0] as { lastName?: string }).lastName).toBeUndefined();
  });

  it('forwards an empty last name and bio as clears', async () => {
    const { client, call } = stubClient();
    await dispatch(client, 'updateMyProfile', { lastName: '', about: '' });
    expect(call.mock.calls[0]?.[0]).toMatchObject({ _: 'account.updateProfile', lastName: '', about: '' });
  });

  it('refuses an empty first name, over-long fields and an empty edit before Telegram', async () => {
    const { client, call } = stubClient();
    for (const params of [
      { firstName: ' '.repeat(3) },
      { firstName: 'x'.repeat(65) },
      { lastName: 'x'.repeat(65) },
      { about: 'x'.repeat(71) },
      {},
      { firstName: 7 },
    ]) {
      await expect(dispatch(client, 'updateMyProfile', params)).rejects.toMatchObject({
        status: 400,
      } satisfies Partial<EngineError>);
    }
    expect(call).not.toHaveBeenCalled();
  });

  it('echoes a me event from the result', () => {
    const me = { id: 9, firstName: 'Ada', lastName: null, username: 'ada', phone: null, photo: null };
    expect(echoEvent('updateMyProfile', { me })).toEqual({ type: 'me', me });
    expect(echoEvent('setMyUsername', { me })).toEqual({ type: 'me', me });
    expect(echoEvent('deleteMyProfilePhoto', { me })).toEqual({ type: 'me', me });
    expect(echoEvent('updateMyProfile', {})).toBeNull();
  });
});

describe('setMyUsername dispatch', () => {
  it('sends account.updateUsername and answers the fresh profile', async () => {
    const { client, call } = stubClient();
    await expect(dispatch(client, 'setMyUsername', { username: 'ada_lovelace' })).resolves.toMatchObject({
      me: { username: 'ada' },
    });
    expect(call.mock.calls[0]?.[0]).toEqual({ _: 'account.updateUsername', username: 'ada_lovelace' });
  });

  it('removes the username with null and with an empty string', async () => {
    const first = stubClient();
    await dispatch(first.client, 'setMyUsername', { username: null });
    expect(first.call.mock.calls[0]?.[0]).toEqual({ _: 'account.updateUsername', username: '' });
    const second = stubClient();
    await dispatch(second.client, 'setMyUsername', { username: '' });
    expect(second.call.mock.calls[0]?.[0]).toEqual({ _: 'account.updateUsername', username: '' });
  });

  it('refuses malformed handles before Telegram', async () => {
    const { client, call } = stubClient();
    for (const username of ['ada', '9ada_lovelace', 'ada lovelace', 'a'.repeat(33), '_ada_lovelace', 7]) {
      await expect(dispatch(client, 'setMyUsername', { username })).rejects.toMatchObject({ status: 400 });
    }
    expect(call).not.toHaveBeenCalled();
  });

  it('stays out of a batch, like every profile write', async () => {
    const { client } = stubClient();
    for (const method of ['updateMyProfile', 'setMyUsername', 'deleteMyProfilePhoto', 'updateChatProfile', 'deleteChatProfilePhoto']) {
      await expect(dispatch(client, 'batch', { calls: [{ method, params: {} }] })).rejects.toThrow('batchable read method');
    }
  });
});
