import { useCallback } from 'react';
import type { DialogDto, MessageDto, PeerId } from './types';

/**
The shell's sent-message folds that must exist before the thread controller
does: a sent message folds into the dialogs (paying for a list read only
when it created a chat the list does not carry yet), and a chat Telegram no
longer offers drops its row locally. Split out of `SignedInShell` to keep
that module under the god-file cap.
*/
export function useShellSentHandlers({
  onSentFold,
  findDialog,
  loadDialogs,
  dropDialog,
}: {
  onSentFold: (message: MessageDto) => void;
  findDialog: (chatId: PeerId) => DialogDto | undefined;
  loadDialogs: () => Promise<void>;
  dropDialog: (chatId: PeerId) => void;
}): { handleSent: (message: MessageDto) => void; handleUnavailable: (chatId: PeerId) => void } {
  // A first message can create a chat the list does not carry yet; the list
  // stays the truth, so only that case pays for a read.
  const handleSent = useCallback(
    (message: MessageDto): void => {
      onSentFold(message);
      if (findDialog(message.chatId) === undefined) void loadDialogs();
    },
    [onSentFold, findDialog, loadDialogs],
  );

  // A 404 thread read drops the row locally; the next list read is the truth.
  const handleUnavailable = useCallback(
    (chatId: PeerId): void => {
      dropDialog(chatId);
    },
    [dropDialog],
  );

  return { handleSent, handleUnavailable };
}

/**
A comment sent into a discussion group folds into the dialogs too; the
channel is the right target only for the first comment. Needs the thread
controller's count fold, so it is its own hook after `useThread`.
*/
export function useShellCommentSent({
  applyUpdate,
  bumpCommentCount,
}: {
  applyUpdate: (update: { type: 'new_message'; message: MessageDto }, activeChatId: PeerId | null) => void;
  bumpCommentCount: (chatId: PeerId, postId: number) => void;
}): (chatId: PeerId, postId: number, comment: MessageDto) => void {
  return useCallback(
    (chatId: PeerId, postId: number, comment: MessageDto): void => {
      bumpCommentCount(chatId, postId);
      if (comment.chatId !== chatId) {
        applyUpdate({ type: 'new_message', message: comment }, null);
      }
    },
    [applyUpdate, bumpCommentCount],
  );
}
