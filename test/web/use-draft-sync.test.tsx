import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDraftSync } from '../../apps/web/src/useDraftSync';

/**
The composer's draft sync: typing debounces into one save, unmounting
flushes, the seeded text is never saved straight back, and an edit session
pauses syncing without deleting the server draft when it ends.
*/
beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

interface Options {
  enabled: boolean;
  text: string;
  replyToId: number | undefined;
  initialText: string;
  onSync: (text: string, replyToId?: number) => void;
}

function base(onSync: Options['onSync'], overrides: Partial<Options> = {}): Options {
  return { enabled: true, text: '', replyToId: undefined, initialText: '', onSync, ...overrides };
}

function draftHook(onSync: Options['onSync'], initial: Partial<Options> = {}) {
  return renderHook((props: Options) => useDraftSync(props), { initialProps: base(onSync, initial) });
}

describe('useDraftSync', () => {
  it('debounces typing into one save with the latest text', async () => {
    const onSync = vi.fn();
    const { rerender } = draftHook(onSync);
    await rerender(base(onSync, { text: 'h' }));
    await act(async () => vi.advanceTimersByTime(400));
    await rerender(base(onSync, { text: 'he' }));
    await act(async () => vi.advanceTimersByTime(400));
    expect(onSync).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTime(400));
    expect(onSync).toHaveBeenCalledTimes(1);
    expect(onSync).toHaveBeenCalledWith('he', undefined);
  });

  it('does not save the seeded text back', async () => {
    const onSync = vi.fn();
    draftHook(onSync, { text: 'restored', initialText: 'restored' });
    await act(async () => vi.advanceTimersByTime(2000));
    expect(onSync).not.toHaveBeenCalled();
  });

  it('saves a reply target change with the same text', async () => {
    const onSync = vi.fn();
    const { rerender } = draftHook(onSync, { text: 'hi', initialText: 'hi' });
    await rerender(base(onSync, { text: 'hi', initialText: 'hi', replyToId: 9 }));
    await act(async () => vi.advanceTimersByTime(800));
    expect(onSync).toHaveBeenCalledWith('hi', 9);
  });

  it('flushes the pending text on unmount', async () => {
    const onSync = vi.fn();
    const { rerender, unmount } = draftHook(onSync);
    await rerender(base(onSync, { text: 'unsent' }));
    unmount();
    expect(onSync).toHaveBeenCalledWith('unsent', undefined);
  });

  it('does not flush an already-synced text on unmount', () => {
    const onSync = vi.fn();
    const { unmount } = draftHook(onSync, { text: 'restored', initialText: 'restored' });
    unmount();
    expect(onSync).not.toHaveBeenCalled();
  });

  it('pauses while disabled and re-baselines when re-enabled', async () => {
    const onSync = vi.fn();
    const { rerender } = draftHook(onSync, { text: 'before edit', initialText: 'before edit' });
    await rerender(base(onSync, { text: 'edit text', initialText: 'before edit', enabled: false }));
    await act(async () => vi.advanceTimersByTime(2000));
    expect(onSync).not.toHaveBeenCalled();
    // The edit lifecycle clears the box; re-enabling must not delete the
    // server draft that predates the edit.
    await rerender(base(onSync, { text: '', initialText: 'before edit' }));
    await act(async () => vi.advanceTimersByTime(2000));
    expect(onSync).not.toHaveBeenCalled();
    // New typing after that saves again.
    await rerender(base(onSync, { text: 'fresh', initialText: 'before edit' }));
    await act(async () => vi.advanceTimersByTime(800));
    expect(onSync).toHaveBeenCalledWith('fresh', undefined);
  });
});
