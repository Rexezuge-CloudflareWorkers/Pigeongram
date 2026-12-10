import { describe, expect, it } from 'vitest';
import {
  EMPTY_TYPING,
  TYPING_VALID_MS,
  applyTyping,
  clearTyping,
  clearTypingForChat,
  nextTypingExpiry,
  pruneExpiredTyping,
  typingForChat,
  type TypingChange,
} from '../../apps/web/src/state/typing';

/**
The typing folds: a peer composing is held for Telegram's six-second validity
window and renewed by re-entry, a cancel or a sent message ends it at once,
and several members of one group compose independently — one's cancel never
ends another's entry.
*/

function change(overrides: Partial<TypingChange> = {}): TypingChange {
  return { chatId: -5, userId: 1, userTitle: 'Ada Lovelace', action: 'typing', ...overrides };
}

describe('applyTyping', () => {
  it('records an entry that expires one validity window after it arrived', () => {
    const map = applyTyping(EMPTY_TYPING, change(), 1000);

    expect(typingForChat(map, -5, 1000)).toEqual({ action: 'typing', userTitle: 'Ada Lovelace' });
    expect(nextTypingExpiry(map)).toBe(1000 + TYPING_VALID_MS);
  });

  it('renews the same peer instead of duplicating them', () => {
    const first = applyTyping(EMPTY_TYPING, change(), 0);
    const renewed = applyTyping(first, change(), 4000);

    expect(renewed).not.toBe(first);
    expect(typingForChat(renewed, -5, 4000)).toEqual({ action: 'typing', userTitle: 'Ada Lovelace' });
    expect(nextTypingExpiry(renewed)).toBe(4000 + TYPING_VALID_MS);
    // The identical fold at the same instant is a no-op map.
    expect(applyTyping(renewed, change(), 4000)).toBe(renewed);
  });

  it('ends an entry on cancel and records nothing for a stranger', () => {
    const map = applyTyping(EMPTY_TYPING, change(), 0);

    const cancelled = applyTyping(map, change({ action: 'cancel' }), 1000);
    expect(typingForChat(cancelled, -5, 1000)).toBeNull();
    expect(nextTypingExpiry(cancelled)).toBeNull();
    expect(applyTyping(cancelled, change({ action: 'cancel', userId: 99 }), 1000)).toBe(cancelled);
  });

  it('keeps group members composing independently', () => {
    let map = applyTyping(EMPTY_TYPING, change(), 0);
    map = applyTyping(map, change({ userId: 2, userTitle: 'Bob', action: 'recording' }), 100);
    map = applyTyping(map, change({ action: 'cancel' }), 200);

    // Ada cancelled; Bob's recording is the chat's live entry.
    expect(typingForChat(map, -5, 200)).toEqual({ action: 'recording', userTitle: 'Bob' });
  });

  it('switches a peer from typing to recording in place', () => {
    let map = applyTyping(EMPTY_TYPING, change(), 0);
    map = applyTyping(map, change({ action: 'recording' }), 100);

    expect(typingForChat(map, -5, 100)).toEqual({ action: 'recording', userTitle: 'Ada Lovelace' });
  });
});

describe('clearTyping', () => {
  it('clears one sender and leaves the rest of the chat composing', () => {
    let map = applyTyping(EMPTY_TYPING, change(), 0);
    map = applyTyping(map, change({ userId: 2, userTitle: 'Bob' }), 0);

    const cleared = clearTyping(map, '-5:0', 1);
    expect(typingForChat(cleared, -5, 0)).toEqual({ action: 'typing', userTitle: 'Bob' });
    expect(clearTyping(map, '-5:0', 99)).toBe(map);
  });

  it('clears a whole chat-and-topic and is a no-op for an unknown key', () => {
    const map = applyTyping(EMPTY_TYPING, change(), 0);

    expect(clearTyping(map, '-5:0').size).toBe(0);
    expect(clearTyping(map, '-99:0')).toBe(map);
    expect(clearTyping(map, '-99:0', 1)).toBe(map);
  });

  it('clears every topic of a chat at once', () => {
    let map = applyTyping(EMPTY_TYPING, change(), 0);
    map = applyTyping(map, change({ topicId: 9 }), 0);
    map = applyTyping(map, change({ topicId: 10, userId: 2, userTitle: 'Bob' }), 0);
    map = applyTyping(map, change({ chatId: -6 }), 0);

    const cleared = clearTypingForChat(map, -5);
    expect(typingForChat(cleared, -5, 0)).toBeNull();
    expect(typingForChat(cleared, -6, 0)).toEqual({ action: 'typing', userTitle: 'Ada Lovelace' });
    expect(clearTypingForChat(cleared, -5)).toBe(cleared);
  });
});

describe('pruneExpiredTyping', () => {
  it('drops only the entries the clock has passed', () => {
    let map = applyTyping(EMPTY_TYPING, change(), 0);
    map = applyTyping(map, change({ userId: 2, userTitle: 'Bob' }), 5000);

    const pruned = pruneExpiredTyping(map, TYPING_VALID_MS);
    expect(typingForChat(pruned, -5, TYPING_VALID_MS)).toEqual({ action: 'typing', userTitle: 'Bob' });
    // And one more window later the survivor lapses too.
    expect(typingForChat(pruneExpiredTyping(pruned, 5000 + TYPING_VALID_MS), -5, 5000 + TYPING_VALID_MS)).toBeNull();
  });

  it('returns the map itself when nothing has expired', () => {
    const map = applyTyping(EMPTY_TYPING, change(), 0);
    expect(pruneExpiredTyping(map, 1000)).toBe(map);
    expect(pruneExpiredTyping(EMPTY_TYPING, 1000)).toBe(EMPTY_TYPING);
  });
});

describe('typingForChat', () => {
  it('does not show an entry past its expiry even before the prune runs', () => {
    const map = applyTyping(EMPTY_TYPING, change(), 0);
    expect(typingForChat(map, -5, TYPING_VALID_MS - 1)).not.toBeNull();
    expect(typingForChat(map, -5, TYPING_VALID_MS)).toBeNull();
    expect(typingForChat(map, -99, 0)).toBeNull();
  });

  it('keeps topics apart: the header reads its own topic, the list any topic', () => {
    let map = applyTyping(EMPTY_TYPING, change({ topicId: 9 }), 0);
    map = applyTyping(map, change({ topicId: 10, userId: 2, userTitle: 'Bob' }), 100);

    // The open topic's header matches only its own entries.
    expect(typingForChat(map, -5, 200, 9)).toEqual({ action: 'typing', userTitle: 'Ada Lovelace' });
    expect(typingForChat(map, -5, 200, 10)).toEqual({ action: 'typing', userTitle: 'Bob' });
    expect(typingForChat(map, -5, 200, null)).toBeNull();
    expect(typingForChat(map, -5, 200, 1)).toBeNull();
    // The chat-list read (no topic given) sees composing anywhere in the chat.
    expect(typingForChat(map, -5, 200)).toEqual({ action: 'typing', userTitle: 'Ada Lovelace' });
  });

  it('cancels only within the named topic', () => {
    let map = applyTyping(EMPTY_TYPING, change({ topicId: 9 }), 0);
    map = applyTyping(map, change({ userId: 2, userTitle: 'Bob' }), 0);

    const cancelled = applyTyping(map, change({ topicId: 9, action: 'cancel' }), 100);
    expect(typingForChat(cancelled, -5, 100, 9)).toBeNull();
    expect(typingForChat(cancelled, -5, 100, null)).toEqual({ action: 'typing', userTitle: 'Bob' });
  });

  it('treats a topic-less event as the plain chat, not General', () => {
    const map = applyTyping(EMPTY_TYPING, change(), 0);
    expect(typingForChat(map, -5, 0, null)).not.toBeNull();
    expect(typingForChat(map, -5, 0, 1)).toBeNull();
  });
});
