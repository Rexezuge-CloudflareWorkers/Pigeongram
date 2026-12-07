import { useCallback } from 'react';
import { dropChat, dropDeletedMessages, isCacheAvailable, purgeAll } from '../cache';
import { setCacheOwner } from '../cache/settings';
import type { UpdateEvent } from '../types';

/**
The shell's share of the browser cache: the stream invalidates a painted
window when a message leaves it, and sign-out drops every projection. The
bridge stays the truth, so both writes are best-effort and never hold the UI.
*/

export function useShellCache() {
  /**
  A deleted id must not outlive the update in a painted window. An
  account-level delete names no peer, so only a named chat can be pruned;
  the next open's bridge read settles the rest.
  */
  const pruneDeleted = useCallback((update: UpdateEvent): void => {
    if (update.type === 'deleted' && update.chatId !== null && isCacheAvailable()) {
      void dropDeletedMessages(update.chatId, update.messageIds).catch(() => {});
    }
  }, []);

  /**
  A deleted chat must not outlive its echo in any paint: the thread window,
  its older pages, comments, pins, profile and the sidebar snapshot are all
  dropped, best effort. Media bytes are keyed by file, not by chat.
  */
  const pruneChatDeleted = useCallback((update: UpdateEvent): void => {
    if (update.type === 'chat_deleted' && isCacheAvailable()) {
      void dropChat(update.chatId).catch(() => {});
    }
  }, []);

  /**
  The local projections are account data too. Sign-out drops them; the
  engine's push subscription is deliberately not part of this cache.
  */
  const purge = useCallback((): void => {
    void purgeAll();
    setCacheOwner(null);
  }, []);

  return { pruneDeleted, pruneChatDeleted, purge };
}
