import { useCallback } from 'react';
import type { DeleteChatDialogProps } from './components/DeleteChatDialog';
import { useDeleteChat } from './useDeleteChat';
import type { Route } from './routes';
import type { ChatDto, DialogDto, PeerId } from './types';

/**
The shell's two ways of asking to delete a chat — the sidebar row's menu
and the open thread's header menu — share one controller and one dialog.
The rule is checked here as well as in the menus and the engine: a private
chat, or a group or channel the account created (a creator cannot leave
their own chat, so deletion is their way out); a chat out of the list (a
search or link preview) has nothing to remove.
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

/**
Whether this chat may be deleted from here: a private chat always, a group
or channel only when the account created it (`canDeleteChat`, which a
cached paint from before the field existed reads as false).
*/
function deletable(chat: ChatDto): boolean {
  return chat.kind === 'user' || chat.kind === 'bot' || chat.canDeleteChat === true;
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
      if (chat && deletable(chat)) controller.request(chatId, chat.kind, chat.title);
    },
    [controller.request, findDialog],
  );

  const requestFromThread = useCallback((): void => {
    if (!selected || findDialog(selected.id) === undefined) return;
    if (deletable(selected)) controller.request(selected.id, selected.kind, selected.title);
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
