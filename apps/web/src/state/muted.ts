import type { DialogDto, PeerId } from '../types';

/**
Folds a chat's notification state into its list.

Unlike a pin, a mute never moves the row: the activity order is untouched and
only the row's own state changes, which is what `DialogDto.muted` renders
(the grey badge) and `muteUntil` bounds when the mute is timed. An unknown
chat, or a state the row already has — the same boolean and the same expiry —
is a no-op.

Split from `state/dialogs.ts` to keep that module under the god-file cap,
like the pin fold beside it; `useDialogs` imports it directly.
*/
export function applyMutedDialog(dialogs: DialogDto[], chatId: PeerId, muted: boolean, muteUntil: number | null = null): DialogDto[] {
  const index = dialogs.findIndex((dialog) => dialog.chat.id === chatId);
  if (index === -1) return dialogs;
  const dialog = dialogs[index];
  const nextMuteUntil = muted ? muteUntil : null;
  if (dialog.muted === muted && (dialog.muteUntil ?? null) === nextMuteUntil) return dialogs;
  const next = dialogs.slice();
  next[index] = { ...dialog, muted, muteUntil: nextMuteUntil };
  return next;
}
