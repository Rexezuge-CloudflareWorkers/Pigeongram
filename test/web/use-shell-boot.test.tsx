import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const fetchBootstrap = vi.hoisted(() => vi.fn());
const claimCacheOwner = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('../../apps/web/src/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../apps/web/src/api')>();
  return { ...actual, fetchBootstrap };
});
vi.mock('../../apps/web/src/cache', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../apps/web/src/cache')>();
  return { ...actual, claimCacheOwner };
});

import { useShellBoot } from '../../apps/web/src/useShellBoot';
import type { Route } from '../../apps/web/src/routes';
import type { DialogDto, MeDto } from '../../apps/web/src/types';

const ME: MeDto = { id: 1, firstName: 'Me', lastName: null, username: null, phone: null, photo: null };
const DIALOG = { chat: { id: 2 }, archived: true } as DialogDto;
const CHAT_ROUTE: Route = { view: 'chat', chatId: 2, postId: null, topicId: null };

function options(overrides: Partial<Parameters<typeof useShellBoot>[0]> = {}): Parameters<typeof useShellBoot>[0] {
  return {
    initialMe: ME,
    setMe: vi.fn(),
    hydrateDialogs: vi.fn(async () => {}),
    applyDialogs: vi.fn(),
    loadDialogs: vi.fn(async () => {}),
    loadArchive: vi.fn(async () => {}),
    canOpen: vi.fn(() => true),
    findDialog: vi.fn(() => DIALOG),
    bootRouter: vi.fn(),
    currentRoute: vi.fn(() => CHAT_ROUTE),
    prepareInitialRoute: vi.fn(async () => {}),
    replaceTo: vi.fn(),
    onArchiveContext: vi.fn(),
    ...overrides,
  };
}

describe('useShellBoot', () => {
  it('claims the cache for the booting account before painting the list', async () => {
    fetchBootstrap.mockReturnValue(new Promise(() => {}));
    const order: string[] = [];
    claimCacheOwner.mockImplementation(async () => void order.push('owner'));
    const opts = options({
      hydrateDialogs: vi.fn(async () => {
        order.push('hydrate');
      }),
    });
    renderHook(() => useShellBoot(opts));

    await vi.waitFor(() => expect(order).toEqual(['owner', 'hydrate']));
    expect(claimCacheOwner).toHaveBeenCalledWith('1');
  });

  it('falls back to the single list read when the combined boot fails', async () => {
    fetchBootstrap.mockRejectedValueOnce(new Error('offline'));
    const opts = options({ canOpen: vi.fn(() => false) });
    renderHook(() => useShellBoot(opts));

    await vi.waitFor(() => expect(opts.loadDialogs).toHaveBeenCalledOnce());
    expect(opts.bootRouter).toHaveBeenCalledOnce();
  });

  it('resolves an archived chat after the boot settles', async () => {
    fetchBootstrap.mockResolvedValueOnce({ me: ME, dialogs: [DIALOG], drafts: [] });
    const canOpen = vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(false);
    const opts = options({ canOpen });
    renderHook(() => useShellBoot(opts));

    await vi.waitFor(() => expect(opts.onArchiveContext).toHaveBeenCalledWith(true));
    expect(opts.loadArchive).toHaveBeenCalledOnce();
    expect(opts.bootRouter).toHaveBeenCalledOnce();
  });

  it('sends a deep link to the list when the boot cannot find its chat', async () => {
    fetchBootstrap.mockResolvedValueOnce({ me: ME, dialogs: [DIALOG], drafts: [] });
    const canOpen = vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(false);
    const opts = options({ canOpen, findDialog: vi.fn((): DialogDto | undefined => undefined) });
    renderHook(() => useShellBoot(opts));

    await vi.waitFor(() => expect(opts.replaceTo).toHaveBeenCalledWith({ view: 'list' }));
  });

  it('boots the chat list before the boot read lands', async () => {
    // The cached sidebar is already paintable, and its rows have to navigate
    // while the bridge read is still in flight.
    fetchBootstrap.mockReturnValue(new Promise(() => {}));
    const opts = options({ currentRoute: vi.fn((): Route => ({ view: 'list' })) });
    renderHook(() => useShellBoot(opts));

    await vi.waitFor(() => expect(opts.bootRouter).toHaveBeenCalledOnce());
    expect(opts.applyDialogs).not.toHaveBeenCalled();
  });

  it('boots a deep link as soon as the cached list names its chat', async () => {
    fetchBootstrap.mockReturnValue(new Promise(() => {}));
    const opts = options();
    renderHook(() => useShellBoot(opts));

    await vi.waitFor(() => expect(opts.bootRouter).toHaveBeenCalledOnce());
    // The snapshot's dialogs resolved the chat, so no bridge call was needed
    // to open it.
    expect(opts.prepareInitialRoute).toHaveBeenCalledWith(CHAT_ROUTE);
  });

  it('reads the archive before booting a deep link the batch list misses', async () => {
    const order: string[] = [];
    fetchBootstrap.mockResolvedValue({ me: ME, dialogs: [DIALOG], drafts: [] });
    let archived = false;
    const opts = options({
      loadArchive: vi.fn(async () => {
        archived = true;
        order.push('archive');
      }),
      canOpen: vi.fn(() => archived),
      bootRouter: vi.fn(() => order.push('boot')),
    });
    renderHook(() => useShellBoot(opts));

    await vi.waitFor(() => expect(opts.bootRouter).toHaveBeenCalledOnce());
    expect(order).toEqual(['archive', 'boot']);
  });
});
