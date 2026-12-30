import type { Dispatch, SetStateAction } from 'react';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { editMessage } from './api';
import { hasEditableCaption } from './message-editable';
import { applyThreadEdit } from './thread-state';
import type { ChatThread } from './thread-state';
import type { MessageDto, PeerId } from './types';

/**
The thread's edit controller: which message the composer is editing and the
call that replaces its text.

Split from `useThread.ts` so the hook stays under the god-file cap, the same
shape as `useMessageDelete`. The controller owns no window of its own: the
answer is folded through the thread's `setThread`, and the chat list is handed
the same server copy the fold used.
*/
interface MessageEditController {
  /**
  The message the composer is editing, or null while it is composing a new
  message. Telegram edits one message at a time, so the target is a single
  DTO rather than a list.
  */
  editing: MessageDto | null;
  /**
  Starts editing a message's text. The reply target is the view's, so the view
  clears it before calling this.
  */
  startEdit: (message: MessageDto) => void;
  /**
  Edits a queued message: the same composer, but Save carries the message's
  future send time back to the scheduled queue instead of the thread.
  */
  startScheduledEdit: (message: MessageDto) => void;
  cancelEdit: () => void;
  /**
  Replaces the edited message's text. The composer keeps its draft until this
  answers, so a refusal costs nothing.
  */
  saveEdit: (text: string) => Promise<void>;
  /**
  Forgets the target when the thread it belonged to closes.
  */
  reset: () => void;
  /**
  Refreshes an open editor from a live edit of the same message: its Save must
  not overwrite what the reader never saw.
  */
  refresh: (message: MessageDto) => void;
  /**
  Closes the editor when the message it edits is deleted, on any device.
  */
  forget: (chatId: PeerId | null, messageIds: readonly number[]) => void;
}

interface UseMessageEditOptions {
  setThread: Dispatch<SetStateAction<ChatThread | null>>;
  /**
  The edit was accepted: the chat list's preview is repaired from the server's
  copy, exactly as a live edit from another device would repair it.
  */
  onEdited: (message: MessageDto) => void;
  /**
  An accepted edit of a queued message, folded into the scheduled queue.
  */
  onScheduledEdited: (message: MessageDto) => void;
  onError: (error: unknown) => void;
}

export function useMessageEdit({ setThread, onEdited, onScheduledEdited, onError }: UseMessageEditOptions): MessageEditController {
  const [editing, setEditing] = useState<MessageDto | null>(null);
  const scheduledRef = useRef(false);

  // The socket handler is created once, so the edit target is read through a
  // ref: a live edit refreshes the open editor, and a delete closes it.
  const editingRef = useRef<MessageDto | null>(null);
  useLayoutEffect(() => {
    editingRef.current = editing;
  }, [editing]);

  const startEdit = useCallback((message: MessageDto): void => {
    scheduledRef.current = false;
    setEditing(message);
  }, []);

  const startScheduledEdit = useCallback((message: MessageDto): void => {
    scheduledRef.current = true;
    setEditing(message);
  }, []);

  const cancelEdit = useCallback((): void => {
    scheduledRef.current = false;
    setEditing(null);
  }, []);

  const reset = useCallback((): void => {
    scheduledRef.current = false;
    setEditing(null);
  }, []);

  const refresh = useCallback((message: MessageDto): void => {
    setEditing((current) => (current !== null && current.id === message.id ? message : current));
  }, []);

  const forget = useCallback((chatId: PeerId | null, messageIds: readonly number[]): void => {
    const target = editingRef.current;
    if (target === null || !messageIds.includes(target.id)) return;
    if (chatId !== null && chatId !== target.chatId) return;
    scheduledRef.current = false;
    setEditing(null);
  }, []);

  const saveEdit = useCallback(
    (text: string): Promise<void> => {
      const target = editingRef.current;
      if (target === null) return Promise.resolve();
      const next = text.trim();
      // Telegram refuses an edit that changes nothing (`MESSAGE_NOT_MODIFIED`),
      // and a blank text is no message at all: both close the editor as if the
      // reader had cancelled, without spending a round trip. Clearing a
      // media caption is a real edit, so a blank draft still saves there.
      if (next === target.text.trim() || (next.length === 0 && !hasEditableCaption(target))) {
        setEditing(null);
        return Promise.resolve();
      }
      const scheduled = scheduledRef.current;
      const saving = scheduled ? editMessage(target.chatId, target.id, next, target.date) : editMessage(target.chatId, target.id, next);
      return saving
        .then((result) => {
          if (scheduled) onScheduledEdited(result.message);
          else {
            setThread((current) => applyThreadEdit(current, result.message));
            onEdited(result.message);
          }
          scheduledRef.current = false;
          setEditing(null);
        })
        .catch((failure: unknown) => {
          onError(failure);
        });
    },
    [setThread, onEdited, onScheduledEdited, onError],
  );

  return { editing, startEdit, startScheduledEdit, cancelEdit, saveEdit, reset, refresh, forget };
}
