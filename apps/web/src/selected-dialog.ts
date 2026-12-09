import type { ChatDto, DialogDto, PeerId, PresenceDto } from './types';

/**
The open chat as the loaded list knows it: the header's presence, archive
and mute state, and whether the chat is in the list at all.

Split out of `SignedInShell` to keep that module under the god-file cap.
Every field falls back to its empty value for a chat outside the list — a
transient preview reached through search has no dialog to read state from.
*/
export interface SelectedDialogState {
  presence: PresenceDto | null;
  archived: boolean;
  muted: boolean;
  /**
  The open chat's auto-delete period in seconds, as the loaded dialog carries
  it: `0` when off, null when the read did not carry one.
  */
  autoDeletePeriodSeconds: number | null;
  /**
  Whether the dialog permits setting the timer: the chat's own capability
  and a dialog in the loaded list (a transient preview has neither).
  */
  canSetAutoDelete: boolean;
  inList: boolean;
}

export function selectedDialogState(selected: ChatDto | null, find: (chatId: PeerId) => DialogDto | undefined): SelectedDialogState {
  if (selected === null) {
    return { presence: null, archived: false, muted: false, autoDeletePeriodSeconds: null, canSetAutoDelete: false, inList: false };
  }
  const dialog = find(selected.id);
  return {
    presence: dialog?.chat.presence ?? null,
    archived: dialog?.archived ?? false,
    muted: dialog?.muted ?? false,
    autoDeletePeriodSeconds: dialog?.autoDeletePeriodSeconds ?? null,
    canSetAutoDelete: dialog !== undefined && dialog.chat.canSetAutoDelete,
    inList: dialog !== undefined,
  };
}
