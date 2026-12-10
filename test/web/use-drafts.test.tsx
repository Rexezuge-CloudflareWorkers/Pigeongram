import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const saveDraft = vi.hoisted(() => vi.fn(async () => ({ chatId: 0, text: null, replyToMsgId: null })));
vi.mock('../../apps/web/src/api', () => ({ saveDraft }));

import { useDrafts } from '../../apps/web/src/useDrafts';

/**
The shell's draft map: boot snapshot, live folds, the save path, and the
comments routing — server draft once the thread exists, local hold before.
*/
afterEach(() => {
  cleanup();
  saveDraft.mockClear();
});

describe('useDrafts', () => {
  it('folds a save locally and calls the bridge', async () => {
    const { result } = renderHook(() => useDrafts());
    await act(async () => {
      await result.current.save(7, 'hello', 42);
    });
    expect(saveDraft).toHaveBeenCalledWith({ chatId: 7, text: 'hello', replyTo: 42 });
    expect(result.current.forChat(7)).toMatchObject({ text: 'hello', replyToMsgId: 42 });
  });

  it('deletes locally and on the server for an emptied box', async () => {
    const { result } = renderHook(() => useDrafts());
    await act(async () => {
      await result.current.save(7, 'hello');
      await result.current.save(7, '');
    });
    expect(saveDraft).toHaveBeenLastCalledWith({ chatId: 7, text: null, replyTo: undefined });
    expect(result.current.forChat(7)).toBeUndefined();
  });

  it('applies the boot snapshot and live events', () => {
    const { result } = renderHook(() => useDrafts());
    act(() => {
      result.current.applySnapshot([{ chatId: 7, text: 'boot', replyToMsgId: null, date: 1 }]);
    });
    expect(result.current.forChat(7)?.text).toBe('boot');
    act(() => {
      result.current.applyEvent({ chatId: 7, text: 'edited elsewhere', replyToMsgId: 3, date: 2 });
    });
    expect(result.current.forChat(7)).toMatchObject({ text: 'edited elsewhere', replyToMsgId: 3 });
    act(() => {
      result.current.applyEvent({ chatId: 7, text: null, replyToMsgId: null, date: 3 });
    });
    expect(result.current.forChat(7)).toBeUndefined();
  });

  it('only restores a comments draft that answers the thread root', async () => {
    const { result } = renderHook(() => useDrafts());
    await act(async () => {
      await result.current.save(-1005, 'a comment', 50);
    });
    expect(result.current.forComments(-1005, 50)?.text).toBe('a comment');
    expect(result.current.forComments(-1005, 51)).toBeUndefined();
  });

  it('holds a pre-thread comment locally and flushes it once the thread exists', async () => {
    const { result } = renderHook(() => useDrafts());
    await act(async () => {
      await result.current.saveForComments({
        channelId: -1009,
        postId: 77,
        discussionChatId: null,
        rootId: null,
        text: 'first!',
      });
    });
    expect(saveDraft).not.toHaveBeenCalled();
    expect(result.current.localFor(-1009, 77)?.text).toBe('first!');

    await act(async () => {
      await result.current.flushLocal(-1009, 77, -1005, 50);
    });
    expect(saveDraft).toHaveBeenCalledWith({ chatId: -1005, text: 'first!', replyTo: 50 });
    expect(result.current.localFor(-1009, 77)).toBeUndefined();
    expect(result.current.forComments(-1005, 50)?.text).toBe('first!');
  });

  it('saves a comment straight to the discussion peer once resolved', async () => {
    const { result } = renderHook(() => useDrafts());
    await act(async () => {
      await result.current.saveForComments({
        channelId: -1009,
        postId: 77,
        discussionChatId: -1005,
        rootId: 50,
        text: 'top level',
      });
    });
    expect(saveDraft).toHaveBeenCalledWith({ chatId: -1005, text: 'top level', replyTo: 50 });
    expect(result.current.localFor(-1009, 77)).toBeUndefined();
  });

  it('keeps each topic draft apart and restores only into its own thread', async () => {
    const { result } = renderHook(() => useDrafts());
    await act(async () => {
      await result.current.save(7, 'in topic nine', 42, 9);
      await result.current.save(7, 'plain');
    });
    expect(saveDraft).toHaveBeenCalledWith({ chatId: 7, text: 'in topic nine', replyTo: 42, topicId: 9 });
    expect(result.current.forChat(7, 9)?.text).toBe('in topic nine');
    expect(result.current.forChat(7, 10)).toBeUndefined();
    expect(result.current.forChat(7)?.text).toBe('plain');
    // General is the plain draft's thread: the same key answers.
    expect(result.current.forChat(7, 1)?.text).toBe('plain');
  });

  it('sends no topic for General and folds a topic snapshot under its topic', async () => {
    const { result } = renderHook(() => useDrafts());
    await act(async () => {
      await result.current.save(7, 'general', undefined, 1);
    });
    expect(saveDraft).toHaveBeenCalledWith({ chatId: 7, text: 'general', replyTo: undefined });

    act(() => {
      result.current.applySnapshot([{ chatId: 7, text: 'topic draft', replyToMsgId: null, topicId: 9, date: 1 }]);
    });
    expect(result.current.forChat(7, 9)?.text).toBe('topic draft');
    expect(result.current.forChat(7)).toBeUndefined();
    act(() => {
      result.current.applyEvent({ chatId: 7, text: null, replyToMsgId: null, topicId: 9, date: 2 });
    });
    expect(result.current.forChat(7, 9)).toBeUndefined();
  });

  it('prunes a removed chat and clears everything on sign-out', async () => {
    const { result } = renderHook(() => useDrafts());
    await act(async () => {
      await result.current.save(7, 'hello');
    });
    act(() => result.current.prune(7));
    expect(result.current.forChat(7)).toBeUndefined();
    await act(async () => {
      await result.current.save(8, 'again');
    });
    act(() => result.current.clear());
    expect(result.current.forChat(8)).toBeUndefined();
  });
});
