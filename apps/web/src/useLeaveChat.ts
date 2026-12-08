import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { leaveChat as leaveChatRpc } from './api';
import type { Route } from './routes';
import type { ChatKind, PeerId } from './types';

/**
Leaving a chat: one confirmation behind both ways of asking — the thread
header's menu and the chat-list row's menu — the bridge call, the local
fold, and the route away from a chat the account no longer has.

Kept out of `useDialogs` because that hook is already at the god-file cap.
The row goes only after the bridge answers — unlike an archive move, a leave
cannot be rolled back if Telegram refuses — and the outcome is announced by
the shell's notice slot. A second tab folds the engine's `left` echo through
{@link LeaveChatController.applyLeft}, which is the same local fold with the
route half intact.
*/
export interface LeaveChatOptions {
  /**
  The open chat, so a leave can tell whether it just closed its own thread.
  */
  selectedId: PeerId | null;
  drop: (chatId: PeerId) => void;
  closeThread: () => void;
  replaceTo: (route: Route) => void;
  notify: (text: string) => void;
  onError: (failure: unknown) => void;
}

export interface LeaveChatTarget {
  chatId: PeerId;
  kind: ChatKind;
  title: string;
}

export interface LeaveChatController {
  /**
  The chat awaiting confirmation, or null while the dialog is closed.
  */
  target: LeaveChatTarget | null;
  busy: boolean;
  request: (chatId: PeerId, kind: ChatKind, title: string) => void;
  cancel: () => void;
  confirm: () => Promise<void>;
  /**
  Folds another tab's echo: the same local drop, without a toast.
  */
  applyLeft: (chatId: PeerId) => void;
}

export function useLeaveChat({ selectedId, drop, closeThread, replaceTo, notify, onError }: LeaveChatOptions): LeaveChatController {
  const { t } = useTranslation();
  const [target, setTarget] = useState<LeaveChatTarget | null>(null);
  const [busy, setBusy] = useState(false);
  // The click handler must not depend on a render having committed `request`.
  const pending = useRef<LeaveChatTarget | null>(null);

  const retreat = useCallback(
    (chatId: PeerId): void => {
      drop(chatId);
      if (selectedId !== chatId) {
        return;
      }

      closeThread();
      replaceTo({ view: 'list' });
    },
    [closeThread, drop, replaceTo, selectedId],
  );

  const request = useCallback((chatId: PeerId, kind: ChatKind, title: string): void => {
    const next = { chatId, kind, title };
    pending.current = next;
    setTarget(next);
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
      await leaveChatRpc({ chatId: chat.chatId });
      retreat(chat.chatId);
      notify(chat.kind === 'channel' ? t('dialogs.channelLeft', 'Channel Left') : t('dialogs.groupLeft', 'Group Left'));
    } catch (failure) {
      onError(failure);
    } finally {
      setBusy(false);
    }
  }, [busy, notify, onError, retreat, t]);

  return { target, busy, request, cancel, confirm, applyLeft: retreat };
}
