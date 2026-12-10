import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DialogDto, MeDto, UpdateEvent } from '../../apps/web/src/types';

const fetchDialogs = vi.fn<() => Promise<{ dialogs: DialogDto[] }>>();
const fetchArchivedDialogs = vi.fn<() => Promise<{ dialogs: DialogDto[] }>>();
const setArchivedRpc = vi.fn<() => Promise<unknown>>();
const setPinnedRpc = vi.fn<() => Promise<unknown>>();
const setMutedRpc = vi.fn<() => Promise<unknown>>();
const setAutoDeleteRpc = vi.fn<() => Promise<unknown>>();
const setBlockedRpc = vi.fn<() => Promise<unknown>>();
const setUnreadMarkedRpc = vi.fn<() => Promise<unknown>>();
const isCacheAvailable = vi.hoisted(() => vi.fn(() => true));
const readDialogs = vi.hoisted(() => vi.fn());

vi.mock('../../apps/web/src/api', () => ({
  fetchDialogs,
  fetchArchivedDialogs,
  setArchived: setArchivedRpc,
  setPinned: setPinnedRpc,
  setMuted: setMutedRpc,
  setAutoDelete: setAutoDeleteRpc,
  setBlocked: setBlockedRpc,
  setUnreadMarked: setUnreadMarkedRpc,
}));

vi.mock('../../apps/web/src/cache', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../apps/web/src/cache')>();
  return { ...actual, isCacheAvailable, readDialogs };
});

const { useDialogs } = await import('../../apps/web/src/useDialogs');

const ME: MeDto = { id: 1, firstName: 'Me', lastName: null, username: null, phone: null, photo: null };

function snapshot(dialogs: DialogDto[]) {
  return { dialogs, archived: [], me: ME, savedAt: 0 };
}

function dialog(id: number): DialogDto {
  return {
    chat: {
      id,
      kind: 'user',
      title: `Chat ${String(id)}`,
      username: null,
      photo: null,
      canSendMessages: true,
      canDeleteMessages: true,
      canPinMessages: true,
      canLeave: false,
      canBlock: false,
      canSetAutoDelete: false,
      canEditProfile: false,
      presence: null,
    },
    lastMessage: null,
    unread: 0,
    readInboxMaxId: 0,
    readOutboxMaxId: 0,
    pinned: false,
    muted: false,
    archived: false,
    autoDeletePeriodSeconds: null,
  };
}

function deferred(): { promise: Promise<unknown>; settle: (value: unknown) => void; fail: (error: unknown) => void } {
  let settle!: (value: unknown) => void;
  let fail!: (error: unknown) => void;
  const promise = new Promise<unknown>((resolve, reject) => {
    settle = resolve;
    fail = reject;
  });
  return { promise, settle, fail };
}

describe('useDialogs optimistic rollback', () => {
  beforeEach(() => {
    fetchDialogs.mockReset().mockResolvedValue({ dialogs: [dialog(1), dialog(2)] });
    fetchArchivedDialogs.mockReset().mockResolvedValue({ dialogs: [] });
    setArchivedRpc.mockReset();
    setPinnedRpc.mockReset();
    setMutedRpc.mockReset();
    setAutoDeleteRpc.mockReset();
    setBlockedRpc.mockReset();
    setUnreadMarkedRpc.mockReset();
    isCacheAvailable.mockReset().mockReturnValue(true);
    readDialogs.mockReset();
  });

  it('undoes an archive move without discarding a live update received meanwhile', async () => {
    const pending = deferred();
    setArchivedRpc.mockReturnValue(pending.promise);
    const { result } = renderHook(() => useDialogs({ onError: vi.fn(), onNotice: vi.fn() }));
    await act(async () => {
      await result.current.load();
    });

    let move!: Promise<void>;
    await act(async () => {
      move = result.current.setArchived(1, true);
    });
    expect(result.current.find(1)?.archived).toBe(true);

    // A pin arrives for a different chat while the bridge call is in flight.
    await act(async () => {
      result.current.applyUpdate({ type: 'pinned', chatId: 2, pinned: true } satisfies UpdateEvent, null);
    });

    await act(async () => {
      pending.fail(new Error('refused'));
      await move;
    });

    expect(result.current.find(1)?.archived).toBe(false);
    expect(result.current.find(2)?.pinned).toBe(true);
  });

  it('undoes a pin without discarding a live update received meanwhile', async () => {
    const pending = deferred();
    setPinnedRpc.mockReturnValue(pending.promise);
    const { result } = renderHook(() => useDialogs({ onError: vi.fn(), onNotice: vi.fn() }));
    await act(async () => {
      await result.current.load();
    });

    let pin!: Promise<void>;
    await act(async () => {
      pin = result.current.setPinned(1, true);
    });
    expect(result.current.find(1)?.pinned).toBe(true);

    await act(async () => {
      result.current.applyUpdate({ type: 'pinned', chatId: 2, pinned: true } satisfies UpdateEvent, null);
    });

    await act(async () => {
      pending.fail(new Error('refused'));
      await pin;
    });

    expect(result.current.find(1)?.pinned).toBe(false);
    expect(result.current.find(2)?.pinned).toBe(true);
  });

  it('undoes a mute without discarding a live update received meanwhile', async () => {
    const pending = deferred();
    setMutedRpc.mockReturnValue(pending.promise);
    const onNotice = vi.fn();
    const { result } = renderHook(() => useDialogs({ onError: vi.fn(), onNotice }));
    await act(async () => {
      await result.current.load();
    });

    let mute!: Promise<void>;
    await act(async () => {
      mute = result.current.setMuted(1, true);
    });
    expect(result.current.find(1)?.muted).toBe(true);
    // The row never moves for a mute: the order is the activity order.
    expect(result.current.main.map((entry) => entry.chat.id)).toEqual([1, 2]);

    await act(async () => {
      result.current.applyUpdate({ type: 'muted', chatId: 2, muted: true } satisfies UpdateEvent, null);
    });

    await act(async () => {
      pending.fail(new Error('refused'));
      await mute;
    });

    expect(result.current.find(1)?.muted).toBe(false);
    expect(result.current.find(2)?.muted).toBe(true);
    expect(onNotice).not.toHaveBeenCalled();
  });

  it('undoes an auto-delete change without discarding a live update received meanwhile', async () => {
    fetchDialogs.mockResolvedValue({ dialogs: [{ ...dialog(1), autoDeletePeriodSeconds: 604_800 }, dialog(2)] });
    const pending = deferred();
    setAutoDeleteRpc.mockReturnValue(pending.promise);
    const onNotice = vi.fn();
    const { result } = renderHook(() => useDialogs({ onError: vi.fn(), onNotice }));
    await act(async () => {
      await result.current.load();
    });

    let change!: Promise<void>;
    await act(async () => {
      change = result.current.setAutoDelete(1, 86_400);
    });
    expect(result.current.find(1)?.autoDeletePeriodSeconds).toBe(86_400);
    // The row never moves for a timer change: the order is the activity order.
    expect(result.current.main.map((entry) => entry.chat.id)).toEqual([1, 2]);

    await act(async () => {
      result.current.applyUpdate({ type: 'auto_delete', chatId: 2, periodSeconds: 2_678_400 } satisfies UpdateEvent, null);
    });

    await act(async () => {
      pending.fail(new Error('refused'));
      await change;
    });

    expect(result.current.find(1)?.autoDeletePeriodSeconds).toBe(604_800);
    expect(result.current.find(2)?.autoDeletePeriodSeconds).toBe(2_678_400);
    expect(onNotice).not.toHaveBeenCalled();
  });

  it('announces the new period once the bridge has answered, and clearing the timer', async () => {
    setAutoDeleteRpc.mockResolvedValue({ chatId: 1, periodSeconds: 604_800, autoDelete: true });
    const onNotice = vi.fn();
    const { result } = renderHook(() => useDialogs({ onError: vi.fn(), onNotice }));
    await act(async () => {
      await result.current.load();
    });

    await act(async () => {
      await result.current.setAutoDelete(1, 604_800);
    });

    expect(setAutoDeleteRpc).toHaveBeenCalledWith(1, 604_800);
    expect(result.current.find(1)?.autoDeletePeriodSeconds).toBe(604_800);
    expect(onNotice).toHaveBeenCalledWith('Messages Will Auto-Delete In 1 Week');

    await act(async () => {
      await result.current.setAutoDelete(1, 0);
    });

    expect(result.current.find(1)?.autoDeletePeriodSeconds).toBe(0);
    expect(onNotice).toHaveBeenCalledWith('Auto-Delete Turned Off');
  });

  it('folds a live auto-delete update, and ignores one for an unknown chat', async () => {
    const { result } = renderHook(() => useDialogs({ onError: vi.fn(), onNotice: vi.fn() }));
    await act(async () => {
      await result.current.load();
    });

    await act(async () => {
      result.current.applyUpdate({ type: 'auto_delete', chatId: 1, periodSeconds: 86_400 } satisfies UpdateEvent, null);
      result.current.applyUpdate({ type: 'auto_delete', chatId: 999, periodSeconds: 86_400 } satisfies UpdateEvent, null);
    });

    expect(result.current.find(1)?.autoDeletePeriodSeconds).toBe(86_400);
    expect(result.current.find(999)).toBeUndefined();
    expect(result.current.main.map((entry) => entry.chat.id)).toEqual([1, 2]);
  });

  it('announces a mute once the bridge has answered', async () => {
    setMutedRpc.mockResolvedValue({ chatId: 1, muted: true });
    const onNotice = vi.fn();
    const { result } = renderHook(() => useDialogs({ onError: vi.fn(), onNotice }));
    await act(async () => {
      await result.current.load();
    });

    await act(async () => {
      await result.current.setMuted(1, true);
    });

    expect(setMutedRpc).toHaveBeenCalledWith(1, true, undefined);
    expect(result.current.find(1)?.muted).toBe(true);
    expect(onNotice).toHaveBeenCalledWith('Chat Muted');
  });

  it('announces a timed mute with its duration once the bridge has answered', async () => {
    setMutedRpc.mockResolvedValue({ chatId: 1, muted: true, muteUntil: 1_700_028_800 });
    const onNotice = vi.fn();
    const { result } = renderHook(() => useDialogs({ onError: vi.fn(), onNotice }));
    await act(async () => {
      await result.current.load();
    });

    const muteUntil = Math.floor(Date.now() / 1000) + 28_800;
    await act(async () => {
      await result.current.setMuted(1, true, muteUntil);
    });

    expect(setMutedRpc).toHaveBeenCalledWith(1, true, muteUntil);
    expect(result.current.find(1)?.muted).toBe(true);
    expect(result.current.find(1)?.muteUntil).toBe(muteUntil);
    expect(onNotice).toHaveBeenCalledWith('Chat Muted For 8 Hours');
  });

  it('undoes an unread mark without discarding a live update received meanwhile', async () => {
    const pending = deferred();
    setUnreadMarkedRpc.mockReturnValue(pending.promise);
    const onNotice = vi.fn();
    const { result } = renderHook(() => useDialogs({ onError: vi.fn(), onNotice }));
    await act(async () => {
      await result.current.load();
    });

    let mark!: Promise<void>;
    await act(async () => {
      mark = result.current.setUnreadMarked(1, true);
    });
    expect(result.current.find(1)?.unreadMarked).toBe(true);
    // The row never moves for a mark: the order is the activity order.
    expect(result.current.main.map((entry) => entry.chat.id)).toEqual([1, 2]);

    await act(async () => {
      result.current.applyUpdate({ type: 'unread_marked', chatId: 2, marked: true } satisfies UpdateEvent, null);
    });

    await act(async () => {
      pending.fail(new Error('refused'));
      await mark;
    });

    expect(result.current.find(1)?.unreadMarked ?? false).toBe(false);
    expect(result.current.find(2)?.unreadMarked).toBe(true);
    expect(onNotice).not.toHaveBeenCalled();
  });

  it('announces a mark once the bridge has answered, and clearing it stays silent', async () => {
    setUnreadMarkedRpc.mockResolvedValue({ chatId: 1, unreadMarked: true });
    const onNotice = vi.fn();
    const { result } = renderHook(() => useDialogs({ onError: vi.fn(), onNotice }));
    await act(async () => {
      await result.current.load();
    });

    await act(async () => {
      await result.current.setUnreadMarked(1, true);
    });

    expect(setUnreadMarkedRpc).toHaveBeenCalledWith(1, true);
    expect(result.current.find(1)?.unreadMarked).toBe(true);
    expect(onNotice).toHaveBeenCalledWith('Chat Marked As Unread');
    onNotice.mockClear();

    await act(async () => {
      await result.current.setUnreadMarked(1, false);
    });

    expect(setUnreadMarkedRpc).toHaveBeenLastCalledWith(1, false);
    expect(result.current.find(1)?.unreadMarked).toBe(false);
    expect(onNotice).not.toHaveBeenCalled();
  });

  it('folds a live unread-mark update, and ignores one for an unknown chat', async () => {
    const { result } = renderHook(() => useDialogs({ onError: vi.fn(), onNotice: vi.fn() }));
    await act(async () => {
      await result.current.load();
    });

    await act(async () => {
      result.current.applyUpdate({ type: 'unread_marked', chatId: 1, marked: true } satisfies UpdateEvent, null);
      result.current.applyUpdate({ type: 'unread_marked', chatId: 999, marked: true } satisfies UpdateEvent, null);
    });

    expect(result.current.find(1)?.unreadMarked).toBe(true);
    expect(result.current.find(999)).toBeUndefined();
  });

  it('undoes a block without discarding a live update received meanwhile', async () => {
    const pending = deferred();
    setBlockedRpc.mockReturnValue(pending.promise);
    const onNotice = vi.fn();
    const { result } = renderHook(() => useDialogs({ onError: vi.fn(), onNotice }));
    await act(async () => {
      await result.current.load();
    });

    let block!: Promise<void>;
    await act(async () => {
      block = result.current.setBlocked(1, true);
    });
    expect(result.current.find(1)?.chat.blocked).toBe(true);

    await act(async () => {
      result.current.applyUpdate({ type: 'blocked', chatId: 2, blocked: true } satisfies UpdateEvent, null);
    });

    await act(async () => {
      pending.fail(new Error('refused'));
      await block;
    });

    expect(result.current.find(1)?.chat.blocked ?? false).toBe(false);
    expect(result.current.find(2)?.chat.blocked).toBe(true);
    expect(onNotice).not.toHaveBeenCalled();
  });

  it('announces a block and an unblock once the bridge has answered', async () => {
    setBlockedRpc.mockResolvedValue({ chatId: 1, blocked: true });
    const onNotice = vi.fn();
    const { result } = renderHook(() => useDialogs({ onError: vi.fn(), onNotice }));
    await act(async () => {
      await result.current.load();
    });

    await act(async () => {
      await result.current.setBlocked(1, true);
    });
    expect(setBlockedRpc).toHaveBeenCalledWith(1, true);
    expect(onNotice).toHaveBeenCalledWith('User Blocked');

    await act(async () => {
      await result.current.setBlocked(1, false);
    });
    expect(setBlockedRpc).toHaveBeenCalledWith(1, false);
    expect(onNotice).toHaveBeenCalledWith('User Unblocked');
  });
});

describe('useDialogs cache restore', () => {
  it('marks a restored cached list as receiving until the fresh read lands', async () => {
    readDialogs.mockResolvedValue(snapshot([dialog(1)]));
    const { result } = renderHook(() => useDialogs({ onError: vi.fn(), onNotice: vi.fn() }));

    await act(async () => {
      await result.current.hydrate(1);
    });

    expect(result.current.loading).toBe(false);
    expect(result.current.receiving).toBe(true);
    expect(result.current.all).toHaveLength(1);

    await act(async () => {
      result.current.apply([dialog(2)]);
    });

    expect(result.current.receiving).toBe(false);
    expect(result.current.find(2)).toBeDefined();
  });

  it('does not call an empty snapshot a receiving list', async () => {
    readDialogs.mockResolvedValue(snapshot([]));
    const { result } = renderHook(() => useDialogs({ onError: vi.fn(), onNotice: vi.fn() }));

    await act(async () => {
      await result.current.hydrate(1);
    });

    expect(result.current.loading).toBe(false);
    expect(result.current.receiving).toBe(false);
  });

  it('clears receiving when the fallback read settles', async () => {
    readDialogs.mockResolvedValue(snapshot([dialog(1)]));
    const { result } = renderHook(() => useDialogs({ onError: vi.fn(), onNotice: vi.fn() }));

    await act(async () => {
      await result.current.hydrate(1);
    });
    expect(result.current.receiving).toBe(true);

    await act(async () => {
      await result.current.load();
    });

    expect(result.current.receiving).toBe(false);
    expect(result.current.all).toHaveLength(2);
  });
});
