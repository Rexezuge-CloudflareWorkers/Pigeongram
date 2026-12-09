import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { blockUser as blockUserRpc, deleteChat as deleteChatRpc } from './api';
import type { Route } from './routes';
import type { ChatKind, PeerId } from './types';

/**
The delete-chat flow: one confirm dialog shared by the thread header's
menu and the chat-list row's menu, the bridge calls, and the local fold.

`deleteChat` is the only destructive step: the row goes after Telegram
answers, because a refusal cannot be rolled back the way an archive move
can. The bot's block is a second RPC with its own outcome — when it fails,
the delete stands and the reader gets a toast saying so. The engine echoes
the deletion for every tab; the shell folds that echo without a toast, and
the same echo is what prunes the browser cache.
*/
export interface DeleteChatOptions {
  /**
  The open chat, so a delete can tell whether it just closed its own thread.
  */
  selectedId: PeerId | null;
  drop: (chatId: PeerId) => void;
  closeThread: () => void;
  replaceTo: (route: Route) => void;
  notify: (text: string) => void;
  onError: (failure: unknown) => void;
}

export interface DeleteChatTarget {
  chatId: PeerId;
  kind: ChatKind;
  title: string;
}

export interface DeleteChatController {
  /**
  The chat awaiting confirmation, or null while the dialog is closed.
  */
  target: DeleteChatTarget | null;
  revoke: boolean;
  block: boolean;
  busy: boolean;
  request: (chatId: PeerId, kind: ChatKind, title: string) => void;
  setRevoke: (revoke: boolean) => void;
  setBlock: (block: boolean) => void;
  cancel: () => void;
  confirm: () => Promise<void>;
  /**
  Folds another tab's echo: the same local drop, without a toast.
  */
  applyDeletedChat: (chatId: PeerId) => void;
}

export function useDeleteChat({ selectedId, drop, closeThread, replaceTo, notify, onError }: DeleteChatOptions): DeleteChatController {
  const { t } = useTranslation();
  const [target, setTarget] = useState<DeleteChatTarget | null>(null);
  const [revoke, setRevoke] = useState(false);
  const [block, setBlock] = useState(false);
  const [busy, setBusy] = useState(false);
  // The click handler must not depend on a render having committed `request`.
  const pending = useRef<DeleteChatTarget | null>(null);

  const retreat = useCallback(
    (chatId: PeerId): void => {
      drop(chatId);
      if (selectedId !== chatId) return;
      closeThread();
      replaceTo({ view: 'list' });
    },
    [closeThread, drop, replaceTo, selectedId],
  );

  const request = useCallback((chatId: PeerId, kind: ChatKind, title: string): void => {
    const next = { chatId, kind, title };
    pending.current = next;
    setTarget(next);
    setRevoke(false);
    setBlock(false);
  }, []);

  const cancel = useCallback((): void => {
    if (busy) return;
    pending.current = null;
    setTarget(null);
  }, [busy]);

  const confirm = useCallback(async (): Promise<void> => {
    const chat = pending.current;
    if (chat === null || busy) return;
    pending.current = null;
    setTarget(null);
    setBusy(true);
    try {
      await deleteChatRpc({ chatId: chat.chatId, revoke });
      retreat(chat.chatId);
      notify(
        chat.kind === 'channel'
          ? t('dialogs.channelDeleted', 'Channel Deleted')
          : chat.kind === 'group' || chat.kind === 'supergroup'
            ? t('dialogs.groupDeleted', 'Group Deleted')
            : t('dialogs.chatDeleted', 'Chat Deleted'),
      );
      if (chat.kind === 'bot' && block) {
        try {
          await blockUserRpc({ chatId: chat.chatId });
        } catch {
          // The history is already gone. A blocked bot is a nice-to-have, so
          // report that half separately instead of restoring the chat.
          notify(t('dialogs.chatDeletedBlockFailed', 'Chat Deleted, But The Bot Could Not Be Blocked.'));
        }
      }
    } catch (failure) {
      onError(failure);
    } finally {
      setBusy(false);
    }
  }, [block, busy, notify, onError, retreat, revoke, t]);

  return { target, revoke, block, busy, request, setRevoke, setBlock, cancel, confirm, applyDeletedChat: retreat };
}
