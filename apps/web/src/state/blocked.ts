import type { DialogDto, PeerId } from '../types';

/**
Folds a chat's blocked state into its list.

Blocked is peer state, so it rides on the dialog's chat rather than the
dialog itself the way `muted` does. The row never moves: a block changes
whether the peer can reach the account, not the activity order. An unknown
chat or a state the row already has is a no-op.
*/
export function applyBlockedDialog(dialogs: DialogDto[], chatId: PeerId, blocked: boolean): DialogDto[] {
  const index = dialogs.findIndex((dialog) => dialog.chat.id === chatId);
  if (index === -1) return dialogs;
  const dialog = dialogs[index];
  if ((dialog.chat.blocked ?? false) === blocked) return dialogs;
  const next = dialogs.slice();
  next[index] = { ...dialog, chat: { ...dialog.chat, blocked } };
  return next;
}
