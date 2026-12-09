import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Composer } from '../../apps/web/src/components/Composer';

/**
The composer's restored draft: the seed lands in the box, typing syncs it
back (debounced, reply target included), and clearing the box syncs the
deletion.
*/
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

type DraftSyncMock = ReturnType<typeof vi.fn<(text: string, replyToId?: number) => void>>;

function renderComposer(onDraftSync: DraftSyncMock, initialText?: string) {
  render(
    <Composer
      placeholder="Message"
      replyTarget={null}
      onCancelReply={() => {}}
      onSend={async () => {}}
      onAttach={async () => {}}
      initialText={initialText}
      onDraftSync={onDraftSync}
    />,
  );
  return screen.getByPlaceholderText('Message') as HTMLTextAreaElement;
}

describe('Composer drafts', () => {
  it('seeds the box with the restored draft and saves nothing back unchanged', async () => {
    vi.useFakeTimers();
    const onDraftSync = vi.fn<(text: string, replyToId?: number) => void>();
    const textarea = renderComposer(onDraftSync, 'half typed');
    expect(textarea.value).toBe('half typed');
    await act(async () => vi.advanceTimersByTime(2000));
    expect(onDraftSync).not.toHaveBeenCalled();
  });

  it('debounces typed text into a draft sync', async () => {
    vi.useFakeTimers();
    const onDraftSync = vi.fn<(text: string, replyToId?: number) => void>();
    const textarea = renderComposer(onDraftSync);
    fireEvent.change(textarea, { target: { value: 'hello' } });
    await act(async () => vi.advanceTimersByTime(400));
    expect(onDraftSync).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTime(400));
    expect(onDraftSync).toHaveBeenCalledWith('hello', undefined);
  });

  it('syncs the deletion when the box is emptied', async () => {
    vi.useFakeTimers();
    const onDraftSync = vi.fn<(text: string, replyToId?: number) => void>();
    const textarea = renderComposer(onDraftSync, 'was here');
    fireEvent.change(textarea, { target: { value: '' } });
    await act(async () => vi.advanceTimersByTime(800));
    expect(onDraftSync).toHaveBeenCalledWith('', undefined);
  });
});
