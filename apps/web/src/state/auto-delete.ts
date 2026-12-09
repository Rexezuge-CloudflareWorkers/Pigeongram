import type { DialogDto, PeerId } from '../types';

/**
Folds a chat's auto-delete period into its list.

Like a mute, the change never moves the row: only the dialog's own state
changes, which is what the header and profile read. An unknown chat or a
period the row already carries is a no-op — so the requesting tab folding
the engine's echo a second time is free.

Split from `state/dialogs.ts` to keep that module under the god-file cap,
like the pin and mute folds beside it; `useDialogs` and `useDialogWrites`
import it directly.
*/
export function applyAutoDeleteDialog(dialogs: DialogDto[], chatId: PeerId, periodSeconds: number): DialogDto[] {
  const index = dialogs.findIndex((dialog) => dialog.chat.id === chatId);
  if (index === -1) return dialogs;
  const dialog = dialogs[index];
  if (dialog.autoDeletePeriodSeconds === periodSeconds) return dialogs;
  const next = dialogs.slice();
  next[index] = { ...dialog, autoDeletePeriodSeconds: periodSeconds };
  return next;
}
