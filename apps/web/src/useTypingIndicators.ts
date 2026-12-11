import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  EMPTY_TYPING,
  applyTyping,
  clearTyping,
  clearTypingForChat,
  nextTypingExpiry,
  pruneExpiredTyping,
  typingForChat,
  type TypingIndicator,
  type TypingMap,
} from './state/typing';
import { chatThreadKey } from './thread-state';
import type { PeerId, UpdateEvent } from './types';

/**
Who is composing, as the shell holds it.

Telegram's typing updates are valid for six seconds and the peer's client
renews them while it lasts, so the map is a cache with a clock, not a state
machine: one timer armed at the nearest expiry prunes what nobody renewed,
and a renewal simply re-enters through the same fold. A peer's own new
message clears their entry at once — they stopped composing by composing.

The map is memory-only by design. Typing arrives only as a live update (never
in a difference replay, never on a read), so there is nothing to seed at boot
and nothing to persist into the cached dialogs beside it: the header and the
chat-list row render it as an overlay, and expiry hands both surfaces back to
the presence and preview that were there underneath. A chat that was left or
deleted prunes its entries with its row, like the drafts beside it.
*/
export interface TypingController {
  /**
  Folds one live update: a `typing` event sets or clears an entry, a
  `new_message` clears its sender's. Everything else is not this map's
  business.
  */
  applyEvent: (update: UpdateEvent) => void;
  /**
  What a chat currently shows: the longest-composing live peer, or null.
  With a topic (including null) only that topic's typing counts — the
  thread header; without one, any topic's — the chat-list row.
  */
  forChat: (chatId: PeerId, topicId?: number | null) => TypingIndicator | null;
  /**
  Drops a chat's entries without an update — the chat was left or deleted.
  */
  prune: (chatId: PeerId) => void;
  /**
  Drops every entry: the sign-out.
  */
  clear: () => void;
}

export function useTypingIndicators(): TypingController {
  const [map, setMap] = useState<TypingMap>(EMPTY_TYPING);

  // One timer, armed at the nearest expiry: when it fires, everything that
  // lapsed goes in one pass, and the effect re-arms for whatever is left.
  useEffect(() => {
    const expiry = nextTypingExpiry(map);
    if (expiry === null) return;
    const timer = setTimeout(() => setMap((current) => pruneExpiredTyping(current, Date.now())), Math.max(0, expiry - Date.now()));
    return () => clearTimeout(timer);
  }, [map]);

  const applyEvent = useCallback((update: UpdateEvent): void => {
    if (update.type === 'typing') {
      const now = Date.now();
      setMap((current) => applyTyping(current, update, now));
      return;
    }
    if (update.type !== 'new_message') return;
    const { senderId } = update.message;
    if (senderId === null || update.message.outgoing) return;
    const { chatId } = update.message;
    const key = chatThreadKey(chatId, update.message.topicId ?? null);
    setMap((current) => clearTyping(current, key, senderId));
  }, []);

  const prune = useCallback((chatId: PeerId): void => {
    setMap((current) => clearTypingForChat(current, chatId));
  }, []);

  const clear = useCallback((): void => {
    setMap(EMPTY_TYPING);
  }, []);

  return useMemo<TypingController>(
    () => ({
      applyEvent,
      // Reading the clock here keeps an entry that lapsed between the timer
      // firing and this render from being shown; the timer is what makes the
      // fallback render happen at all.
      forChat: (chatId, topicId) => typingForChat(map, chatId, Date.now(), topicId),
      prune,
      clear,
    }),
    [applyEvent, prune, clear, map],
  );
}
