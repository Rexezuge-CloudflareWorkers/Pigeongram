import { Long, Message, PeersIndex } from '@mtcute/core';
import type { tl } from '@mtcute/core';
import type { TelegramClient } from '@mtcute/core/client.js';
import { describe, expect, it, vi } from 'vitest';
import { rpc } from './rpc-dispatch';

/**
Media caption edits: `editMessage` reads its target first, passes a
single file media message's existing media back as a reference with the
new caption, and refuses the shapes this client does not edit — albums,
polls, stickers — before Telegram is touched. A fetch that finds
nothing (a deleted message, or a queued one `getMessages` cannot see)
falls back to the text branch and lets Telegram refuse.
*/

const peers = PeersIndex.from({
  users: [
    {
      _: 'user',
      id: 1,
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
      firstName: 'Ada',
    } as unknown as tl.RawUser,
  ],
  chats: [],
});

function rawMessage(extra: Record<string, unknown> = {}): tl.RawMessage {
  return {
    _: 'message',
    id: 7,
    peerId: { _: 'peerUser', userId: 1 },
    fromId: { _: 'peerUser', userId: 1 },
    date: 1_700_000_000,
    message: 'hello',
    out: true,
    ...extra,
  } as unknown as tl.RawMessage;
}

function photoMessage(extra: Record<string, unknown> = {}): Message {
  return new Message(
    rawMessage({
      message: 'old caption',
      media: {
        _: 'messageMediaPhoto',
        photo: {
          _: 'photo',
          id: 5,
          accessHash: Long.fromNumber(55),
          fileReference: new Uint8Array([1, 2]),
          date: 1_700_000_000,
          dcId: 2,
          sizes: [{ _: 'photoSize', type: 'm', w: 320, h: 240, size: 1000 }],
        },
      },
      ...extra,
    }),
    peers,
  );
}

function documentMessage(attributes: Record<string, unknown>[]): Message {
  return new Message(
    rawMessage({
      message: 'old caption',
      media: {
        _: 'messageMediaDocument',
        document: {
          _: 'document',
          id: Long.fromNumber(9),
          accessHash: Long.fromNumber(99),
          fileReference: new Uint8Array([3]),
          date: 1_700_000_000,
          mimeType: 'video/mp4',
          size: 4096,
          dcId: 2,
          attributes,
        },
      },
    }),
    peers,
  );
}

interface EditCall {
  chatId: number;
  message: number;
  text?: string;
  media?: { _: string; id?: { _: string; id?: unknown } };
  scheduleDate?: Date;
}

function fakeClient(target: Message | null): { client: TelegramClient; editMessage: ReturnType<typeof vi.fn>; calls: EditCall[] } {
  const calls: EditCall[] = [];
  const editMessage = vi.fn(async (params: EditCall) => {
    calls.push(params);
    return target ?? photoMessage();
  });
  const client = {
    getMessages: async () => [target],
    editMessage,
  } as unknown as TelegramClient;
  return { client, editMessage, calls };
}

describe('editMessage caption branch', () => {
  it('passes a photo back as an inputMediaPhoto reference with the new caption', async () => {
    const { client, calls } = fakeClient(photoMessage());
    const result = (await rpc(client, 'editMessage', { chatId: 1, messageId: 7, text: 'new caption' })) as {
      message: { id: number };
    };

    expect(calls).toHaveLength(1);
    expect(calls[0]?.text).toBe('new caption');
    expect(calls[0]?.media?._).toBe('inputMediaPhoto');
    expect(calls[0]?.media?.id?._).toBe('inputPhoto');
    expect(result.message.id).toBe(7);
  });

  it('passes a video document back as an inputMediaDocument reference', async () => {
    const target = documentMessage([
      { _: 'documentAttributeVideo', w: 1280, h: 720, duration: 12, supportsStreaming: true },
      { _: 'documentAttributeFilename', fileName: 'clip.mp4' },
    ]);
    const { client, calls } = fakeClient(target);

    await rpc(client, 'editMessage', { chatId: 1, messageId: 7, text: 'clip caption' });

    expect(calls[0]?.media?._).toBe('inputMediaDocument');
    expect(calls[0]?.media?.id?._).toBe('inputDocument');
  });

  it('allows clearing a caption with an empty text', async () => {
    const { client, editMessage, calls } = fakeClient(photoMessage());

    await rpc(client, 'editMessage', { chatId: 1, messageId: 7, text: '' });

    expect(editMessage).toHaveBeenCalledOnce();
    expect(calls[0]?.text).toBe('');
  });

  it('refuses a caption past 1024 characters before Telegram is touched', async () => {
    const { client, editMessage } = fakeClient(photoMessage());

    await expect(rpc(client, 'editMessage', { chatId: 1, messageId: 7, text: 'x'.repeat(1025) })).rejects.toThrow('1024');
    expect(editMessage).not.toHaveBeenCalled();
  });

  it('refuses an album member before Telegram is touched', async () => {
    const { client, editMessage } = fakeClient(photoMessage({ groupedId: Long.fromNumber(4242) }));

    await expect(rpc(client, 'editMessage', { chatId: 1, messageId: 7, text: 'new caption' })).rejects.toThrow('album');
    expect(editMessage).not.toHaveBeenCalled();
  });

  it('refuses a sticker before Telegram is touched', async () => {
    const target = documentMessage([
      { _: 'documentAttributeSticker', alt: '🙂', stickerset: { _: 'inputStickerSetEmpty' } },
      { _: 'documentAttributeImageSize', w: 512, h: 512 },
    ]);
    const { client, editMessage } = fakeClient(target);

    await expect(rpc(client, 'editMessage', { chatId: 1, messageId: 7, text: 'new caption' })).rejects.toThrow('cannot be edited');
    expect(editMessage).not.toHaveBeenCalled();
  });

  it('refuses a poll before Telegram is touched', async () => {
    const target = new Message(
      rawMessage({
        message: '',
        media: {
          _: 'messageMediaPoll',
          poll: {
            _: 'poll',
            id: Long.fromNumber(1_234_567_890),
            question: { _: 'textWithEntities', text: 'Tea or coffee?', entities: [] },
            answers: [
              { _: 'pollAnswer', text: { _: 'textWithEntities', text: 'Tea', entities: [] }, option: new Uint8Array([1]) },
              { _: 'pollAnswer', text: { _: 'textWithEntities', text: 'Coffee', entities: [] }, option: new Uint8Array([2]) },
            ],
          },
        },
      }),
      peers,
    );
    const { client, editMessage } = fakeClient(target);

    await expect(rpc(client, 'editMessage', { chatId: 1, messageId: 7, text: 'new caption' })).rejects.toThrow('cannot be edited');
    expect(editMessage).not.toHaveBeenCalled();
  });

  it('keeps a scheduled media edit scheduled, media attached', async () => {
    const at = Date.now() + 3_600_000;
    const target = photoMessage();
    const { client, calls } = fakeClient(target);
    const result = (await rpc(client, 'editMessage', {
      chatId: 1,
      messageId: 7,
      text: 'later caption',
      scheduleDate: at,
    })) as { scheduled?: boolean };

    expect(calls[0]?.scheduleDate).toEqual(new Date(at));
    expect(calls[0]?.media?._).toBe('inputMediaPhoto');
    expect(result.scheduled).toBe(true);
  });

  it('falls back to the text branch when the target cannot be fetched', async () => {
    const { client, calls } = fakeClient(null);

    await rpc(client, 'editMessage', { chatId: 1, messageId: 7, text: 'plain edit' });

    expect(calls).toEqual([{ chatId: 1, message: 7, text: 'plain edit' }]);
  });

  it('keeps the text bound for a text message past the caption limit', async () => {
    const target = new Message(rawMessage({ message: 'before' }), peers);
    const { client, calls } = fakeClient(target);
    const text = 'x'.repeat(2000);

    await rpc(client, 'editMessage', { chatId: 1, messageId: 7, text });

    expect(calls[0]?.text).toBe(text);
    expect(calls[0]?.media).toBeUndefined();
  });
});
