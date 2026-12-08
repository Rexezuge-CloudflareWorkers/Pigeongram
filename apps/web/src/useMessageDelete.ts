import { useCallback, useEffect, useRef, useState } from 'react';
import { deleteMessages } from './api';
import type { MessageDto, PeerId } from './types';

/**
The confirm-then-delete flow, shared by the thread and the comments screen.

The dialog's open state lives here rather than in either view: both screens
offer the same action on the same kind of display group (a message, or an album
and its members), and the shell renders the one dialog from whichever
controller is on screen.

A delete is optimistic — the rows go before Telegram answers, as they do in the
official clients — and a refused one puts them back. Nothing else folds the
removal: the engine echoes the accepted ids as a `deleted` update, so the chat
list's preview and badge are repaired by the same path that carries a deletion
made from another device.

The removal waits one short exit beat (`exitingIds` marks the rows, which fade
in place) so the rows leave as an answer to the tap instead of a jump. A
refusal inside the beat simply cancels it — the rows never left, so there is
nothing to restore — while a refusal after it restores as before.
*/

export interface MessageDeletion {
  /**
  The display group awaiting confirmation, oldest first, or null while the
  dialog is closed.
  */
  messages: readonly MessageDto[] | null;
  /**
  Ids of the group whose rows are playing their exit beat; the view renders
  them faded until the fold removes them.
  */
  exitingIds: ReadonlySet<number>;
  /**
  Asks for a display group to be deleted: this is the menu's action, and it
  only opens the confirmation.
  */
  request: (messages: readonly MessageDto[]) => void;
  /**
  Closes the confirmation without touching anything.
  */
  cancel: () => void;
  /**
  Deletes the confirmed group for everyone.
  */
  confirm: () => void;
}

interface UseMessageDeleteOptions {
  /**
  Removes the messages from the open window, before Telegram answers.
  */
  remove: (chatId: PeerId, messageIds: readonly number[]) => void;
  /**
  Puts the messages a failed delete took out back where they were.
  */
  restore: (messages: readonly MessageDto[]) => void;
  /**
  Reports a refused delete to the global toast.
  */
  onError: (error: unknown) => void;
}

/**
How long the exit beat runs; matches the `.message.is-exiting` keyframe.
*/
const DELETE_EXIT_MS = 180;

interface PendingRemoval {
  group: readonly MessageDto[];
  chatId: PeerId;
  ids: readonly number[];
  removed: boolean;
  timer: ReturnType<typeof setTimeout> | null;
}

function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function useMessageDelete({ remove, restore, onError }: UseMessageDeleteOptions): MessageDeletion {
  const [messages, setMessages] = useState<readonly MessageDto[] | null>(null);
  const [exitingIds, setExitingIds] = useState<ReadonlySet<number>>(new Set());
  // The target is also kept outside state: `confirm` runs from a click handler
  // that must not depend on a render having committed the `request` before it.
  const target = useRef<readonly MessageDto[] | null>(null);
  const pendingRemoval = useRef<PendingRemoval | null>(null);

  // The exit timer must not outlive the hook: a cleared timer simply never
  // removes, and the rows are gone with the screen anyway.
  useEffect(
    () => () => {
      const pending = pendingRemoval.current;
      if (pending?.timer !== null && pending?.timer !== undefined) clearTimeout(pending.timer);
      pendingRemoval.current = null;
    },
    [],
  );

  const flushRemoval = useCallback((): void => {
    const pending = pendingRemoval.current;
    if (pending === null) return;
    pendingRemoval.current = null;
    if (pending.timer !== null) clearTimeout(pending.timer);
    if (!pending.removed) {
      pending.removed = true;
      remove(pending.chatId, pending.ids);
    }
    setExitingIds(new Set());
  }, [remove]);

  const request = useCallback((group: readonly MessageDto[]): void => {
    if (group.length === 0) return;
    target.current = group;
    setMessages(group);
  }, []);

  const cancel = useCallback((): void => {
    target.current = null;
    setMessages(null);
  }, []);

  const confirm = useCallback((): void => {
    const group = target.current;
    if (group === null) return;
    target.current = null;
    setMessages(null);
    // A second delete confirmed inside the first one's exit beat removes the
    // first group at once rather than queueing two timers.
    flushRemoval();
    const chatId = group[0].chatId;
    const ids = group.map((message) => message.id);
    const pending: PendingRemoval = { group, chatId, ids, removed: false, timer: null };
    pendingRemoval.current = pending;
    if (prefersReducedMotion()) {
      pending.removed = true;
      pendingRemoval.current = null;
      remove(chatId, ids);
    } else {
      setExitingIds(new Set(ids));
      pending.timer = setTimeout(() => {
        if (pendingRemoval.current !== pending) return;
        pendingRemoval.current = null;
        pending.removed = true;
        remove(chatId, ids);
        setExitingIds(new Set());
      }, DELETE_EXIT_MS);
    }
    void deleteMessages(chatId, ids).catch((failure: unknown) => {
      if (pending.removed) {
        restore(group);
      } else {
        // Refused inside the exit beat: the rows never left, so cancelling
        // the beat is the whole rollback.
        if (pending.timer !== null) clearTimeout(pending.timer);
        if (pendingRemoval.current === pending) pendingRemoval.current = null;
        setExitingIds(new Set());
      }
      onError(failure);
    });
  }, [flushRemoval, remove, restore, onError]);

  return { messages, exitingIds, request, cancel, confirm };
}
