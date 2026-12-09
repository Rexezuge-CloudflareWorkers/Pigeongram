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
  inList: boolean;
}

export function selectedDialogState(selected: ChatDto | null, find: (chatId: PeerId) => DialogDto | undefined): SelectedDialogState {
  if (selected === null) {
    return { presence: null, archived: false, muted: false, inList: false };
  }
  const dialog = find(selected.id);
  return {
    presence: dialog?.chat.presence ?? null,
    archived: dialog?.archived ?? false,
    muted: dialog?.muted ?? false,
    inList: dialog !== undefined,
  };
}
