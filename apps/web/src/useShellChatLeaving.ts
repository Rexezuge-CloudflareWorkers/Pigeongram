import { useCallback } from 'react';
import type { LeaveChatDialogProps } from './components/LeaveChatDialog';
import type { Route } from './routes';
import type { ChatDto, DialogDto, PeerId } from './types';
import { useLeaveChat } from './useLeaveChat';

/**
The shell's two ways of asking to leave a group or channel — the sidebar
row's menu and the open thread's header menu — share one controller and
one dialog. The leaveable rule is checked here as well as in both menus and
the engine: a person or bot has nothing to leave, and a creator, a `min`
peer or a chat out of the list (a preview) has no leave to ask for.
*/
export interface ShellChatLeavingOptions {
  selected: ChatDto | null;
  findDialog: (chatId: PeerId) => DialogDto | undefined;
  drop: (chatId: PeerId) => void;
  closeThread: () => void;
  replaceTo: (route: Route) => void;
  notify: (text: string) => void;
  onError: (failure: unknown) => void;
}

export interface ShellChatLeaving {
  requestFromList: (chatId: PeerId) => void;
  requestFromThread: () => void;
  applyEcho: (chatId: PeerId) => void;
  dialogProps: Omit<LeaveChatDialogProps, 'returnFocus'>;
}

function leaveable(chat: ChatDto | undefined): chat is ChatDto {
  return chat !== undefined && chat.canLeave && (chat.kind === 'group' || chat.kind === 'supergroup' || chat.kind === 'channel');
}

export function useShellChatLeaving({
  selected,
  findDialog,
  drop,
  closeThread,
  replaceTo,
  notify,
  onError,
}: ShellChatLeavingOptions): ShellChatLeaving {
  const controller = useLeaveChat({ selectedId: selected?.id ?? null, drop, closeThread, replaceTo, notify, onError });

  const requestFromList = useCallback(
    (chatId: PeerId): void => {
      const chat = findDialog(chatId)?.chat;
      if (leaveable(chat)) controller.request(chatId, chat.kind, chat.title);
    },
    [controller.request, findDialog],
  );

  const requestFromThread = useCallback((): void => {
    if (!selected || findDialog(selected.id) === undefined) return;
    if (leaveable(selected)) controller.request(selected.id, selected.kind, selected.title);
  }, [controller.request, findDialog, selected]);

  return {
    requestFromList,
    requestFromThread,
    applyEcho: controller.applyLeft,
    dialogProps: {
      target: controller.target,
      busy: controller.busy,
      onConfirm: () => void controller.confirm(),
      onCancel: controller.cancel,
    },
  };
}
