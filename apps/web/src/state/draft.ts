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
  return a.text === b.text && a.replyToMsgId === b.replyToMsgId && (a.topicId ?? null) === (b.topicId ?? null) && a.date === b.date;
}

/**
Whether a draft belongs to the thread showing `threadTopicId`: a named
topic above General takes only its own draft (strict), while a plain or
General thread takes the peer draft and the General draft alike (both read
as no topic). The dialog-row draft is a peer draft, so this is the gate its
restore into a topic composer passes through.
*/
export function draftMatchesTopic(draftTopicId: number | null | undefined, threadTopicId: number | null | undefined): boolean {
  if (threadTopicId !== undefined && threadTopicId !== null && threadTopicId > 1) {
    return draftTopicId === threadTopicId;
  }
  return draftTopicId === undefined || draftTopicId === null || draftTopicId === 1;
}
