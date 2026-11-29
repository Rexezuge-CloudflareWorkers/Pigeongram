import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { leaveChat as leaveChatRpc } from './api';
import type { Route } from './routes';
import type { ChatKind, PeerId } from './types';

/**
Leaving a chat: the bridge call, the local fold, and the route away from a
chat the account no longer has.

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

export interface LeaveChatController {
  leave: (chatId: PeerId, kind: ChatKind) => Promise<void>;
  applyLeft: (chatId: PeerId) => void;
}

export function useLeaveChat({ selectedId, drop, closeThread, replaceTo, notify, onError }: LeaveChatOptions): LeaveChatController {
  const { t } = useTranslation();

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

  const leave = useCallback(
    async (chatId: PeerId, kind: ChatKind): Promise<void> => {
      try {
        await leaveChatRpc({ chatId });
        retreat(chatId);
        notify(kind === 'channel' ? t('dialogs.channelLeft', 'Channel Left') : t('dialogs.groupLeft', 'Group Left'));
      } catch (failure) {
        onError(failure);
      }
    },
    [notify, onError, retreat, t],
  );

  return { leave, applyLeft: retreat };
}
