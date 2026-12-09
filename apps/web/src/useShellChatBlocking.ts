import { useCallback } from 'react';
import type { BlockChatDialogProps } from './components/BlockUserDialog';
import type { ChatDto, DialogDto, PeerId } from './types';
import { useBlockChat } from './useBlockChat';

/**
The shell's two ways of asking to block a user — the sidebar row's menu and
the open thread's header menu — share one controller and one dialog. The
blockable rule is checked here as well as in both menus and the engine: a
group or channel has nobody to block, and a chat out of the list (a preview)
has no dialog to fold the state into. Unblocking skips the confirmation and
writes at once, like unmuting.
*/
export interface ShellChatBlockingOptions {
  selected: ChatDto | null;
  findDialog: (chatId: PeerId) => DialogDto | undefined;
  setBlocked: (chatId: PeerId, blocked: boolean) => Promise<void>;
}

export interface ShellChatBlocking {
  requestFromList: (chatId: PeerId) => void;
  requestFromThread: () => void;
  dialogProps: Omit<BlockChatDialogProps, 'returnFocus'>;
}

function blockable(chat: ChatDto | undefined): chat is ChatDto {
  return chat !== undefined && chat.canBlock;
}

export function useShellChatBlocking({ selected, findDialog, setBlocked }: ShellChatBlockingOptions): ShellChatBlocking {
  const controller = useBlockChat({ setBlocked });

  const ask = useCallback(
    (chat: ChatDto): void => {
      if (chat.blocked === true) {
        void setBlocked(chat.id, false);
      } else {
        controller.request(chat.id, chat.title);
      }
    },
    [controller.request, setBlocked],
  );

  const requestFromList = useCallback(
    (chatId: PeerId): void => {
      const chat = findDialog(chatId)?.chat;
      if (blockable(chat)) ask(chat);
    },
    [ask, findDialog],
  );

  const requestFromThread = useCallback((): void => {
    if (!selected) return;
    const chat = findDialog(selected.id)?.chat;
    if (blockable(chat)) ask(chat);
  }, [ask, findDialog, selected]);

  return {
    requestFromList,
    requestFromThread,
    dialogProps: {
      target: controller.target,
      busy: controller.busy,
      onConfirm: () => void controller.confirm(),
      onCancel: controller.cancel,
    },
  };
}
