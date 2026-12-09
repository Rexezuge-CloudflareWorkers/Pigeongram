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
  Whether the open chat carries the manual unread mark: the header offers
  Mark As Read for a marked chat and Mark As Unread for an unmarked one.
  */
  unreadMarked: boolean;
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
  /**
  Whether the open chat's peer is blocked. The dialog's chat carries it (the
  live fold keeps it current); the open chat's own snapshot stands in when
  no dialog is loaded.
  */
  blocked: boolean;
  /**
  Whether the peer may be blocked or unblocked from the open chat: the
  chat's capability and a dialog in the loaded list (a transient preview
  has neither, so its writes would fold nowhere).
  */
  canBlock: boolean;
  inList: boolean;
}

export function selectedDialogState(selected: ChatDto | null, find: (chatId: PeerId) => DialogDto | undefined): SelectedDialogState {
  if (selected === null) {
    return {
      presence: null,
      archived: false,
      muted: false,
      unreadMarked: false,
      autoDeletePeriodSeconds: null,
      canSetAutoDelete: false,
      blocked: false,
      canBlock: false,
      inList: false,
    };
  }
  const dialog = find(selected.id);
  return {
    presence: dialog?.chat.presence ?? null,
    archived: dialog?.archived ?? false,
    muted: dialog?.muted ?? false,
    unreadMarked: dialog?.unreadMarked ?? false,
    autoDeletePeriodSeconds: dialog?.autoDeletePeriodSeconds ?? null,
    canSetAutoDelete: dialog !== undefined && dialog.chat.canSetAutoDelete,
    blocked: dialog?.chat.blocked ?? selected.blocked ?? false,
    canBlock: dialog !== undefined && dialog.chat.canBlock,
    inList: dialog !== undefined,
  };
}
