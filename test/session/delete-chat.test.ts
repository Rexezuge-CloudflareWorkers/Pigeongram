import type { TelegramClient } from '@mtcute/core/client.js';
import { describe, expect, it, vi } from 'vitest';
import { CallRegistry } from '../../packages/backend-services/src/session/call-registry';
import type { EngineError } from '../../packages/backend-services/src/session/errors';
import { dispatchRpc } from '../../packages/backend-services/src/session/rpc';
import { StickerRegistry } from '../../packages/backend-services/src/session/sticker-registry';
import { echoEvent } from '../../packages/backend-services/src/session/updates';
import { albumLedger } from './rpc-dispatch';

/**
Deleting a private chat is one `messages.deleteHistory` call with `revoke`
as a flag, and an echo because Telegram answers with a quiet pts step.
The peer is resolved by the engine so a group cannot slip through the
private-only rule just because the SPA never offers it there.
*/
const USER_PEER = { _: 'inputPeerUser', userId: 7, accessHash: 1n };

function stubClient(peer: Record<string, unknown> = USER_PEER): {
  client: TelegramClient;
  resolvePeer: ReturnType<typeof vi.fn>;
  call: ReturnType<typeof vi.fn>;
  handleClientUpdate: ReturnType<typeof vi.fn>;
} {
  const resolvePeer = vi.fn(async () => peer);
  const call = vi.fn(async () => ({ pts: 10, ptsCount: 1 }));
  const handleClientUpdate = vi.fn();
  return { client: { resolvePeer, call, handleClientUpdate } as unknown as TelegramClient, resolvePeer, call, handleClientUpdate };
}

function dispatch(target: TelegramClient, params: Record<string, unknown>): Promise<unknown> {
  return dispatchRpc(target, 'deleteChat', params, albumLedger(), new CallRegistry(), new StickerRegistry());
}

describe('deleteChat', () => {
  it('deletes for this account only by default and reports the chat it removed', async () => {
    const { client, resolvePeer, call, handleClientUpdate } = stubClient();
    await expect(dispatch(client, { chatId: 7, revoke: false })).resolves.toEqual({ chatId: 7, deleted: true, revoke: false });
    expect(resolvePeer).toHaveBeenCalledWith(7);
    expect(call).toHaveBeenCalledWith({
      _: 'messages.deleteHistory',
      justClear: false,
      revoke: false,
      peer: { _: 'inputPeerUser', userId: 7, accessHash: 1n },
      maxId: 0,
    });
    expect(handleClientUpdate).toHaveBeenCalledTimes(1);
  });

  it('puts revoke on the same call when the reader asked to delete for both', async () => {
    const { client, call } = stubClient();
    await expect(dispatch(client, { chatId: 7, revoke: true })).resolves.toEqual({ chatId: 7, deleted: true, revoke: true });
    expect(call).toHaveBeenCalledTimes(1);
    expect(call).toHaveBeenCalledWith(expect.objectContaining({ _: 'messages.deleteHistory', revoke: true, justClear: false }));
  });

  it('refuses a non-private peer before a Telegram call can delete anything', async () => {
    const { client, call } = stubClient({ _: 'inputPeerChannel', channelId: 9, accessHash: 1n });
    await expect(dispatch(client, { chatId: -1009, revoke: false })).rejects.toMatchObject({
      status: 400,
    } satisfies Partial<EngineError>);
    expect(call).not.toHaveBeenCalled();
  });

  it('refuses malformed parameters before Telegram sees them', async () => {
    const { client, call } = stubClient();
    await expect(dispatch(client, { chatId: 0, revoke: false })).rejects.toMatchObject({ status: 400 } satisfies Partial<EngineError>);
    await expect(dispatch(client, { chatId: 7 })).rejects.toMatchObject({ status: 400 } satisfies Partial<EngineError>);
    expect(call).not.toHaveBeenCalled();
  });

  it('echoes a chat_deleted event for another tab', () => {
    expect(echoEvent('deleteChat', { chatId: 7, deleted: true, revoke: false })).toEqual({ type: 'chat_deleted', chatId: 7 });
    expect(echoEvent('deleteChat', { chatId: 7 })).toBeNull();
    expect(echoEvent('leaveChat', { chatId: 7, deleted: true })).toBeNull();
  });
});
