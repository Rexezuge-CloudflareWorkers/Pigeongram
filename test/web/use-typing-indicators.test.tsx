import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useTypingIndicators } from '../../apps/web/src/useTypingIndicators';
import type { MessageDto, UpdateEvent } from '../../apps/web/src/types';

/**
The shell's typing map: live folds, the six-second expiry on its one timer,
a sent message clearing its sender, and the prune a removed chat takes.
 */

function typingEvent(overrides: Partial<Extract<UpdateEvent, { type: 'typing' }>> = {}): UpdateEvent {
  return { type: 'typing', chatId: -5, userId: 1, userTitle: 'Ada Lovelace', action: 'typing', ...overrides };
}

function messageFrom(senderId: number | null, chatId = -5): MessageDto {
  return {
    id: 9,
    chatId,
    groupedId: null,
    senderId,
    senderName: null,
    senderPhoto: null,
    outgoing: false,
    date: 1_700_000_000_000,
    pinned: false,
    editDate: null,
    text: 'sent instead',
  } as unknown as MessageDto;
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('useTypingIndicators', () => {
  it('shows a composing peer and lets an unrenewed entry lapse', () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const { result } = renderHook(() => useTypingIndicators());

    act(() => result.current.applyEvent(typingEvent()));
    expect(result.current.forChat(-5)).toEqual({ action: 'typing', userTitle: 'Ada Lovelace' });

    act(() => {
      vi.advanceTimersByTime(6_000);
    });
    expect(result.current.forChat(-5)).toBeNull();
  });

  it('renews an entry through the timer rather than stacking timers', () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const { result } = renderHook(() => useTypingIndicators());

    act(() => result.current.applyEvent(typingEvent()));
    act(() => {
      vi.advanceTimersByTime(4_000);
    });
    act(() => result.current.applyEvent(typingEvent()));
    act(() => {
      vi.advanceTimersByTime(4_000);
    });
    // Six seconds from the first sighting would have lapsed; the renewal at
    // four seconds carries it past eight.
    expect(result.current.forChat(-5)).not.toBeNull();

    act(() => {
      vi.advanceTimersByTime(2_001);
    });
    expect(result.current.forChat(-5)).toBeNull();
  });

  it('ends an entry on its cancel and on the peer sending', () => {
    const { result } = renderHook(() => useTypingIndicators());

    act(() => result.current.applyEvent(typingEvent()));
    act(() => result.current.applyEvent({ type: 'new_message', message: messageFrom(1) }));
    expect(result.current.forChat(-5)).toBeNull();

    act(() => result.current.applyEvent(typingEvent()));
    act(() => result.current.applyEvent({ type: 'new_message', message: messageFrom(99) }));
    // Someone else's message does not end Ada's composing.
    expect(result.current.forChat(-5)).not.toBeNull();
    act(() => result.current.applyEvent(typingEvent({ action: 'cancel' })));
    expect(result.current.forChat(-5)).toBeNull();
  });

  it('ignores an outgoing message and unrelated updates', () => {
    const { result } = renderHook(() => useTypingIndicators());

    act(() => result.current.applyEvent(typingEvent()));
    act(() => result.current.applyEvent({ type: 'new_message', message: { ...messageFrom(1), outgoing: true } }));
    expect(result.current.forChat(-5)).not.toBeNull();
    act(() => result.current.applyEvent({ type: 'user_status', userId: 1, presence: null }));
    expect(result.current.forChat(-5)).not.toBeNull();
  });

  it('prunes a removed chat and clears everything on demand', () => {
    const { result } = renderHook(() => useTypingIndicators());

    act(() => result.current.applyEvent(typingEvent()));
    act(() => result.current.applyEvent(typingEvent({ chatId: 2, userId: 2 })));
    act(() => result.current.prune(-5));
    expect(result.current.forChat(-5)).toBeNull();
    expect(result.current.forChat(2)).not.toBeNull();

    act(() => result.current.clear());
    expect(result.current.forChat(2)).toBeNull();
  });
});
