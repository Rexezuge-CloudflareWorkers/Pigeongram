import type { DialogDto, PeerId } from '../types';

/**
Folds a chat's notification state into its list.

Unlike a pin, a mute never moves the row: the activity order is untouched and
only the row's own state changes, which is what `DialogDto.muted` renders
(the grey badge). An unknown chat or a state the row already has is a no-op.

Split from `state/dialogs.ts` to keep that module under the god-file cap,
like the pin fold beside it; `useDialogs` imports it directly.
*/
export function applyMutedDialog(dialogs: DialogDto[], chatId: PeerId, muted: boolean): DialogDto[] {
  const index = dialogs.findIndex((dialog) => dialog.chat.id === chatId);
  if (index === -1) return dialogs;
  const dialog = dialogs[index];
  if (dialog.muted === muted) return dialogs;
  const next = dialogs.slice();
  next[index] = { ...dialog, muted };
  return next;
}
