import { useCallback, useRef, useState } from 'react';
import type { PeerId } from './types';

/**
Blocking a user: one confirmation behind both ways of asking — the thread
header's menu and the chat-list row's menu — and the write through the
dialogs controller, which owns the optimistic fold, the rollback and the
announcement.

Kept out of `useDialogs` because that hook is already at the god-file cap.
Blocking asks first (the other party loses the ability to reach the
account); unblocking never reaches this controller — the shell writes it
directly, the way unmuting does.
*/
export interface BlockChatOptions {
  /**
  Blocks the named chat. The dialogs controller applies it optimistically,
  rolls back a refusal and announces the outcome, so this controller only
  owns the confirmation.
  */
  setBlocked: (chatId: PeerId, blocked: boolean) => Promise<void>;
}

export interface BlockChatTarget {
  chatId: PeerId;
  title: string;
}

export interface BlockChatController {
  /**
  The chat awaiting confirmation, or null while the dialog is closed.
  */
  target: BlockChatTarget | null;
  busy: boolean;
  request: (chatId: PeerId, title: string) => void;
  cancel: () => void;
  confirm: () => Promise<void>;
}

export function useBlockChat({ setBlocked }: BlockChatOptions): BlockChatController {
  const [target, setTarget] = useState<BlockChatTarget | null>(null);
  const [busy, setBusy] = useState(false);
  // The click handler must not depend on a render having committed `request`.
  const pending = useRef<BlockChatTarget | null>(null);

  const request = useCallback((chatId: PeerId, title: string): void => {
    const next = { chatId, title };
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
      // The write never throws: the dialogs controller rolls back and
      // reports a refusal itself.
      await setBlocked(chat.chatId, true);
    } finally {
      setBusy(false);
    }
  }, [busy, setBlocked]);

  return { target, busy, request, cancel, confirm };
}
