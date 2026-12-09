import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const bridge = vi.hoisted(() => ({ deleteChat: vi.fn(), blockUser: vi.fn() }));
vi.mock('../../apps/web/src/api', () => bridge);

const { useDeleteChat } = await import('../../apps/web/src/useDeleteChat');

/**
A private chat goes only after Telegram answers. The bot's block is a
separate call with its own outcome: a refusal cannot bring the deleted chat
back, it only adds a toast. The engine's echo folds the same drop in every
tab, without a second toast.
*/
function setup(selectedId: number | null = 7) {
  const callbacks = {
    drop: vi.fn(),
    closeThread: vi.fn(),
    replaceTo: vi.fn(),
    notify: vi.fn(),
    onError: vi.fn(),
  };
  const hook = renderHook(() => useDeleteChat({ selectedId, ...callbacks }));
  return { hook, callbacks };
}

async function ask(hook: ReturnType<typeof setup>['hook'], kind: 'user' | 'bot' = 'user') {
  await act(async () => {
    hook.result.current.request(7, kind, 'Ada');
  });
}

afterEach(() => {
  cleanup();
  bridge.deleteChat.mockReset();
  bridge.blockUser.mockReset();
});

describe('useDeleteChat', () => {
  it('deletes for this account by default, drops the row and retreats from the open chat', async () => {
    bridge.deleteChat.mockResolvedValueOnce({ chatId: 7, deleted: true, revoke: false });
    const { hook, callbacks } = setup();
    await ask(hook);

    await act(async () => {
      await hook.result.current.confirm();
    });

    expect(bridge.deleteChat).toHaveBeenCalledWith({ chatId: 7, revoke: false });
    expect(bridge.blockUser).not.toHaveBeenCalled();
    expect(callbacks.drop).toHaveBeenCalledWith(7);
    expect(callbacks.notify).toHaveBeenCalledWith('Chat Deleted');
    expect(callbacks.closeThread).toHaveBeenCalledTimes(1);
    expect(callbacks.replaceTo).toHaveBeenCalledWith({ view: 'list' });
    expect(callbacks.onError).not.toHaveBeenCalled();
  });

  it('puts the revoke checkbox on the one delete call', async () => {
    bridge.deleteChat.mockResolvedValueOnce({ chatId: 7, deleted: true, revoke: true });
    const { hook, callbacks } = setup();
    await ask(hook);
    act(() => hook.result.current.setRevoke(true));

    await act(async () => {
      await hook.result.current.confirm();
    });

    expect(bridge.deleteChat).toHaveBeenCalledTimes(1);
    expect(bridge.deleteChat).toHaveBeenCalledWith({ chatId: 7, revoke: true });
    expect(callbacks.notify).toHaveBeenCalledWith('Chat Deleted');
  });

  it('blocks a bot in its own call when the checkbox was ticked', async () => {
    bridge.deleteChat.mockResolvedValueOnce({ chatId: 7, deleted: true, revoke: false });
    bridge.blockUser.mockResolvedValueOnce({ chatId: 7, blocked: true });
    const { hook, callbacks } = setup();
    await ask(hook, 'bot');
    act(() => hook.result.current.setBlock(true));

    await act(async () => {
      await hook.result.current.confirm();
    });

    expect(bridge.deleteChat).toHaveBeenCalledWith({ chatId: 7, revoke: false });
    expect(bridge.blockUser).toHaveBeenCalledWith({ chatId: 7 });
    expect(callbacks.notify).toHaveBeenCalledTimes(1);
    expect(callbacks.onError).not.toHaveBeenCalled();
  });

  it('keeps the delete when blocking fails and says so in a toast', async () => {
    bridge.deleteChat.mockResolvedValueOnce({ chatId: 7, deleted: true, revoke: false });
    bridge.blockUser.mockRejectedValueOnce(new Error('blocked'));
    const { hook, callbacks } = setup();
    await ask(hook, 'bot');
    act(() => hook.result.current.setBlock(true));

    await act(async () => {
      await hook.result.current.confirm();
    });

    expect(callbacks.drop).toHaveBeenCalledWith(7);
    expect(callbacks.notify).toHaveBeenCalledWith('Chat Deleted');
    expect(callbacks.notify).toHaveBeenCalledWith('Chat Deleted, But The Bot Could Not Be Blocked.');
    expect(callbacks.onError).not.toHaveBeenCalled();
  });

  it('deletes an owned channel, naming it in the toast and never blocking', async () => {
    bridge.deleteChat.mockResolvedValueOnce({ chatId: -1007, deleted: true, revoke: true });
    const { hook, callbacks } = setup(-1007);
    await act(async () => {
      hook.result.current.request(-1007, 'channel', 'Announcements');
    });

    await act(async () => {
      await hook.result.current.confirm();
    });

    expect(bridge.deleteChat).toHaveBeenCalledWith({ chatId: -1007, revoke: false });
    expect(bridge.blockUser).not.toHaveBeenCalled();
    expect(callbacks.drop).toHaveBeenCalledWith(-1007);
    expect(callbacks.notify).toHaveBeenCalledWith('Channel Deleted');
    expect(callbacks.replaceTo).toHaveBeenCalledWith({ view: 'list' });
  });

  it('keeps the chat when Telegram refuses the delete', async () => {
    const failure = new Error('nope');
    bridge.deleteChat.mockRejectedValueOnce(failure);
    const { hook, callbacks } = setup();
    await ask(hook);

    await act(async () => {
      await hook.result.current.confirm();
    });

    expect(callbacks.onError).toHaveBeenCalledWith(failure);
    expect(callbacks.drop).not.toHaveBeenCalled();
    expect(callbacks.notify).not.toHaveBeenCalled();
    expect(bridge.blockUser).not.toHaveBeenCalled();
  });

  it('leaves another open chat alone', async () => {
    bridge.deleteChat.mockResolvedValueOnce({ chatId: 7, deleted: true, revoke: false });
    const { hook, callbacks } = setup(9);
    await ask(hook);

    await act(async () => {
      await hook.result.current.confirm();
    });

    expect(callbacks.drop).toHaveBeenCalledWith(7);
    expect(callbacks.closeThread).not.toHaveBeenCalled();
    expect(callbacks.replaceTo).not.toHaveBeenCalled();
  });

  it("folds another tab's echo without toasting", () => {
    const { hook, callbacks } = setup();
    act(() => hook.result.current.applyDeletedChat(7));
    expect(callbacks.drop).toHaveBeenCalledWith(7);
    expect(callbacks.notify).not.toHaveBeenCalled();
    expect(callbacks.replaceTo).toHaveBeenCalledWith({ view: 'list' });
  });
});
