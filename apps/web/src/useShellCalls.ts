import { useCallback } from 'react';
import { useCallHost } from './calls/host';
import type { DialogDto, PeerId, UpdateEvent } from './types';

/**
The signed-in shell's calls wiring: the calls own the updates socket — a
call's signalling rides it, and a call arrives as an ordinary bridge event
— and a socket-ready resync re-reads the dialogs and the stories tray
alike, because both may have staled while the socket was down.

Split from `SignedInShell` so the shell keeps painting the screen instead
of growing one feature at a time; the socket-ready seam is where the
stories refresh rides along with the dialog resync.
*/

interface ShellCallsOptions {
  handleUpdate: (update: UpdateEvent) => void;
  loadDialogs: () => Promise<void>;
  refreshStories: () => void;
  findDialog: (chatId: PeerId) => DialogDto | undefined;
  onError: (failure: unknown) => void;
}

export function useShellCalls({ handleUpdate, loadDialogs, refreshStories, findDialog, onError }: ShellCallsOptions) {
  const findChat = useCallback((chatId: PeerId) => findDialog(chatId)?.chat ?? null, [findDialog]);
  return useCallHost({
    enabled: true,
    onUpdate: handleUpdate,
    onResync: () => {
      void loadDialogs();
      refreshStories();
    },
    findChat,
    onError,
  });
}
