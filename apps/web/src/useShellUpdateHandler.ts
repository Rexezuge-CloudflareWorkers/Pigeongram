import { useCallback } from 'react';
import type { RefObject } from 'react';
import type { PeerId, UpdateEvent } from './types';

/**
The shell's one socket fold, kept out of the shell itself so the account
plane stays under the file cap.

A chat removal owns its event: there is no thread or preview left to fold
into, so the row goes, an open thread retreats and the cached paints are
dropped before any other listener sees it. Everything else passes through
the comments, thread and dialog folds in turn.
*/
export interface ShellUpdateHandlerOptions {
  applyCommentUpdate: (update: UpdateEvent) => void;
  applyThreadUpdate: (update: UpdateEvent) => void;
  applyUpdate: (update: UpdateEvent, selectedId: PeerId | null) => void;
  pruneDeleted: (update: UpdateEvent) => void;
  pruneChatDeleted: (update: UpdateEvent) => void;
  applyLeft: (chatId: PeerId) => void;
  applyDeletedChat: (chatId: PeerId) => void;
  selectedRef: RefObject<PeerId | null>;
}

export function useShellUpdateHandler({
  applyCommentUpdate,
  applyThreadUpdate,
  applyUpdate,
  pruneDeleted,
  pruneChatDeleted,
  applyLeft,
  applyDeletedChat,
  selectedRef,
}: ShellUpdateHandlerOptions): (update: UpdateEvent) => void {
  return useCallback(
    (update: UpdateEvent): void => {
      if (update.type === 'left') {
        applyLeft(update.chatId);
        return;
      }
      if (update.type === 'chat_deleted') {
        applyDeletedChat(update.chatId);
        pruneChatDeleted(update);
        return;
      }
      applyCommentUpdate(update);
      applyThreadUpdate(update);
      applyUpdate(update, selectedRef.current);
      pruneDeleted(update);
    },
    [applyCommentUpdate, applyThreadUpdate, applyUpdate, pruneDeleted, pruneChatDeleted, applyLeft, applyDeletedChat, selectedRef],
  );
}
