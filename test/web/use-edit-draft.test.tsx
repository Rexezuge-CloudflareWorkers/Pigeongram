import { act, cleanup, renderHook } from '@testing-library/react';
import type { Mock } from 'vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useEditDraft } from '../../apps/web/src/useEditDraft';
import type { MessageDto } from '../../apps/web/src/types';

/**
The composer's draft seeding. The target is keyed by message id, so a live
edit that refreshes the DTO must not overwrite what the reader is typing, and
closing the target clears the draft exactly once.
*/

function message(overrides: Partial<MessageDto> = {}): MessageDto {
  return {
    id: 10,
    chatId: 1,
    groupedId: null,
    senderId: 1,
    senderName: 'Alice',
    senderPhoto: null,
    outgoing: true,
    date: 1,
    pinned: false,
    editDate: null,
    text: 'Hello',
    entities: [],
    rich: null,
    reactions: [],
    service: false,
    media: null,
    webPage: null,
    poll: null,
    markup: null,
    replyKeyboard: null,
    reply: null,
    forward: null,
    views: null,
    comments: null,
    ...overrides,
  };
}

interface Harness {
  setDraft: Mock<(text: string) => void>;
  setMenuOpen: Mock<(open: boolean) => void>;
  textarea: { current: HTMLTextAreaElement | null };
}

function harness(): Harness {
  // Focus only moves to an element that is in the document.
  const textarea = document.createElement('textarea');
  document.body.replaceChildren(textarea);
  return { setDraft: vi.fn<(text: string) => void>(), setMenuOpen: vi.fn<(open: boolean) => void>(), textarea: { current: textarea } };
}

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
});

describe('useEditDraft', () => {
  it('seeds the draft and closes the menu when an edit opens', () => {
    const { setDraft, setMenuOpen, textarea } = harness();

    renderHook(({ target }) => useEditDraft(target, setDraft, setMenuOpen, textarea), {
      initialProps: { target: message() },
    });

    expect(setDraft).toHaveBeenCalledWith('Hello');
    expect(setMenuOpen).toHaveBeenCalledWith(false);
  });

  it('moves focus and the caret to the end of the text', () => {
    const { setDraft, setMenuOpen, textarea } = harness();
    const setSelectionRange = vi.spyOn(textarea.current as HTMLTextAreaElement, 'setSelectionRange');
    renderHook(() => useEditDraft(message(), setDraft, setMenuOpen, textarea));

    expect(document.activeElement).toBe(textarea.current);
    // The draft is the caller's state; the caret is placed using the text the
    // composer is about to receive.
    expect(setSelectionRange).toHaveBeenCalledWith('Hello'.length, 'Hello'.length);
  });

  it('does nothing when the textarea has not mounted yet', () => {
    const { setDraft, setMenuOpen } = harness();
    expect(() => renderHook(() => useEditDraft(message(), setDraft, setMenuOpen, { current: null }))).not.toThrow();
    expect(setDraft).toHaveBeenCalledTimes(1);
  });

  it('does not re-seed on a live edit of the same message', () => {
    const { setDraft, setMenuOpen, textarea } = harness();
    const { rerender } = renderHook(({ target }) => useEditDraft(target, setDraft, setMenuOpen, textarea), {
      initialProps: { target: message() },
    });
    setDraft.mockClear();

    rerender({ target: message({ text: 'Hello (edited)' }) });

    expect(setDraft).not.toHaveBeenCalled();
  });

  it('seeds a different message', () => {
    const { setDraft, setMenuOpen, textarea } = harness();
    const { rerender } = renderHook(({ target }) => useEditDraft(target, setDraft, setMenuOpen, textarea), {
      initialProps: { target: message() },
    });
    setDraft.mockClear();

    rerender({ target: message({ id: 11, text: 'Other' }) });

    expect(setDraft).toHaveBeenCalledWith('Other');
  });

  it('clears the draft when the target closes, and only once', () => {
    const { setDraft, setMenuOpen, textarea } = harness();
    const { rerender } = renderHook(({ target }) => useEditDraft(target, setDraft, setMenuOpen, textarea), {
      initialProps: { target: message() as MessageDto | null },
    });
    setDraft.mockClear();

    rerender({ target: null });
    expect(setDraft).toHaveBeenCalledWith('');

    setDraft.mockClear();
    rerender({ target: null });
    expect(setDraft).not.toHaveBeenCalled();
  });

  it('does not clear the draft when it was never seeded', () => {
    const { setDraft, setMenuOpen, textarea } = harness();
    act(() => {
      renderHook(() => useEditDraft(null, setDraft, setMenuOpen, textarea));
    });

    expect(setDraft).not.toHaveBeenCalled();
  });
});
