import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useShellUpdateHandler } from '../../apps/web/src/useShellUpdateHandler';
import type { MeDto, UpdateEvent } from '../../apps/web/src/types';

/**
The shell's one socket fold: a `me` event updates the shell identity and
still falls through to the dialog and thread folds (which rename the
account's own row), while removals keep owning their event outright.
*/
function setup() {
  const drafts = { prune: vi.fn(), applyEvent: vi.fn() };
  const options = {
    applyCommentUpdate: vi.fn(),
    applyThreadUpdate: vi.fn(),
    applyUpdate: vi.fn(),
    pruneDeleted: vi.fn(),
    pruneChatDeleted: vi.fn(),
    applyLeft: vi.fn(),
    applyDeletedChat: vi.fn(),
    drafts: drafts as never,
    applyMe: vi.fn(),
    selectedRef: { current: 7 as number | null },
  };
  const hook = renderHook(() => useShellUpdateHandler(options));
  return { hook, options, drafts };
}

const ME: MeDto = { id: 9, firstName: 'Ada', lastName: null, username: 'ada', phone: null, photo: null };

describe('useShellUpdateHandler', () => {
  it('folds a me event into the identity and still passes it to the list folds', () => {
    const { hook, options } = setup();
    const update: UpdateEvent = { type: 'me', me: ME };

    hook.result.current(update);

    expect(options.applyMe).toHaveBeenCalledWith(ME);
    expect(options.applyUpdate).toHaveBeenCalledWith(update, 7);
    expect(options.applyThreadUpdate).toHaveBeenCalledWith(update);
  });

  it('keeps a leave owning its event', () => {
    const { hook, options, drafts } = setup();

    hook.result.current({ type: 'left', chatId: 7 });

    expect(options.applyLeft).toHaveBeenCalledWith(7);
    expect(drafts.prune).toHaveBeenCalledWith(7);
    expect(options.applyUpdate).not.toHaveBeenCalled();
    expect(options.applyMe).not.toHaveBeenCalled();
  });

  it('does not touch the identity for other events', () => {
    const { hook, options } = setup();

    hook.result.current({ type: 'chat_profile', chatId: 7, title: 'Renamed' });

    expect(options.applyMe).not.toHaveBeenCalled();
  });
});
