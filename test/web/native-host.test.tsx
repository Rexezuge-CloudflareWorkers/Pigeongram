import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChatDto } from '../../apps/web/src/types';
import type { DraftsController } from '../../apps/web/src/useDrafts';

const mocks = vi.hoisted(() => ({
  syncNativeTheme: vi.fn(),
  takeNativePendingShare: vi.fn<() => string | null>(),
  useNativePushSync: vi.fn(),
  shell: {
    connected: true,
    capabilities: { push: true, share: true, calls: true },
    pushAvailable: true,
    pushEnabled: false,
    pushEndpoint: null,
    pendingRefresh: null,
    pendingShare: 'shared' as string | null,
    visible: true,
  },
}));

vi.mock('../../apps/web/src/native-push', () => ({ useNativePushSync: mocks.useNativePushSync }));
vi.mock('../../apps/web/src/native-shell', () => ({
  syncNativeTheme: mocks.syncNativeTheme,
  takeNativePendingShare: mocks.takeNativePendingShare,
  useNativeShell: () => mocks.shell,
}));

import { useNativeShellHost } from '../../apps/web/src/native-host';
import { themeSurface } from '../../apps/web/src/components/useDynamicColor';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('the native shell host', () => {
  it('syncs theme, drains one shared draft per chat pick, and exposes queued text', () => {
    const save = vi.fn(async () => {});
    const drafts = { save } as unknown as DraftsController;
    const openFoundChat = vi.fn();
    const { result } = renderHook(() => useNativeShellHost({ theme: 'dark', seed: 'indigo', drafts, openFoundChat }));

    expect(mocks.useNativePushSync).toHaveBeenCalledTimes(1);
    expect(mocks.syncNativeTheme).toHaveBeenCalledWith('dark', themeSurface('dark', 'indigo'));
    expect(result.current.share.text).toBe('shared');

    const chat = { id: 42 } as ChatDto;
    mocks.takeNativePendingShare.mockReturnValueOnce('shared');
    act(() => result.current.share.select(chat));
    expect(save).toHaveBeenCalledWith(42, 'shared');
    expect(openFoundChat).toHaveBeenCalledWith(chat);

    // A selection with nothing waiting is a no-op.
    mocks.takeNativePendingShare.mockReturnValueOnce(null);
    act(() => result.current.share.select(chat));
    expect(save).toHaveBeenCalledTimes(1);
    expect(openFoundChat).toHaveBeenCalledTimes(1);

    // Dismissing discards the current share and queues the next one.
    mocks.takeNativePendingShare.mockReturnValueOnce('next');
    act(() => result.current.share.close());
    expect(mocks.takeNativePendingShare).toHaveBeenCalledTimes(3);
  });
});
