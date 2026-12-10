import type { TelegramClient } from '@mtcute/core/client.js';
import { describe, expect, it, vi } from 'vitest';
import { CallRegistry } from '../../packages/backend-services/src/session/call-registry';
import type { EngineError } from '../../packages/backend-services/src/session/errors';
import { dispatchRpc } from '../../packages/backend-services/src/session/rpc';
import { StickerRegistry } from '../../packages/backend-services/src/session/sticker-registry';
import { echoEvent } from '../../packages/backend-services/src/session/updates';
import { albumLedger } from './rpc-dispatch';

/**
A group or channel profile edit across the real dispatch path: the peer is
resolved server-side and refused unless it is a chat, only the supplied
fields are sent, and the applied state is what the result reports.
*/
const CHANNEL_PEER = { _: 'inputPeerChannel', channelId: 20, accessHash: 1n };
const CHAT_PEER = { _: 'inputPeerChat', chatId: 10 };

function stubClient(peer: Record<string, unknown> = CHANNEL_PEER): {
  client: TelegramClient;
  call: ReturnType<typeof vi.fn>;
  handleClientUpdate: ReturnType<typeof vi.fn>;
} {
  const call = vi.fn(async () => true);
  const handleClientUpdate = vi.fn();
  const resolvePeer = vi.fn(async () => peer);
  const getChat = vi.fn(async () => ({ title: 'Announcements', photo: { small: { uniqueFileId: 'tok-after' } } }));
  return { client: { call, resolvePeer, handleClientUpdate, getChat } as unknown as TelegramClient, call, handleClientUpdate };
}

function dispatch(target: TelegramClient, params: Record<string, unknown>): Promise<unknown> {
  return dispatchRpc(target, 'updateChatProfile', params, albumLedger(), new CallRegistry(), new StickerRegistry());
}

describe('updateChatProfile dispatch', () => {
  it('sends the title to channels.editTitle for a channel and reports it applied', async () => {
    const { client, call } = stubClient();
    await expect(dispatch(client, { chatId: -10_020, title: 'New Name' })).resolves.toEqual({
      chatId: -10_020,
      title: 'New Name',
      chatProfile: true,
    });
    expect(call).toHaveBeenCalledWith({
      _: 'channels.editTitle',
      channel: { _: 'inputChannel', channelId: 20, accessHash: 1n },
      title: 'New Name',
    });
  });

  it('sends the title to messages.editChatTitle for a basic group', async () => {
    const { client, call } = stubClient(CHAT_PEER);
    await dispatch(client, { chatId: -10, title: 'Renamed' });
    expect(call).toHaveBeenCalledWith({ _: 'messages.editChatTitle', chatId: 10, title: 'Renamed' });
  });

  it('sends the description and reports a clear as null', async () => {
    const { client, call } = stubClient();
    await expect(dispatch(client, { chatId: -10_020, about: '' })).resolves.toEqual({
      chatId: -10_020,
      about: null,
      chatProfile: true,
    });
    expect(call).toHaveBeenCalledWith({ _: 'messages.editChatAbout', peer: CHANNEL_PEER, about: '' });
  });

  it('sends both fields in one call when both changed', async () => {
    const { client, call } = stubClient();
    await expect(dispatch(client, { chatId: -10_020, title: 'T', about: 'About us' })).resolves.toEqual({
      chatId: -10_020,
      title: 'T',
      about: 'About us',
      chatProfile: true,
    });
    expect(call.mock.calls.map((entry) => (entry[0] as { _: string })._)).toEqual(['channels.editTitle', 'messages.editChatAbout']);
  });

  it('refuses a person before Telegram sees it', async () => {
    const { client, call } = stubClient({ _: 'inputPeerUser', userId: 7, accessHash: 1n });
    await expect(dispatch(client, { chatId: 7, title: 'Nope' })).rejects.toMatchObject({
      status: 400,
    } satisfies Partial<EngineError>);
    expect(call).not.toHaveBeenCalled();
  });

  it('refuses empty titles, over-long fields and empty edits before Telegram', async () => {
    const { client, call } = stubClient();
    for (const params of [{ title: '  ' }, { title: 'x'.repeat(256) }, { about: 'x'.repeat(256) }, {}]) {
      await expect(dispatch(client, { chatId: -10_020, ...params })).rejects.toMatchObject({ status: 400 });
    }
    expect(call).not.toHaveBeenCalled();
  });

  it('removes a chat photo by dispatch and answers the re-read chat', async () => {
    const { client, call } = stubClient(CHAT_PEER);
    await expect(
      dispatchRpc(client, 'deleteChatProfilePhoto', { chatId: -10 }, albumLedger(), new CallRegistry(), new StickerRegistry()),
    ).resolves.toEqual({ chatId: -10, title: 'Announcements', photo: 'tok-after', chatProfile: true });
    expect(call).toHaveBeenCalledWith({ _: 'messages.editChatPhoto', chatId: 10, photo: { _: 'inputChatPhotoEmpty' } });
  });

  it('sends the username to channels.updateUsername for a channel and reports it applied', async () => {
    const { client, call } = stubClient();
    await expect(
      dispatchRpc(
        client,
        'setChatUsername',
        { chatId: -10_020, username: 'news_bot' },
        albumLedger(),
        new CallRegistry(),
        new StickerRegistry(),
      ),
    ).resolves.toEqual({ chatId: -10_020, username: 'news_bot', chatProfile: true });
    expect(call).toHaveBeenCalledWith({
      _: 'channels.updateUsername',
      channel: { _: 'inputChannel', channelId: 20, accessHash: 1n },
      username: 'news_bot',
    });
  });

  it('removes the username with null, which Telegram reads as an empty handle', async () => {
    const { client, call } = stubClient();
    await expect(
      dispatchRpc(client, 'setChatUsername', { chatId: -10_020, username: null }, albumLedger(), new CallRegistry(), new StickerRegistry()),
    ).resolves.toEqual({ chatId: -10_020, username: null, chatProfile: true });
    expect(call).toHaveBeenCalledWith({
      _: 'channels.updateUsername',
      channel: { _: 'inputChannel', channelId: 20, accessHash: 1n },
      username: '',
    });
  });

  it('refuses a basic group and a person before Telegram sees it', async () => {
    for (const [peer, chatId] of [
      [CHAT_PEER, -10],
      [{ _: 'inputPeerUser', userId: 7, accessHash: 1n }, 7],
    ] as const) {
      const { client, call } = stubClient(peer);
      await expect(
        dispatchRpc(client, 'setChatUsername', { chatId, username: 'news_bot' }, albumLedger(), new CallRegistry(), new StickerRegistry()),
      ).rejects.toMatchObject({ status: 400 } satisfies Partial<EngineError>);
      expect(call).not.toHaveBeenCalled();
    }
  });

  it('refuses a malformed handle before Telegram sees it', async () => {
    const { client, call } = stubClient();
    await expect(
      dispatchRpc(client, 'setChatUsername', { chatId: -10_020, username: 'ab' }, albumLedger(), new CallRegistry(), new StickerRegistry()),
    ).rejects.toMatchObject({ status: 400 } satisfies Partial<EngineError>);
    expect(call).not.toHaveBeenCalled();
  });

  it('echoes only the fields the write touched', () => {
    expect(echoEvent('updateChatProfile', { chatId: -10_020, title: 'T', chatProfile: true })).toEqual({
      type: 'chat_profile',
      chatId: -10_020,
      title: 'T',
    });
    expect(echoEvent('deleteChatProfilePhoto', { chatId: -10_020, photo: null, chatProfile: true })).toEqual({
      type: 'chat_profile',
      chatId: -10_020,
      photo: null,
    });
    expect(echoEvent('setChatUsername', { chatId: -10_020, username: 'news_bot', chatProfile: true })).toEqual({
      type: 'chat_profile',
      chatId: -10_020,
      username: 'news_bot',
    });
    expect(echoEvent('setChatUsername', { chatId: -10_020, username: null, chatProfile: true })).toEqual({
      type: 'chat_profile',
      chatId: -10_020,
      username: null,
    });
    expect(echoEvent('updateChatProfile', { chatId: -10_020, title: 'T' })).toBeNull();
    expect(echoEvent('setChatUsername', { chatId: -10_020, username: 'news_bot' })).toBeNull();
  });
});
