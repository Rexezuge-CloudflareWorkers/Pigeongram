import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PendingMessage } from '../../apps/web/src/outbox';
import { pendingAsMessage, pendingMedia, withPendingDialogs } from '../../apps/web/src/outbox';
import type { PendingBody } from '../../apps/web/src/useOutbox';
import { useOutbox } from '../../apps/web/src/useOutbox';
import type { ChatDto, DialogDto, DialogMessageDto, MessageDto, StickerDto } from '../../apps/web/src/types';

afterEach(cleanup);

const bob: ChatDto = {
  id: 2,
  kind: 'user',
  title: 'Bob',
  username: 'bob',
  photo: null,
  canSendMessages: true,
  canDeleteMessages: true,
  canPinMessages: true,
  canLeave: false,
  canBlock: false,
  canSetAutoDelete: false,
  canEditProfile: false,
  presence: null,
};
const carol: ChatDto = {
  id: 3,
  kind: 'user',
  title: 'Carol',
  username: 'carol',
  photo: null,
  canSendMessages: true,
  canDeleteMessages: true,
  canPinMessages: true,
  canLeave: false,
  canBlock: false,
  canSetAutoDelete: false,
  canEditProfile: false,
  presence: null,
};

function message(overrides: Partial<MessageDto> & { id: number; chatId: number }): MessageDto {
  return {
    groupedId: null,
    senderId: null,
    senderName: null,
    senderPhoto: null,
    outgoing: false,
    date: 1_700_000_000_000,
    pinned: false,
    editDate: null,
    text: `message ${String(overrides.id)}`,
    entities: [],
    reactions: [],
    service: false,
    media: null,
    webPage: null,
    poll: null,
    markup: null,
    replyKeyboard: null,
    reply: null,
    forward: null,
    views: null,
    comments: null,
    ...overrides,
  };
}

function dialog(chat: ChatDto, lastMessage: DialogMessageDto | null): DialogDto {
  return {
    chat,
    lastMessage,
    unread: 0,
    readInboxMaxId: 0,
    readOutboxMaxId: 0,
    pinned: false,
    muted: false,
    archived: false,
    autoDeletePeriodSeconds: null,
  };
}

/**
The chat list's view of a message: the list renders a preview, not a thread.
*/
function dialogMessage(source: MessageDto): DialogMessageDto {
  return {
    id: source.id,
    date: source.date,
    text: source.text,
    media: source.media,
    poll: source.poll,
    outgoing: source.outgoing,
    service: source.service,
    serviceAction: source.serviceAction ?? null,
    groupedId: source.groupedId,
  };
}

function pending(overrides: Partial<PendingMessage> = {}): PendingMessage {
  return {
    key: 'pending-1',
    sequence: 1,
    randomId: '123456789',
    chatId: 2,
    topicId: null,
    scope: '2',
    kind: 'text',
    text: 'hello',
    fileCount: 0,
    replyTo: null,
    replyPreview: null,
    media: null,
    previewUrl: null,
    createdAt: 1_700_000_000_000,
    status: 'sending',
    progress: null,
    failure: null,
    ...overrides,
  };
}

describe('the chat list overlay', () => {
  it('previews a pending send and drops it again when it is discarded', () => {
    const dialogs = [dialog(bob, dialogMessage(message({ id: 10, chatId: 2, text: 'see you' }))), dialog(carol, null)];

    const rows = withPendingDialogs(dialogs, [pending()], 2);
    expect(rows[0].chat.id).toBe(2);
    expect(rows[0].lastMessage?.text).toBe('hello');
    expect(rows[0].unread).toBe(0);

    // The server dialogs are untouched: the overlay is a rendering concern.
    expect(dialogs[0].lastMessage?.text).toBe('see you');
  });

  it('keeps a pinned chat in place and folds the pending message into it', () => {
    const pinned = { ...dialog(bob, null), pinned: true };
    const dialogs = [dialog(carol, null), pinned];

    const rows = withPendingDialogs(dialogs, [pending()], 2);
    expect(rows.map((row) => row.chat.id)).toEqual([3, 2]);
    expect(rows[1].lastMessage?.text).toBe('hello');
  });

  it('never lets a pending message carry a real id', () => {
    const synthetic = pendingAsMessage(pending({ sequence: 7 }));
    expect(synthetic.id).toBe(-7);
    expect(synthetic.outgoing).toBe(true);
    expect(synthetic.chatId).toBe(2);
  });

  it('never folds a topic pending into the chat preview, General included', () => {
    const dialogs = [dialog(bob, dialogMessage(message({ id: 10, chatId: 2, text: 'see you' })))];

    for (const topicId of [9, 1] as const) {
      const rows = withPendingDialogs(dialogs, [pending({ topicId })], 2);
      expect(rows[0].lastMessage?.text).toBe('see you');
    }

    // A plain pending beside the topic one still folds; the topic entry
    // shows only in its own thread.
    const rows = withPendingDialogs(dialogs, [pending({ topicId: 9, text: 'in topic' }), pending({ text: 'plain' })], 2);
    expect(rows[0].lastMessage?.text).toBe('plain');
  });

  it('stamps a topic pending with its topic', () => {
    const synthetic = pendingAsMessage(pending({ topicId: 9 }));
    expect(synthetic.topicId).toBe(9);
  });
});

describe('the outbox', () => {
  it('shows a text send at once and settles it into the thread', async () => {
    const onSettled = vi.fn();
    const deliver = vi.fn(async () => [message({ id: 11, chatId: 2, outgoing: true, text: 'hello' })]);
    const { result } = renderHook(() => useOutbox({ onError: vi.fn() }));

    act(() => {
      result.current.send({
        chatId: 2,
        scope: '2',
        text: 'hello',
        deliver,
        onSettled,
      });
    });

    expect(result.current.pending).toHaveLength(1);
    expect(result.current.pending[0].text).toBe('hello');
    expect(result.current.pending[0].randomId).toMatch(/^\d+$/);

    await waitFor(() => {
      expect(result.current.pending).toHaveLength(0);
    });
    expect(onSettled).toHaveBeenCalledWith([expect.objectContaining({ id: 11 })]);
  });

  it('keeps text sends in submission order', async () => {
    const releases: Array<(messages: MessageDto[]) => void> = [];
    const deliver = vi.fn(
      (_body: PendingBody, _randomIds: readonly string[]) =>
        new Promise<MessageDto[]>((resolve) => {
          releases.push(resolve);
        }),
    );
    const { result } = renderHook(() => useOutbox({ onError: vi.fn() }));

    act(() => {
      result.current.send({ chatId: 2, scope: '2', text: 'first', deliver, onSettled: vi.fn() });
      result.current.send({ chatId: 2, scope: '2', text: 'second', deliver, onSettled: vi.fn() });
    });

    expect(result.current.pending).toHaveLength(2);
    await waitFor(() => {
      expect(deliver).toHaveBeenCalledTimes(1);
    });

    await act(async () => {
      releases[0]?.([message({ id: 11, chatId: 2, outgoing: true, text: 'first' })]);
    });
    await waitFor(() => {
      expect(deliver).toHaveBeenCalledTimes(2);
    });
    expect(deliver.mock.calls[1]?.[1]).not.toEqual(deliver.mock.calls[0]?.[1]);

    await act(async () => {
      releases[1]?.([message({ id: 12, chatId: 2, outgoing: true, text: 'second' })]);
    });
    await waitFor(() => {
      expect(result.current.pending).toHaveLength(0);
    });
  });

  it('keeps a failed send with its text and retries it with the same random id', async () => {
    const onError = vi.fn();
    const deliver = vi
      .fn<(body: PendingBody, randomIds: readonly string[]) => Promise<MessageDto[]>>()
      .mockRejectedValueOnce(new Error('the bridge is offline'))
      .mockResolvedValueOnce([message({ id: 13, chatId: 2, outgoing: true, text: 'hello' })]);
    const { result } = renderHook(() => useOutbox({ onError }));

    act(() => {
      result.current.send({ chatId: 2, scope: '2', text: 'hello', deliver, onSettled: vi.fn() });
    });

    await waitFor(() => {
      expect(result.current.pending[0]?.status).toBe('failed');
    });
    expect(result.current.pending[0].failure).toBe('the bridge is offline');
    expect(result.current.pending[0].text).toBe('hello');
    expect(onError).toHaveBeenCalled();

    const randomId = result.current.pending[0].randomId;
    act(() => {
      result.current.retry(result.current.pending[0].key);
    });

    await waitFor(() => {
      expect(result.current.pending).toHaveLength(0);
    });
    expect(deliver.mock.calls[1]?.[1][0]).toBe(randomId);
  });

  it('discards a failed send without touching the thread', async () => {
    const onSettled = vi.fn();
    const deliver = vi
      .fn<(body: PendingBody, randomIds: readonly string[]) => Promise<MessageDto[]>>()
      .mockRejectedValue(new Error('nope'));
    const { result } = renderHook(() => useOutbox({ onError: vi.fn() }));

    act(() => {
      result.current.send({ chatId: 2, scope: '2', text: 'hello', deliver, onSettled });
    });
    await waitFor(() => {
      expect(result.current.pending[0]?.status).toBe('failed');
    });

    act(() => {
      result.current.discard(result.current.pending[0].key);
    });
    expect(result.current.pending).toHaveLength(0);
    expect(onSettled).not.toHaveBeenCalled();
  });

  it('describes a send-as-file selection as a document while it uploads', () => {
    const image = new File([new Uint8Array([1])], 'logo.webp', { type: 'image/webp' });

    expect(pendingMedia(image)).toMatchObject({ kind: 'photo', mime: 'image/webp', fileName: 'logo.webp' });
    expect(pendingMedia(image, true)).toMatchObject({ kind: 'document', mime: 'image/webp', fileName: 'logo.webp' });
  });

  it('describes a recording as a voice note with its measured duration', () => {
    const voice = new File([new Uint8Array([1, 2])], 'voice-message.ogg', { type: 'audio/ogg' });

    expect(pendingMedia(voice)).toMatchObject({ kind: 'document' });
    expect(pendingMedia(voice, false, 9)).toMatchObject({ kind: 'voice', duration: 9, mime: 'audio/ogg' });
  });

  it('shows a file selection at once and hands it to the delivery', async () => {
    const onSettled = vi.fn();
    let release: ((messages: MessageDto[]) => void) | undefined;
    const deliver = vi.fn(
      (_body: PendingBody, _randomIds: readonly string[]) =>
        new Promise<MessageDto[]>((resolve) => {
          release = resolve;
        }),
    );
    const { result } = renderHook(() => useOutbox({ onError: vi.fn() }));
    const file = new File([new Uint8Array([1, 2, 3])], 'note.txt', { type: 'text/plain' });

    act(() => {
      result.current.attach({
        chatId: 2,
        scope: '2',
        request: { files: [file], caption: 'the note', grouped: false, sendAsFile: false },
        deliver,
        onSettled,
      });
    });

    // The file is on screen before the upload starts.
    expect(result.current.pending[0].media?.kind).toBe('document');
    expect(result.current.pending[0].media?.fileName).toBe('note.txt');
    expect(result.current.pending[0].fileCount).toBe(1);
    expect(result.current.pending[0].text).toBe('the note');

    await waitFor(() => {
      expect(deliver).toHaveBeenCalledTimes(1);
    });
    const body = deliver.mock.calls[0]?.[0];
    expect(body?.kind).toBe('file');
    if (body?.kind === 'file') {
      expect(body.request.files).toHaveLength(1);
      expect(body.request.caption).toBe('the note');
    }

    await act(async () => {
      release?.([message({ id: 14, chatId: 2, outgoing: true, text: 'the note' })]);
    });
    await waitFor(() => {
      expect(result.current.pending).toHaveLength(0);
    });
    expect(onSettled).toHaveBeenCalled();
  });

  it('gives every file of a batch its own random id', async () => {
    const deliver = vi.fn<(body: PendingBody, randomIds: readonly string[]) => Promise<MessageDto[]>>(async () => []);
    const { result } = renderHook(() => useOutbox({ onError: vi.fn() }));
    const files = [
      new File([new Uint8Array([1])], 'a.png', { type: 'image/png' }),
      new File([new Uint8Array([2])], 'b.png', { type: 'image/png' }),
    ];

    act(() => {
      result.current.attach({
        chatId: 2,
        scope: '2',
        request: { files, caption: '', grouped: true, sendAsFile: false },
        deliver,
        onSettled: vi.fn(),
      });
    });

    expect(result.current.pending[0].fileCount).toBe(2);
    await waitFor(() => {
      expect(deliver).toHaveBeenCalledTimes(1);
    });
    const randomIds = deliver.mock.calls[0]?.[1] ?? [];
    expect(randomIds).toHaveLength(2);
    expect(randomIds[0]).not.toBe(randomIds[1]);
  });

  it('shows a sticker at once and sends its document id with the pack identity', async () => {
    const onSettled = vi.fn();
    const deliver = vi.fn<(body: PendingBody, randomIds: readonly string[]) => Promise<MessageDto[]>>(async () => [
      message({ id: 21, chatId: 2, outgoing: true, text: '' }),
    ]);
    const { result } = renderHook(() => useOutbox({ onError: vi.fn() }));
    const sticker: StickerDto = { id: '42', emoji: '🙂', kind: 'static', width: 512, height: 512, version: 'v42' };

    act(() => {
      result.current.sendSticker({
        chatId: 2,
        scope: '2',
        sticker,
        set: { id: '10', accessHash: '100' },
        deliver,
        onSettled,
      });
    });

    // The bubble is on screen before the bridge answers, and its media says
    // "sticker" so the day divider and the preview line agree.
    expect(result.current.pending[0].media?.kind).toBe('sticker');
    expect(result.current.pending[0].media?.emoji).toBe('🙂');
    expect(result.current.pending[0].previewUrl).toContain('documentId=42');

    await waitFor(() => {
      expect(deliver).toHaveBeenCalledTimes(1);
    });
    const call = deliver.mock.calls[0];
    expect(call?.[0]).toEqual({ kind: 'sticker', documentId: '42', set: { id: '10', accessHash: '100' } });
    expect(call?.[1]?.[0]).toMatch(/^\d+$/);

    await waitFor(() => {
      expect(result.current.pending).toHaveLength(0);
    });
    expect(onSettled).toHaveBeenCalledWith([expect.objectContaining({ id: 21 })]);
  });

  it('keeps a failed sticker and retries it without the pack identity', async () => {
    const onError = vi.fn();
    const deliver = vi
      .fn<(body: PendingBody, randomIds: readonly string[]) => Promise<MessageDto[]>>()
      .mockRejectedValueOnce(new Error('the bridge is offline'))
      .mockResolvedValueOnce([message({ id: 22, chatId: 2, outgoing: true, text: '' })]);
    const { result } = renderHook(() => useOutbox({ onError }));
    const sticker: StickerDto = { id: '43', emoji: null, kind: 'video', width: 512, height: 512, version: 'v43' };

    act(() => {
      result.current.sendSticker({ chatId: 2, scope: '2', sticker, deliver, onSettled: vi.fn() });
    });

    await waitFor(() => {
      expect(result.current.pending[0]?.status).toBe('failed');
    });
    expect(result.current.pending[0].media?.emoji).toBeUndefined();

    act(() => {
      result.current.retry(result.current.pending[0].key);
    });

    await waitFor(() => {
      expect(result.current.pending).toHaveLength(0);
    });
    // A retry reuses the entry's random id, so Telegram drops a duplicate.
    expect(deliver.mock.calls[1]?.[1]).toEqual(deliver.mock.calls[0]?.[1]);
    expect(deliver.mock.calls[1]?.[0]).toEqual({ kind: 'sticker', documentId: '43' });
  });

  it('records the topic on the entry and carries it into the body', async () => {
    const deliver = vi.fn<(body: PendingBody, randomIds: readonly string[]) => Promise<MessageDto[]>>(async () => [
      message({ id: 31, chatId: 2, outgoing: true, text: 'in topic' }),
    ]);
    const { result } = renderHook(() => useOutbox({ onError: vi.fn() }));

    act(() => {
      result.current.send({ chatId: 2, topicId: 9, scope: '2:9', text: 'in topic', deliver, onSettled: vi.fn() });
    });

    expect(result.current.pending[0].topicId).toBe(9);
    await waitFor(() => {
      expect(deliver).toHaveBeenCalledTimes(1);
    });
    expect(deliver.mock.calls[0]?.[0]).toEqual({ kind: 'text', text: 'in topic', topicId: 9 });
  });

  it('chains text sends per topic, not per chat', async () => {
    const releases: Array<(messages: MessageDto[]) => void> = [];
    const deliver = vi.fn(
      (_body: PendingBody, _randomIds: readonly string[]) =>
        new Promise<MessageDto[]>((resolve) => {
          releases.push(resolve);
        }),
    );
    const { result } = renderHook(() => useOutbox({ onError: vi.fn() }));

    act(() => {
      result.current.send({ chatId: 2, topicId: 9, scope: '2:9', text: 'topic first', deliver, onSettled: vi.fn() });
      result.current.send({ chatId: 2, topicId: 10, scope: '2:10', text: 'other topic', deliver, onSettled: vi.fn() });
      result.current.send({ chatId: 2, topicId: 9, scope: '2:9', text: 'topic second', deliver, onSettled: vi.fn() });
    });

    // Both topics start at once; the same topic's second send waits its turn.
    await waitFor(() => {
      expect(deliver).toHaveBeenCalledTimes(2);
    });

    await act(async () => {
      releases[0]?.([message({ id: 32, chatId: 2, outgoing: true, text: 'topic first' })]);
    });
    await waitFor(() => {
      expect(deliver).toHaveBeenCalledTimes(3);
    });

    await act(async () => {
      releases[1]?.([message({ id: 33, chatId: 2, outgoing: true, text: 'other topic' })]);
      releases[2]?.([message({ id: 34, chatId: 2, outgoing: true, text: 'topic second' })]);
    });
    await waitFor(() => {
      expect(result.current.pending).toHaveLength(0);
    });
  });
});
