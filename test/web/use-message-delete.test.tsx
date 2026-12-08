import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MessageDto } from '../../apps/web/src/types';

const deleteMessages = vi.fn<(chatId: number, messageIds: readonly number[]) => Promise<void>>();

vi.mock('../../apps/web/src/api', () => ({ deleteMessages }));

const { useMessageDelete } = await import('../../apps/web/src/useMessageDelete');

function message(id: number): MessageDto {
  return {
    id,
    chatId: 1,
    groupedId: null,
    senderId: 1,
    senderName: 'Ada',
    senderPhoto: null,
    outgoing: true,
    date: 1_700_000_000_000,
    pinned: false,
    editDate: null,
    text: `message ${id}`,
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
  };
}

beforeEach(() => {
  vi.useRealTimers();
  deleteMessages.mockReset();
  deleteMessages.mockResolvedValue(undefined);
});

describe('useMessageDelete', () => {
  it('opens on request and deletes the confirmed group for everyone at once', async () => {
    vi.useFakeTimers();
    const remove = vi.fn();
    const restore = vi.fn();
    const onError = vi.fn();
    const { result } = renderHook(() => useMessageDelete({ remove, restore, onError }));

    act(() => result.current.request([message(10), message(11)]));
    expect(result.current.messages?.map((entry) => entry.id)).toEqual([10, 11]);

    await act(async () => result.current.confirm());

    // The rows play their exit beat first; the fold lands when it ends. The
    // bridge call itself goes out at once, before Telegram answers, and the
    // engine's echo repairs the list, so success touches nothing else.
    expect(remove).not.toHaveBeenCalled();
    expect([...result.current.exitingIds]).toEqual([10, 11]);
    expect(deleteMessages).toHaveBeenCalledWith(1, [10, 11]);

    void act(() => vi.advanceTimersByTime(180));

    expect(remove).toHaveBeenCalledWith(1, [10, 11]);
    expect(result.current.exitingIds.size).toBe(0);
    expect(restore).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
    expect(result.current.messages).toBeNull();
  });

  it('cancels the exit beat without removing when the delete is refused inside it', async () => {
    vi.useFakeTimers();
    const failure = new Error('nope');
    deleteMessages.mockRejectedValue(failure);
    const remove = vi.fn();
    const restore = vi.fn();
    const onError = vi.fn();
    const { result } = renderHook(() => useMessageDelete({ remove, restore, onError }));

    act(() => result.current.request([message(10)]));
    await act(async () => result.current.confirm());

    // The refusal landed inside the beat: the rows never left, so there is
    // nothing to restore and the timer must not remove them later.
    expect(remove).not.toHaveBeenCalled();
    expect(restore).not.toHaveBeenCalled();
    expect(result.current.exitingIds.size).toBe(0);
    expect(onError).toHaveBeenCalledWith(failure);

    void act(() => vi.advanceTimersByTime(1000));
    expect(remove).not.toHaveBeenCalled();
  });

  it('puts the group back when the delete is refused after the exit beat', async () => {
    vi.useFakeTimers();
    const failure = new Error('nope');
    let refuse: (error: Error) => void = () => {};
    deleteMessages.mockImplementation(
      () =>
        new Promise<void>((_resolve, reject) => {
          refuse = reject;
        }),
    );
    const remove = vi.fn();
    const restore = vi.fn();
    const onError = vi.fn();
    const { result } = renderHook(() => useMessageDelete({ remove, restore, onError }));

    act(() => result.current.request([message(10)]));
    act(() => result.current.confirm());
    void act(() => vi.advanceTimersByTime(180));
    expect(remove).toHaveBeenCalledWith(1, [10]);

    await act(async () => refuse(failure));

    expect(restore).toHaveBeenCalledWith([message(10)]);
    expect(onError).toHaveBeenCalledWith(failure);
  });

  it('flushes the first exit beat when a second delete confirms inside it', async () => {
    vi.useFakeTimers();
    const remove = vi.fn();
    const { result } = renderHook(() => useMessageDelete({ remove, restore: vi.fn(), onError: vi.fn() }));

    act(() => result.current.request([message(10)]));
    act(() => result.current.confirm());
    act(() => result.current.request([message(11)]));
    act(() => result.current.confirm());

    // The first group leaves at once; only the second is still beating.
    expect(remove).toHaveBeenCalledWith(1, [10]);
    expect([...result.current.exitingIds]).toEqual([11]);

    void act(() => vi.advanceTimersByTime(180));
    expect(remove).toHaveBeenCalledWith(1, [11]);
  });

  it('cancels without sending anything', () => {
    const remove = vi.fn();
    const { result } = renderHook(() => useMessageDelete({ remove, restore: vi.fn(), onError: vi.fn() }));

    act(() => result.current.request([message(10)]));
    act(() => result.current.cancel());

    expect(result.current.messages).toBeNull();
    expect(remove).not.toHaveBeenCalled();
    expect(deleteMessages).not.toHaveBeenCalled();
  });

  it('ignores an empty request and a confirm with nothing pending', () => {
    const { result } = renderHook(() => useMessageDelete({ remove: vi.fn(), restore: vi.fn(), onError: vi.fn() }));

    act(() => result.current.request([]));
    act(() => result.current.confirm());

    expect(result.current.messages).toBeNull();
    expect(deleteMessages).not.toHaveBeenCalled();
  });
});
