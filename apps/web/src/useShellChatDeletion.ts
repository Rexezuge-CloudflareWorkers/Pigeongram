import { useCallback } from 'react';
import type { DeleteChatDialogProps } from './components/DeleteChatDialog';
import { useDeleteChat } from './useDeleteChat';
import type { Route } from './routes';
import type { ChatDto, DialogDto, PeerId } from './types';

/**
The shell's two ways of asking to delete a chat — the sidebar row's menu
and the open thread's header menu — share one controller and one dialog.
The private-chat rule is checked here as well as in the menus and the engine:
groups and channels have Archive and Leave instead, and a chat out of the
list (a search or link preview) has nothing to remove.
*/
export interface ShellChatDeletionOptions {
  selected: ChatDto | null;
  findDialog: (chatId: PeerId) => DialogDto | undefined;
  drop: (chatId: PeerId) => void;
  closeThread: () => void;
  replaceTo: (route: Route) => void;
  notify: (text: string) => void;
  onError: (failure: unknown) => void;
}

export interface ShellChatDeletion {
  requestFromList: (chatId: PeerId) => void;
  requestFromThread: () => void;
  applyEcho: (chatId: PeerId) => void;
  dialogProps: Omit<DeleteChatDialogProps, 'returnFocus'>;
}

export function useShellChatDeletion({
  selected,
  findDialog,
  drop,
  closeThread,
  replaceTo,
  notify,
  onError,
}: ShellChatDeletionOptions): ShellChatDeletion {
  const controller = useDeleteChat({ selectedId: selected?.id ?? null, drop, closeThread, replaceTo, notify, onError });

  const requestFromList = useCallback(
    (chatId: PeerId): void => {
      const chat = findDialog(chatId)?.chat;
      if (chat && (chat.kind === 'user' || chat.kind === 'bot')) controller.request(chatId, chat.kind, chat.title);
    },
    [controller.request, findDialog],
  );

  const requestFromThread = useCallback((): void => {
    if (!selected || findDialog(selected.id) === undefined) return;
    if (selected.kind === 'user' || selected.kind === 'bot') controller.request(selected.id, selected.kind, selected.title);
  }, [controller.request, findDialog, selected]);

  return {
    requestFromList,
    requestFromThread,
    applyEcho: controller.applyDeletedChat,
    dialogProps: {
      target: controller.target,
      revoke: controller.revoke,
      block: controller.block,
      busy: controller.busy,
      onRevoke: controller.setRevoke,
      onBlock: controller.setBlock,
      onConfirm: () => void controller.confirm(),
      onCancel: controller.cancel,
    },
  };
}
