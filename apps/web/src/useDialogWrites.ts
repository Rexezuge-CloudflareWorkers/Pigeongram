import { useCallback } from 'react';
import {
  setArchived as setArchivedRpc,
  setAutoDelete as setAutoDeleteRpc,
  setBlocked as setBlockedRpc,
  setMuted as setMutedRpc,
  setPinned as setPinnedRpc,
  setUnreadMarked as setUnreadMarkedRpc,
} from './api';
import { t } from './i18n';
import { formatServicePeriod } from './service-format';
import { moveDialog } from './state';
import { applyAutoDeleteDialog } from './state/auto-delete';
import { applyBlockedDialog } from './state/blocked';
import { applyMutedDialog } from './state/muted';
import { applyPinnedDialog } from './state/pinned';
import { applyUnreadMarkedDialog } from './state/unread-marked';
import type { DialogDto, PeerId } from './types';
import type { DialogsController } from './useDialogs';

/**
The chat list's writes: archive, pin, mute, unread mark, auto-delete and block.

Split out of `useDialogs` to keep that module under the god-file cap — the
controller keeps the lists, the cache and the update folds, and these
callbacks are the only writes against them. Each one is optimistic: the row
changes at once, a refused call puts it back against the *current* lists (so
a live update folded during the call survives the rollback), and the outcome
is announced only once the bridge has answered.

The refs are taken structurally — `{current}` is all a write ever reads —
so the controller hands its own refs over without a second ref discipline.
*/

type DialogListRef = { current: DialogDto[] };

interface DialogWritesDeps {
  ref: DialogListRef;
  mainRef: DialogListRef;
  archivedRef: DialogListRef;
  commit: (main: DialogDto[], archived: DialogDto[]) => void;
  onError: (failure: unknown) => void;
  onNotice: (text: string) => void;
}

export function useDialogWrites({
  ref,
  mainRef,
  archivedRef,
  commit,
  onError,
  onNotice,
}: DialogWritesDeps): Pick<
  DialogsController,
  'setArchived' | 'setPinned' | 'setMuted' | 'setUnreadMarked' | 'setAutoDelete' | 'setBlocked'
> {
  /**
  Moves a chat into the archive, or back out of it.

  The move is optimistic — the chat leaves the list it was in at once — and a
  failed call puts it back where it was. The outcome is announced once the
  bridge has answered, so a toast never claims a move that did not happen.
  */
  const setArchived = useCallback(
    async (chatId: PeerId, archived: boolean): Promise<void> => {
      const current = ref.current.find((dialog) => dialog.chat.id === chatId);
      if (!current || current.archived === archived) return;
      const before = { main: mainRef.current, archived: archivedRef.current };
      const moved = moveDialog(before.main, before.archived, current, archived);
      commit(moved.main, moved.archived);
      try {
        await setArchivedRpc(chatId, archived);
        onNotice(archived ? t('dialogs.chatArchived', 'Chat Archived') : t('dialogs.chatRestored', 'Chat Restored'));
      } catch (failure) {
        // Undo the move against the *current* lists. A live update that arrived
        // while the bridge call was in flight must survive the rollback.
        const moved = ref.current.find((dialog) => dialog.chat.id === chatId);
        if (moved) {
          const back = moveDialog(mainRef.current, archivedRef.current, moved, !archived);
          commit(back.main, back.archived);
        } else {
          commit(before.main, before.archived);
        }
        onError(failure);
      }
    },
    [commit, onError, onNotice, ref, mainRef, archivedRef],
  );

  /**
  Pins a chat in its list, or unpins it.

  Like the archive move, the reorder is optimistic and a refused call puts the
  row back where it was; the outcome is announced only once the bridge has
  answered.
  */
  const setPinned = useCallback(
    async (chatId: PeerId, pinned: boolean): Promise<void> => {
      const current = ref.current.find((dialog) => dialog.chat.id === chatId);
      if (!current || current.pinned === pinned) return;
      commit(applyPinnedDialog(mainRef.current, chatId, pinned), applyPinnedDialog(archivedRef.current, chatId, pinned));
      try {
        await setPinnedRpc(chatId, pinned);
        onNotice(pinned ? t('dialogs.chatPinned', 'Chat Pinned') : t('dialogs.chatUnpinned', 'Chat Unpinned'));
      } catch (failure) {
        // Re-apply the inverse pin to the current lists, so an unrelated
        // update folded during the call is not thrown away with the snapshot.
        commit(applyPinnedDialog(mainRef.current, chatId, !pinned), applyPinnedDialog(archivedRef.current, chatId, !pinned));
        onError(failure);
      }
    },
    [commit, onError, onNotice, ref, mainRef, archivedRef],
  );

  /**
  Mutes a chat — permanently, or until `muteUntil` (unix seconds) — or
  unmutes it.

  Like the pin, the change is optimistic and a refused call puts the row's
  state back; the outcome is announced only once the bridge has answered.
  The row never moves: a mute changes the badge's colours, not the order.
  A retimed mute (the same boolean, a new expiry) is a change too, so the
  early return compares the expiry as well, and the rollback restores the
  previous expiry rather than merely flipping the boolean.
  */
  const setMuted = useCallback(
    async (chatId: PeerId, muted: boolean, muteUntil?: number): Promise<void> => {
      const current = ref.current.find((dialog) => dialog.chat.id === chatId);
      const nextMuteUntil = muted ? (muteUntil ?? null) : null;
      if (!current || (current.muted === muted && (current.muteUntil ?? null) === nextMuteUntil)) return;
      const previousMuted = current.muted;
      const previousMuteUntil = current.muteUntil ?? null;
      // The announced duration is the one asked for, read before the round
      // trip: after it, the remaining time is already a shorter period.
      const timedFor = nextMuteUntil === null ? null : Math.max(0, nextMuteUntil - Math.floor(Date.now() / 1000));
      commit(
        applyMutedDialog(mainRef.current, chatId, muted, nextMuteUntil),
        applyMutedDialog(archivedRef.current, chatId, muted, nextMuteUntil),
      );
      try {
        await setMutedRpc(chatId, muted, muteUntil);
        onNotice(
          muted
            ? nextMuteUntil === null
              ? t('dialogs.chatMuted', 'Chat Muted')
              : t('dialogs.chatMutedTimed', 'Chat Muted For {{period}}', { period: formatServicePeriod(t, timedFor ?? 0) })
            : t('dialogs.chatUnmuted', 'Chat Unmuted'),
        );
      } catch (failure) {
        // Put the previous state back on the current lists, so an unrelated
        // update folded during the call is not thrown away with the snapshot.
        commit(
          applyMutedDialog(mainRef.current, chatId, previousMuted, previousMuteUntil),
          applyMutedDialog(archivedRef.current, chatId, previousMuted, previousMuteUntil),
        );
        onError(failure);
      }
    },
    [commit, onError, onNotice, ref, mainRef, archivedRef],
  );

  /**
  Marks a chat as unread, or clears the manual mark.

  Like the pin, the change is optimistic and a refused call puts the row's
  mark back; marking is announced once the bridge has answered, while
  clearing it is as silent as the menu's Mark As Read. The row never moves:
  a mark changes how the row reads, not the order. Clearing a mark the
  menu offered as Mark As Read writes this too — there is nothing to read,
  only a mark to drop — never a read receipt.
  */
  const setUnreadMarked = useCallback(
    async (chatId: PeerId, marked: boolean): Promise<void> => {
      const current = ref.current.find((dialog) => dialog.chat.id === chatId);
      if (!current || (current.unreadMarked ?? false) === marked) return;
      const previousMarked = current.unreadMarked ?? false;
      commit(applyUnreadMarkedDialog(mainRef.current, chatId, marked), applyUnreadMarkedDialog(archivedRef.current, chatId, marked));
      try {
        await setUnreadMarkedRpc(chatId, marked);
        if (marked) onNotice(t('dialogs.chatMarkedUnread', 'Chat Marked As Unread'));
      } catch (failure) {
        // Put the previous mark back on the current lists, so an unrelated
        // update folded during the call is not thrown away with the snapshot.
        commit(
          applyUnreadMarkedDialog(mainRef.current, chatId, previousMarked),
          applyUnreadMarkedDialog(archivedRef.current, chatId, previousMarked),
        );
        onError(failure);
      }
    },
    [commit, onError, onNotice, ref, mainRef, archivedRef],
  );

  /**
  Sets a chat's auto-delete timer, or clears it with `0`.

  Like the mute, the change is optimistic and a refused call puts the row's
  period back; the outcome is announced only once the bridge has answered,
  naming the period Telegram now holds. The row never moves.
  */
  const setAutoDelete = useCallback(
    async (chatId: PeerId, periodSeconds: number): Promise<void> => {
      const current = ref.current.find((dialog) => dialog.chat.id === chatId);
      if (!current || current.autoDeletePeriodSeconds === periodSeconds) return;
      const previous = current.autoDeletePeriodSeconds;
      commit(
        applyAutoDeleteDialog(mainRef.current, chatId, periodSeconds),
        applyAutoDeleteDialog(archivedRef.current, chatId, periodSeconds),
      );
      try {
        await setAutoDeleteRpc(chatId, periodSeconds);
        onNotice(
          periodSeconds === 0
            ? t('dialogs.autoDeleteOff', 'Auto-Delete Turned Off')
            : t('dialogs.autoDeleteSet', 'Messages Will Auto-Delete In {{period}}', { period: formatServicePeriod(t, periodSeconds) }),
        );
      } catch (failure) {
        // Put the previous period back on the current lists, so an unrelated
        // update folded during the call is not thrown away with the snapshot.
        // An unknown previous (`null`) rolls back to Off: the refused value
        // must not stand, and the next list read settles what Telegram holds.
        const restored = previous ?? 0;
        commit(applyAutoDeleteDialog(mainRef.current, chatId, restored), applyAutoDeleteDialog(archivedRef.current, chatId, restored));
        onError(failure);
      }
    },
    [commit, onError, onNotice, ref, mainRef, archivedRef],
  );

  /**
  Blocks a chat's peer, or unblocks them.

  Like the mute, the change is optimistic and a refused call puts the row's
  state back; the outcome is announced only once the bridge has answered.
  The row never moves: a block changes reachability, not the order. The
  blocking ask confirms first in the shell; this callback only writes.
  */
  const setBlocked = useCallback(
    async (chatId: PeerId, blocked: boolean): Promise<void> => {
      const current = ref.current.find((dialog) => dialog.chat.id === chatId);
      if (!current || (current.chat.blocked ?? false) === blocked) return;
      commit(applyBlockedDialog(mainRef.current, chatId, blocked), applyBlockedDialog(archivedRef.current, chatId, blocked));
      try {
        await setBlockedRpc(chatId, blocked);
        onNotice(blocked ? t('dialogs.userBlocked', 'User Blocked') : t('dialogs.userUnblocked', 'User Unblocked'));
      } catch (failure) {
        // Re-apply the inverse state to the current lists, so an unrelated
        // update folded during the call is not thrown away with the snapshot.
        commit(applyBlockedDialog(mainRef.current, chatId, !blocked), applyBlockedDialog(archivedRef.current, chatId, !blocked));
        onError(failure);
      }
    },
    [commit, onError, onNotice, ref, mainRef, archivedRef],
  );

  return { setArchived, setPinned, setMuted, setUnreadMarked, setAutoDelete, setBlocked };
}
