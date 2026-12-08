import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const bridge = vi.hoisted(() => ({ leaveChat: vi.fn() }));
vi.mock('../../apps/web/src/api', () => bridge);

const { useLeaveChat } = await import('../../apps/web/src/useLeaveChat');

/**
Leaving removes a chat from the account, so the row goes only after the
bridge answers, and the open thread retreats to the list. The confirmation
is shared by the row menu and the header menu; the engine's echo folds the
same change in another tab.
*/
function setup(selectedId: number | null = 7) {
  const callbacks = {
    drop: vi.fn(),
    closeThread: vi.fn(),
    replaceTo: vi.fn(),
    notify: vi.fn(),
    onError: vi.fn(),
  };
  const hook = renderHook(() => useLeaveChat({ selectedId, ...callbacks }));
  return { hook, callbacks };
}

afterEach(() => {
  cleanup();
  bridge.leaveChat.mockReset();
});

describe('useLeaveChat', () => {
  it('waits for confirmation before calling the bridge', () => {
    bridge.leaveChat.mockResolvedValueOnce({ chatId: 7, left: true });
    const { hook, callbacks } = setup();

    act(() => hook.result.current.request(7, 'channel', 'News'));
    expect(hook.result.current.target).toEqual({ chatId: 7, kind: 'channel', title: 'News' });
    expect(bridge.leaveChat).not.toHaveBeenCalled();

    act(() => hook.result.current.cancel());
    expect(hook.result.current.target).toBeNull();
    expect(bridge.leaveChat).not.toHaveBeenCalled();
    expect(callbacks.drop).not.toHaveBeenCalled();
  });

  it('drops the chat, toasts and leaves the route once the bridge answers', async () => {
    bridge.leaveChat.mockResolvedValueOnce({ chatId: 7, left: true });
    const { hook, callbacks } = setup();

    act(() => hook.result.current.request(7, 'channel', 'News'));
    await act(async () => {
      await hook.result.current.confirm();
    });

    expect(bridge.leaveChat).toHaveBeenCalledWith({ chatId: 7 });
    expect(callbacks.drop).toHaveBeenCalledWith(7);
    expect(callbacks.notify).toHaveBeenCalledWith('Channel Left');
    expect(callbacks.closeThread).toHaveBeenCalledTimes(1);
    expect(callbacks.replaceTo).toHaveBeenCalledWith({ view: 'list' });
    expect(callbacks.onError).not.toHaveBeenCalled();
    expect(hook.result.current.target).toBeNull();
    expect(hook.result.current.busy).toBe(false);
  });

  it('keeps the chat when Telegram refuses the leave', async () => {
    const failure = new Error('nope');
    bridge.leaveChat.mockRejectedValueOnce(failure);
    const { hook, callbacks } = setup();

    act(() => hook.result.current.request(7, 'group', 'Team'));
    await act(async () => {
      await hook.result.current.confirm();
    });

    expect(callbacks.onError).toHaveBeenCalledWith(failure);
    expect(callbacks.drop).not.toHaveBeenCalled();
    expect(callbacks.closeThread).not.toHaveBeenCalled();
    expect(callbacks.replaceTo).not.toHaveBeenCalled();
  });

  it('labels a group leave for a group', async () => {
    bridge.leaveChat.mockResolvedValueOnce({ chatId: 7, left: true });
    const { hook, callbacks } = setup(9);
    act(() => hook.result.current.request(7, 'supergroup', 'Team'));
    await act(async () => {
      await hook.result.current.confirm();
    });
    expect(callbacks.notify).toHaveBeenCalledWith('Group Left');
    // A different chat was open, so its thread and route stay put.
    expect(callbacks.closeThread).not.toHaveBeenCalled();
    expect(callbacks.replaceTo).not.toHaveBeenCalled();
  });

  it("folds another tab's echo without toasting", () => {
    const { hook, callbacks } = setup();
    act(() => hook.result.current.applyLeft(7));
    expect(callbacks.drop).toHaveBeenCalledWith(7);
    expect(callbacks.notify).not.toHaveBeenCalled();
    expect(callbacks.replaceTo).toHaveBeenCalledWith({ view: 'list' });
  });
});
