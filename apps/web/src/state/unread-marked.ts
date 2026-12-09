import type { DialogDto, PeerId } from '../types';

/**
Folds a chat's manual unread mark into its list.

Like a mute, the mark never moves the row: the activity order is untouched
and only the row's own state changes, which is what makes the row read as
unread (bold title, a one-message badge) while its genuine count stays at
zero. An unknown chat, or a state the row already has, is a no-op.

Split from `state/dialogs.ts` to keep that module under the god-file cap,
like the mute fold beside it; `useDialogs` imports it directly.
*/
export function applyUnreadMarkedDialog(dialogs: DialogDto[], chatId: PeerId, marked: boolean): DialogDto[] {
  const index = dialogs.findIndex((dialog) => dialog.chat.id === chatId);
  if (index === -1) return dialogs;
  const dialog = dialogs[index];
  if ((dialog.unreadMarked ?? false) === marked) return dialogs;
  const next = dialogs.slice();
  next[index] = { ...dialog, unreadMarked: marked };
  return next;
}
