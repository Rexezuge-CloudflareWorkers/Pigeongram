import { afterEach, describe, expect, it, vi } from 'vitest';
import { MutedChats } from '../../packages/backend-services/src/session/muted-chats';

/**
The push notifier's memory of muted chats. A timed mute lapses on its own
clock — Telegram sends no update when it passes — so the memory has to read
the time itself: still muted one second before the expiry, unmuted at it.
*/

afterEach(() => {
  vi.useRealTimers();
});

describe('MutedChats', () => {
  it('reads a live timed mute as muted and an expired one as unmuted', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_700_000_000_000);
    const chats = new MutedChats();
    chats.seed('getDialogs', {
      dialogs: [
        { chat: { id: 20 }, muted: true, muteUntil: 1_700_003_600 },
        { chat: { id: 21 }, muted: true, muteUntil: null },
        { chat: { id: 22 }, muted: true },
        { chat: { id: 23 }, muted: false },
      ],
    });

    expect(chats.isMuted(20)).toBe(true);
    expect(chats.isMuted(21)).toBe(true);
    // A dialog read from before timed mutes carries no expiry: permanent.
    expect(chats.isMuted(22)).toBe(true);
    expect(chats.isMuted(23)).toBe(false);
    expect(chats.isMuted(99)).toBe(false);

    vi.setSystemTime(1_700_003_599_000);
    expect(chats.isMuted(20)).toBe(true);

    vi.setSystemTime(1_700_003_600_000);
    expect(chats.isMuted(20)).toBe(false);
    // The permanent mutes are untouched by the clock.
    expect(chats.isMuted(21)).toBe(true);
  });

  it('folds a timed mute event with its expiry, and an unmute without one', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_700_000_000_000);
    const chats = new MutedChats();

    chats.fold({ type: 'muted', chatId: 20, muted: true, muteUntil: 1_700_000_600 });
    expect(chats.isMuted(20)).toBe(true);

    vi.setSystemTime(1_700_000_601_000);
    expect(chats.isMuted(20)).toBe(false);

    chats.fold({ type: 'muted', chatId: 20, muted: true, muteUntil: null });
    expect(chats.isMuted(20)).toBe(true);
    chats.fold({ type: 'muted', chatId: 20, muted: false, muteUntil: null });
    expect(chats.isMuted(20)).toBe(false);
  });
});
