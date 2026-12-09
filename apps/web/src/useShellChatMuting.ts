import { useCallback, useRef, useState } from 'react';
import type { MuteChatDialogProps, MuteChatTarget } from './components/MuteChatDialog';
import type { ChatDto, DialogDto, PeerId } from './types';

/**
The shell's two ways of asking to mute a chat — the sidebar row's menu and
the open thread's header menu — share one controller and one picker. The
dialog is looked up fresh at the ask, so a chat muted elsewhere unmutes
without ever opening the picker, and a chat outside the loaded list has no
dialog to fold the state into and asks for nothing. Unmuting skips the
picker and writes at once, like unblocking; muting writes through the
dialogs controller, which owns the optimistic fold, the rollback and the
announcement.
*/
export interface ShellChatMutingOptions {
  selected: ChatDto | null;
  findDialog: (chatId: PeerId) => DialogDto | undefined;
  setMuted: (chatId: PeerId, muted: boolean, muteUntil?: number) => Promise<void>;
}

export interface ShellChatMuting {
  requestFromList: (chatId: PeerId) => void;
  requestFromThread: () => void;
  dialogProps: Omit<MuteChatDialogProps, 'returnFocus'>;
}

export function useShellChatMuting({ selected, findDialog, setMuted }: ShellChatMutingOptions): ShellChatMuting {
  const [target, setTarget] = useState<MuteChatTarget | null>(null);
  const [busy, setBusy] = useState(false);
  // The click handler must not depend on a render having committed `request`.
  const pending = useRef<MuteChatTarget | null>(null);

  const ask = useCallback(
    (dialog: DialogDto | undefined): void => {
      if (dialog === undefined) return;
      if (dialog.muted) {
        void setMuted(dialog.chat.id, false);
        return;
      }
      const next = { chatId: dialog.chat.id, title: dialog.chat.title };
      pending.current = next;
      setTarget(next);
    },
    [setMuted],
  );

  const requestFromList = useCallback((chatId: PeerId): void => ask(findDialog(chatId)), [ask, findDialog]);

  const requestFromThread = useCallback((): void => {
    if (!selected) return;
    ask(findDialog(selected.id));
  }, [ask, findDialog, selected]);

  const cancel = useCallback((): void => {
    if (busy) return;
    pending.current = null;
    setTarget(null);
  }, [busy]);

  const confirm = useCallback(
    async (muteUntil: number | null): Promise<void> => {
      const chat = pending.current;
      if (chat === null || busy) return;
      setBusy(true);
      try {
        // The write never throws: the dialogs controller rolls back and
        // reports a refusal itself. `null` is the picker's Forever.
        await setMuted(chat.chatId, true, muteUntil ?? undefined);
        pending.current = null;
        setTarget(null);
      } finally {
        setBusy(false);
      }
    },
    [busy, setMuted],
  );

  return {
    requestFromList,
    requestFromThread,
    dialogProps: {
      target,
      busy,
      onConfirm: (muteUntil) => void confirm(muteUntil),
      onCancel: cancel,
    },
  };
}
