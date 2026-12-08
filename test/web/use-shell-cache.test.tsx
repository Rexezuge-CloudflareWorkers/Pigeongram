import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UpdateEvent } from '../../apps/web/src/types';

/**
The shell's share of the browser cache. Both writes are best-effort and the
engine stays the truth, so these cases pin which update prunes what, and
that a refusal never surfaces.
*/

const cache = vi.hoisted(() => ({
  dropChat: vi.fn(async (): Promise<void> => {}),
  dropDeletedMessages: vi.fn(async (): Promise<void> => {}),
  isCacheAvailable: vi.fn(() => true),
  purgeAll: vi.fn(async (): Promise<void> => {}),
  setCacheOwner: vi.fn(),
}));

vi.mock('../../apps/web/src/cache', () => ({
  dropChat: cache.dropChat,
  dropDeletedMessages: cache.dropDeletedMessages,
  isCacheAvailable: cache.isCacheAvailable,
  purgeAll: cache.purgeAll,
}));
vi.mock('../../apps/web/src/cache/settings', () => ({ setCacheOwner: cache.setCacheOwner }));

const { useShellCache } = await import('../../apps/web/src/components/useShellCache');

describe('useShellCache', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    cache.isCacheAvailable.mockReturnValue(true);
  });

  afterEach(() => {
    cleanup();
  });

  it('prunes the deleted ids from a named chat', () => {
    const { result } = renderHook(() => useShellCache());
    const update: UpdateEvent = { type: 'deleted', chatId: 7, messageIds: [11, 12] };

    act(() => {
      result.current.pruneDeleted(update);
    });

    expect(cache.dropDeletedMessages).toHaveBeenCalledWith(7, [11, 12]);
  });

  it('drops every projection of a chat whose history was deleted', () => {
    const { result } = renderHook(() => useShellCache());

    act(() => {
      result.current.pruneChatDeleted({ type: 'chat_deleted', chatId: 7 });
    });

    expect(cache.dropChat).toHaveBeenCalledWith(7);
    expect(cache.dropDeletedMessages).not.toHaveBeenCalled();
  });

  it('ignores an account-level delete that names no peer', () => {
    const { result } = renderHook(() => useShellCache());

    act(() => {
      result.current.pruneDeleted({ type: 'deleted', chatId: null, messageIds: [11] });
    });

    expect(cache.dropDeletedMessages).not.toHaveBeenCalled();
  });

  it('ignores an update that is not a delete', () => {
    const { result } = renderHook(() => useShellCache());

    act(() => {
      result.current.pruneDeleted({ type: 'read', chatId: 7, maxId: 10, unread: 0, inbox: true });
    });

    expect(cache.dropDeletedMessages).not.toHaveBeenCalled();
  });

  it('does nothing when the cache is unavailable', () => {
    cache.isCacheAvailable.mockReturnValue(false);
    const { result } = renderHook(() => useShellCache());

    act(() => {
      result.current.pruneDeleted({ type: 'deleted', chatId: 7, messageIds: [11] });
    });

    expect(cache.dropDeletedMessages).not.toHaveBeenCalled();
  });

  it('purges the projections and releases the owner on sign-out', () => {
    const { result } = renderHook(() => useShellCache());

    act(() => {
      result.current.purge();
    });

    expect(cache.purgeAll).toHaveBeenCalledTimes(1);
    expect(cache.setCacheOwner).toHaveBeenCalledWith(null);
  });

  it('keeps a failed prune from surfacing', async () => {
    cache.dropDeletedMessages.mockRejectedValueOnce(new Error('quota'));
    const { result } = renderHook(() => useShellCache());

    expect(() => {
      act(() => {
        result.current.pruneDeleted({ type: 'deleted', chatId: 7, messageIds: [11] });
      });
    }).not.toThrow();
    await Promise.resolve();
  });

  it('keeps a failed chat prune from surfacing', async () => {
    cache.dropChat.mockRejectedValueOnce(new Error('quota'));
    const { result } = renderHook(() => useShellCache());

    expect(() => {
      act(() => {
        result.current.pruneChatDeleted({ type: 'chat_deleted', chatId: 7 });
      });
    }).not.toThrow();
    await Promise.resolve();
  });
});
