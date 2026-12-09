import type { DialogDto, DraftDto, PeerId } from '../types';

/**
Folds a chat's draft into its list row.

Like a mute, a draft never moves the row: the activity order is untouched
and only the row's own preview changes — an unsent text outranks the last
message, and clearing it gives the preview back. An unknown chat is a no-op.
Split from `state/dialogs.ts` like the mute and pin folds beside it.
*/
export function applyDraftDialog(dialogs: DialogDto[], chatId: PeerId, draft: DraftDto | null): DialogDto[] {
  const index = dialogs.findIndex((dialog) => dialog.chat.id === chatId);
  if (index === -1) return dialogs;
  const dialog = dialogs[index];
  if (sameDraft(dialog.draft ?? null, draft)) return dialogs;
  const next = dialogs.slice();
  next[index] = { ...dialog, draft };
  return next;
}

function sameDraft(a: DraftDto | null, b: DraftDto | null): boolean {
  if (a === null || b === null) return a === b;
  return a.text === b.text && a.replyToMsgId === b.replyToMsgId && a.date === b.date;
}
