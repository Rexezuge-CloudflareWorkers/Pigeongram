import type { TelegramClient } from '@mtcute/core/client.js';
import { describe, expect, it, vi } from 'vitest';
import { CallRegistry } from '../../packages/backend-services/src/session/call-registry';
import type { EngineError } from '../../packages/backend-services/src/session/errors';
import { dispatchRpc } from '../../packages/backend-services/src/session/rpc';
import { StickerRegistry } from '../../packages/backend-services/src/session/sticker-registry';
import { echoEvent } from '../../packages/backend-services/src/session/updates';
import { albumLedger } from './rpc-dispatch';

/**
Blocking is deliberately a separate write from the delete: its own Telegram
call, its own failure, no echo (the delete's echo already drops the row).
*/
const USER_PEER = { _: 'inputPeerUser', userId: 7, accessHash: 1n };

function stubClient(peer: Record<string, unknown> = USER_PEER): {
  client: TelegramClient;
  call: ReturnType<typeof vi.fn>;
  resolvePeer: ReturnType<typeof vi.fn>;
} {
  const call = vi.fn(async () => true);
  const resolvePeer = vi.fn(async () => peer);
  return { client: { call, resolvePeer } as unknown as TelegramClient, call, resolvePeer };
}

function dispatch(target: TelegramClient, params: Record<string, unknown>): Promise<unknown> {
  return dispatchRpc(target, 'blockUser', params, albumLedger(), new CallRegistry(), new StickerRegistry());
}

function dispatchSetBlocked(target: TelegramClient, params: Record<string, unknown>): Promise<unknown> {
  return dispatchRpc(target, 'setBlocked', params, albumLedger(), new CallRegistry(), new StickerRegistry());
}

describe('blockUser', () => {
  it('blocks the user by the id the SPA names', async () => {
    const { client, call } = stubClient();
    await expect(dispatch(client, { chatId: 7 })).resolves.toEqual({ chatId: 7, blocked: true });
    expect(call).toHaveBeenCalledWith({ _: 'contacts.block', id: { _: 'inputPeerUser', userId: 7, accessHash: 1n } });
  });

  it('refuses a malformed id before Telegram sees it', async () => {
    const { client, call } = stubClient();
    await expect(dispatch(client, { chatId: 0 })).rejects.toMatchObject({ status: 400 } satisfies Partial<EngineError>);
    expect(call).not.toHaveBeenCalled();
  });

  it('refuses a non-user peer before Telegram sees it', async () => {
    const { client, call } = stubClient({ _: 'inputPeerChannel', channelId: 9, accessHash: 1n });
    await expect(dispatch(client, { chatId: 7 })).rejects.toMatchObject({ status: 400 } satisfies Partial<EngineError>);
    expect(call).not.toHaveBeenCalled();
  });

  it('passes a Telegram refusal through instead of undoing the delete', async () => {
    const { client, call } = stubClient();
    const refusal = Object.assign(new Error('USER_INVALID'), { text: 'USER_INVALID' });
    call.mockRejectedValueOnce(refusal);
    await expect(dispatch(client, { chatId: 7 })).rejects.toBe(refusal);
  });

  it('has no echo of its own', () => {
    expect(echoEvent('blockUser', { chatId: 7, blocked: true })).toBeNull();
  });
});

describe('setBlocked', () => {
  it('blocks the user by the id the SPA names', async () => {
    const { client, call } = stubClient();
    await expect(dispatchSetBlocked(client, { chatId: 7, blocked: true })).resolves.toEqual({ chatId: 7, blocked: true });
    expect(call).toHaveBeenCalledWith({ _: 'contacts.block', id: { _: 'inputPeerUser', userId: 7, accessHash: 1n } });
  });

  it('unblocks the user when the flag is false', async () => {
    const { client, call } = stubClient();
    await expect(dispatchSetBlocked(client, { chatId: 7, blocked: false })).resolves.toEqual({ chatId: 7, blocked: false });
    expect(call).toHaveBeenCalledWith({ _: 'contacts.unblock', id: { _: 'inputPeerUser', userId: 7, accessHash: 1n } });
  });

  it('refuses a malformed flag before Telegram sees it', async () => {
    const { client, call } = stubClient();
    await expect(dispatchSetBlocked(client, { chatId: 7 })).rejects.toMatchObject({ status: 400 } satisfies Partial<EngineError>);
    expect(call).not.toHaveBeenCalled();
  });

  it('refuses a non-user peer before Telegram sees it', async () => {
    const { client, call } = stubClient({ _: 'inputPeerChannel', channelId: 9, accessHash: 1n });
    await expect(dispatchSetBlocked(client, { chatId: 7, blocked: true })).rejects.toMatchObject({
      status: 400,
    } satisfies Partial<EngineError>);
    expect(call).not.toHaveBeenCalled();
  });

  it('refuses the account itself', async () => {
    const { client, call } = stubClient({ _: 'inputPeerSelf' });
    await expect(dispatchSetBlocked(client, { chatId: 7, blocked: true })).rejects.toMatchObject({
      status: 400,
    } satisfies Partial<EngineError>);
    expect(call).not.toHaveBeenCalled();
  });

  it('echoes the blocked state for the other tabs', () => {
    expect(echoEvent('setBlocked', { chatId: 7, blocked: true })).toEqual({ type: 'blocked', chatId: 7, blocked: true });
    expect(echoEvent('setBlocked', { chatId: 7, blocked: false })).toEqual({ type: 'blocked', chatId: 7, blocked: false });
    expect(echoEvent('setBlocked', { chatId: 7 })).toBeNull();
  });
});
