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
as a flag; deleting a group or channel the account created is
`channels.deleteChannel` (or mtcute's legacy-group deletion). Both answer
with a quiet pts step, so both echo `chat_deleted`. The peer is resolved
by the engine and the call chosen from what it resolved, so a non-creator
cannot slip a group deletion through just because the SPA never offers it.
*/
const USER_PEER = { _: 'inputPeerUser', userId: 7, accessHash: 1n };

const CREATOR_CHAT = { isCreator: true, isMin: false, chatType: 'channel' };

function stubClient(
  peer: Record<string, unknown> = USER_PEER,
  chat: Record<string, unknown> = CREATOR_CHAT,
): {
  client: TelegramClient;
  resolvePeer: ReturnType<typeof vi.fn>;
  getChat: ReturnType<typeof vi.fn>;
  call: ReturnType<typeof vi.fn>;
  handleClientUpdate: ReturnType<typeof vi.fn>;
} {
  const resolvePeer = vi.fn(async () => peer);
  const getChat = vi.fn(async () => chat);
  const call = vi.fn(async () => ({ pts: 10, ptsCount: 1 }));
  const handleClientUpdate = vi.fn();
  return {
    client: { resolvePeer, getChat, call, handleClientUpdate } as unknown as TelegramClient,
    resolvePeer,
    getChat,
    call,
    handleClientUpdate,
  };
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

  it('deletes a channel the account created for everyone and reports revoke', async () => {
    const { client, call } = stubClient({ _: 'inputPeerChannel', channelId: 9, accessHash: 1n });
    await expect(dispatch(client, { chatId: -1009 })).resolves.toEqual({ chatId: -1009, deleted: true, revoke: true });
    expect(call).toHaveBeenCalledWith({ _: 'channels.deleteChannel', channel: { _: 'inputChannel', channelId: 9, accessHash: 1n } });
  });

  it('names a channel seen from a message by its from-message input channel', async () => {
    const peer = {
      _: 'inputPeerChannelFromMessage',
      peer: { _: 'inputPeerUser', userId: 3, accessHash: 2n },
      msgId: 41,
      channelId: 9,
      accessHash: 1n,
    };
    const { client, call } = stubClient(peer);
    await expect(dispatch(client, { chatId: -1009, revoke: false })).resolves.toEqual({ chatId: -1009, deleted: true, revoke: true });
    expect(call).toHaveBeenCalledWith({
      _: 'channels.deleteChannel',
      channel: { _: 'inputChannelFromMessage', channelId: 9, msgId: 41, peer: peer.peer },
    });
  });

  it('deletes a basic group the account created through mtcute', async () => {
    const { client, call } = stubClient({ _: 'inputPeerChat', chatId: 9 }, { isCreator: true, isMin: false, chatType: 'group' });
    await expect(dispatch(client, { chatId: -9 })).resolves.toEqual({ chatId: -9, deleted: true, revoke: true });
    expect(call).toHaveBeenCalledWith(expect.objectContaining({ _: 'messages.deleteChatUser', revokeHistory: true, chatId: 9 }));
    expect(call).toHaveBeenCalledWith({ _: 'messages.deleteChat', chatId: 9 });
  });

  it('refuses a group or channel the account did not create before Telegram is touched', async () => {
    const { client, call } = stubClient(
      { _: 'inputPeerChannel', channelId: 9, accessHash: 1n },
      { isCreator: false, isMin: false, chatType: 'channel' },
    );
    await expect(dispatch(client, { chatId: -1009, revoke: false })).rejects.toMatchObject({
      status: 403,
    } satisfies Partial<EngineError>);
    expect(call).not.toHaveBeenCalled();
  });

  it('refuses an owned chat described by a min peer, whose creator flag cannot be trusted', async () => {
    const { client, call } = stubClient(
      { _: 'inputPeerChannel', channelId: 9, accessHash: 1n },
      { isCreator: true, isMin: true, chatType: 'channel' },
    );
    await expect(dispatch(client, { chatId: -1009, revoke: false })).rejects.toMatchObject({
      status: 403,
    } satisfies Partial<EngineError>);
    expect(call).not.toHaveBeenCalled();
  });

  it('refuses malformed parameters before Telegram sees them', async () => {
    const { client, call } = stubClient();
    await expect(dispatch(client, { chatId: 0, revoke: false })).rejects.toMatchObject({ status: 400 } satisfies Partial<EngineError>);
    await expect(dispatch(client, { chatId: 7, revoke: 'yes' })).rejects.toMatchObject({ status: 400 } satisfies Partial<EngineError>);
    expect(call).not.toHaveBeenCalled();
  });

  it('treats an absent revoke as this account only for a private chat', async () => {
    const { client, call } = stubClient();
    await expect(dispatch(client, { chatId: 7 })).resolves.toEqual({ chatId: 7, deleted: true, revoke: false });
    expect(call).toHaveBeenCalledWith(expect.objectContaining({ _: 'messages.deleteHistory', revoke: false }));
  });

  it('echoes a chat_deleted event for another tab', () => {
    expect(echoEvent('deleteChat', { chatId: 7, deleted: true, revoke: false })).toEqual({ type: 'chat_deleted', chatId: 7 });
    expect(echoEvent('deleteChat', { chatId: 7 })).toBeNull();
    expect(echoEvent('leaveChat', { chatId: 7, deleted: true })).toBeNull();
  });
});
