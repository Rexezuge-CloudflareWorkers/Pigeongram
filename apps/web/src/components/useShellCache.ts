import { useCallback } from 'react';
import { dropDeletedMessages, isCacheAvailable, purgeAll } from '../cache';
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
  The local projections are account data too. Sign-out drops them; the
  engine's push subscription is deliberately not part of this cache.
  */
  const purge = useCallback((): void => {
    void purgeAll();
    setCacheOwner(null);
  }, []);

  return { pruneDeleted, purge };
}
