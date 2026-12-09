import { useEffect, useRef } from 'react';
import { useLatest } from './useLatest';

/**
How long typing rests before the draft is saved to Telegram. Short enough
that a chat switch feels saved, long enough that a sentence is one bridge
call and not one per keystroke.
*/
const SYNC_DEBOUNCE_MS = 800;

interface DraftSyncOptions {
  /**
  Whether the box is composing a new message. While an edit owns the box the
  draft is untouched: the edit's own lifecycle clears the text, and that
  clear must not delete the server draft the reader had before editing.
  */
  enabled: boolean;
  text: string;
  replyToId: number | undefined;
  /**
  The text the composer was seeded with — already on the server, so the
  first effect must not save it straight back.
  */
  initialText: string;
  onSync: (text: string, replyToId?: number) => void;
}

function keyOf(text: string, replyToId: number | undefined): string {
  return `${replyToId ?? ''}:${text}`;
}

/**
Keeps Telegram's copy of the draft in step with the composer's box.

Typing debounces into one save; unmounting (a chat switch remounts the
composer per chat) flushes whatever still owes. Clearing the box saves the
empty text, which is the deletion. The callback is read through a ref, so
a parent re-rendering with a fresh closure never resets the debounce.
*/
export function useDraftSync({ enabled, text, replyToId, initialText, onSync }: DraftSyncOptions): void {
  const lastSynced = useRef(keyOf(initialText, undefined));
  const latest = useLatest({ enabled, text, replyToId, onSync });
  const wasEnabled = useRef(enabled);

  // Re-enabling (an edit that ended) re-baselines without saving: whatever
  // the box holds then is the edit lifecycle's doing, not new typing, and
  // the server draft from before the edit still stands.
  useEffect(() => {
    if (enabled && !wasEnabled.current) {
      lastSynced.current = keyOf(text, replyToId);
    }
    wasEnabled.current = enabled;
  }, [enabled, text, replyToId]);

  useEffect(() => {
    if (!enabled) return;
    const key = keyOf(text, replyToId);
    if (key === lastSynced.current) return;
    const timer = setTimeout(() => {
      lastSynced.current = key;
      latest.current.onSync(text, replyToId);
    }, SYNC_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [enabled, text, replyToId]);

  // The flush on the way out: a chat switch remounts the composer, and the
  // debounce must not outlive it.
  useEffect(
    () => () => {
      const current = latest.current;
      if (!current.enabled) return;
      if (keyOf(current.text, current.replyToId) !== lastSynced.current) {
        current.onSync(current.text, current.replyToId);
      }
    },
    [],
  );
}
