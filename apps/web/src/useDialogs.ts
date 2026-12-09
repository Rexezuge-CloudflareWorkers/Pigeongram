import { useCallback, useMemo, useRef, useState } from 'react';
import {
  fetchArchivedDialogs,
  fetchDialogs,
  setArchived as setArchivedRpc,
  setMuted as setMutedRpc,
  setPinned as setPinnedRpc,
} from './api';
import { useDialogCache } from './useDialogCache';
import { t } from './i18n';
import {
  applyDeletedMessages,
  applyEditedMessage,
  applyNewMessage,
  applyOutboxReadUpdate,
  applyReadThrough,
  applyReadUpdate,
  applyUserStatus,
  moveDialog,
} from './state';
import { applyMutedDialog } from './state/muted';
import { applyPinnedDialog } from './state/pinned';
import type { DialogDto, MeDto, MessageDto, PeerId, UpdateEvent } from './types';

/**
The account's chat list.

Two lists, one array: the main chats first, the archived ones after. The
archive is a separate read — Telegram keeps it in its own peer folder — so the
two arrive apart, but everything that looks a chat up (the router, the thread,
the read receipts, the forward picker) has to find it in the same place, or a
chat would be invisible to half of them.
*/
export interface DialogsController {
  /**
  Every chat the client knows, the main ones first.
  */
  readonly all: DialogDto[];
  /**
  The main chat list.
  */
  readonly main: DialogDto[];
  /**
  The archived chats; empty until the archive has been read.
  */
  readonly archived: DialogDto[];
  readonly loading: boolean;
  readonly archiveLoading: boolean;
  /**
  Whether the sidebar is showing a cached list while its fresh read is still
  in flight. It is raised by a cache paint alone, so the skeleton state and a
  later resync never flash the receiving banner.
  */
  readonly receiving: boolean;
  /**
  The chat's dialog, in either list.
  */
  find: (chatId: PeerId) => DialogDto | undefined;
  /**
  Paints the cached lists only when the snapshot belongs to this account.
  */
  hydrate: (ownerId: number | null) => Promise<void>;
  /**
  Replaces the main list (the boot, a resync). The archive is left alone.
  */
  apply: (dialogs: DialogDto[]) => void;
  /**
  Reads the main list.
  */
  load: () => Promise<void>;
  /**
  Reads the archive.
  */
  loadArchive: () => Promise<void>;
  /**
  Drops the lists: the account they belonged to is gone (a sign-out).
  */
  clear: () => void;
  /**
  Folds a live update into the lists.
  */
  applyUpdate: (update: UpdateEvent, activeChatId: PeerId | null) => void;
  /**
  Folds an optimistic read into the lists.
  */
  applyRead: (chatId: PeerId, maxId: number, messages: readonly MessageDto[]) => void;
  /**
  Folds a deletion into the lists. A deletion made in the open chat comes with
  what left the window and what it still holds, so the preview falls back to
  the newest remaining message and the badge gives up the unread ones. The
  engine's echo of the same deletion carries ids alone, which only clears a
  preview it named — the open thread reports the richer half first.
  */
  applyDeleted: (chatId: PeerId, messageIds: readonly number[], removed: readonly MessageDto[], remaining: readonly MessageDto[]) => void;
  /**
  Folds a wholesale read into the lists: the badge empties and the watermark
  moves to the chat's newest known message. The server's own `read` update
  settles the exact count a moment later.
  */
  applyReadAll: (chatId: PeerId, maxId: number) => void;
  /**
  Moves a chat into the archive, or back out of it.
  */
  setArchived: (chatId: PeerId, archived: boolean) => Promise<void>;
  /**
  Pins a chat in its list, or unpins it.
  */
  setPinned: (chatId: PeerId, pinned: boolean) => Promise<void>;
  /**
  Mutes a chat's notifications permanently, or unmutes them.
  */
  setMuted: (chatId: PeerId, muted: boolean) => Promise<void>;
  /**
  Drops a chat from both lists without asking the server.
  *
  This is what a chat Telegram no longer offers to this account looks like:
  the engine answered `not_found` for its window, so the row goes. The next
  list read is the truth — a chat the account still holds comes back.
  */
  drop: (chatId: PeerId) => void;
}

interface DialogsOptions {
  /**
  The signed-in account, used as the owner of the cached snapshot. Null while
  the boot has not settled it, which also keeps an empty write off the cache.
  */
  me?: MeDto | null;
  /**
  Where a failed read or write is reported.
  */
  onError: (failure: unknown) => void;
  /**
  Where the outcome of a successful write is announced.
  */
  onNotice: (text: string) => void;
}

export function useDialogs({ onError, onNotice, me = null }: DialogsOptions): DialogsController {
  const [main, setMain] = useState<DialogDto[]>([]);
  const [archived, setArchivedList] = useState<DialogDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [archiveLoading, setArchiveLoading] = useState(false);
  const [receiving, setReceiving] = useState(false);

  // The lists are kept in refs as well: the router applies a route right after
  // the boot read resolves, before React has committed the new list.
  const mainRef = useRef<DialogDto[]>([]);
  const archivedRef = useRef<DialogDto[]>([]);
  const ref = useRef<DialogDto[]>([]);
  // Only a controller that has read knows enough to write a snapshot.
  const ready = useRef(false);

  /**
  Writes both lists. The refs come first: the caller may read the list in the
  same tick, before React has committed the state.
  */
  const commit = useCallback((nextMain: DialogDto[], nextArchived: DialogDto[]): void => {
    mainRef.current = nextMain;
    archivedRef.current = nextArchived;
    ref.current = [...nextMain, ...nextArchived];
    setMain(nextMain);
    setArchivedList(nextArchived);
  }, []);

  const { hydrate } = useDialogCache({
    me,
    main,
    archived,
    readyRef: ready,
    commit,
    onHydrated: (restored: boolean) => {
      setLoading(false);
      setReceiving(restored);
    },
  });

  const apply = useCallback(
    (dialogs: DialogDto[]): void => {
      ready.current = true;
      commit(dialogs, archivedRef.current);
      // The list is here, so it is no longer loading: the boot read it in one
      // request and never asked for it again.
      setLoading(false);
      setReceiving(false);
    },
    [commit],
  );

  const load = useCallback(async (): Promise<void> => {
    setLoading(true);
    try {
      const result = await fetchDialogs();
      ready.current = true;
      commit(result.dialogs, archivedRef.current);
    } catch (failure) {
      onError(failure);
    } finally {
      setLoading(false);
      setReceiving(false);
    }
  }, [commit, onError]);

  const loadArchive = useCallback(async (): Promise<void> => {
    setArchiveLoading(true);
    try {
      const result = await fetchArchivedDialogs();
      ready.current = true;
      commit(mainRef.current, result.dialogs);
    } catch (failure) {
      onError(failure);
    } finally {
      setArchiveLoading(false);
      setReceiving(false);
    }
  }, [commit, onError]);

  const applyUpdate = useCallback(
    (update: UpdateEvent, activeChatId: PeerId | null): void => {
      const current = mainRef.current;
      const currentArchive = archivedRef.current;
      switch (update.type) {
        case 'new_message': {
          // Reading is driven by the view's scroll position: a message pinned
          // to the bottom of the open thread is reported read from there, and
          // one arriving while the user is scrolled up stays unread.
          commit(applyNewMessage(current, update.message, activeChatId), applyNewMessage(currentArchive, update.message, activeChatId));
          return;
        }
        case 'edit_message': {
          commit(applyEditedMessage(current, update.message), applyEditedMessage(currentArchive, update.message));
          return;
        }
        case 'read': {
          commit(
            update.inbox
              ? applyReadUpdate(current, update.chatId, update.unread, update.maxId)
              : applyOutboxReadUpdate(current, update.chatId, update.maxId),
            update.inbox
              ? applyReadUpdate(currentArchive, update.chatId, update.unread, update.maxId)
              : applyOutboxReadUpdate(currentArchive, update.chatId, update.maxId),
          );
          return;
        }
        case 'deleted': {
          if (update.chatId === null) return;
          commit(
            applyDeletedMessages(current, update.chatId, update.messageIds),
            applyDeletedMessages(currentArchive, update.chatId, update.messageIds),
          );
          return;
        }
        case 'user_status': {
          commit(applyUserStatus(current, update.userId, update.presence), applyUserStatus(currentArchive, update.userId, update.presence));
          return;
        }
        case 'pinned': {
          commit(applyPinnedDialog(current, update.chatId, update.pinned), applyPinnedDialog(currentArchive, update.chatId, update.pinned));
          return;
        }
        case 'muted': {
          commit(applyMutedDialog(current, update.chatId, update.muted), applyMutedDialog(currentArchive, update.chatId, update.muted));
          return;
        }
        default: {
          // The other updates (reactions, views, polls) belong to the open
          // thread, not to the chat list.
          return;
        }
      }
    },
    [commit],
  );

  const applyRead = useCallback(
    (chatId: PeerId, maxId: number, messages: readonly MessageDto[]): void => {
      commit(applyReadThrough(mainRef.current, chatId, maxId, messages), applyReadThrough(archivedRef.current, chatId, maxId, messages));
    },
    [commit],
  );

  /**
  A read of the whole chat: unlike `applyRead`, there is no loaded window to
  count the unread messages in, because the backlog this clears was never read.
  The badge empties at once; the server's `read` update confirms the watermark.
  */
  const applyReadAll = useCallback(
    (chatId: PeerId, maxId: number): void => {
      commit(applyReadUpdate(mainRef.current, chatId, 0, maxId), applyReadUpdate(archivedRef.current, chatId, 0, maxId));
    },
    [commit],
  );

  const applyDeleted = useCallback(
    (chatId: PeerId, messageIds: readonly number[], removed: readonly MessageDto[], remaining: readonly MessageDto[]): void => {
      commit(
        applyDeletedMessages(mainRef.current, chatId, messageIds, removed, remaining),
        applyDeletedMessages(archivedRef.current, chatId, messageIds, removed, remaining),
      );
    },
    [commit],
  );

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
    [commit, onError, onNotice],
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
      const before = { main: mainRef.current, archived: archivedRef.current };
      commit(applyPinnedDialog(before.main, chatId, pinned), applyPinnedDialog(before.archived, chatId, pinned));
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
    [commit, onError, onNotice],
  );

  /**
  Mutes a chat, or unmutes it.

  Like the pin, the change is optimistic and a refused call puts the row's
  state back; the outcome is announced only once the bridge has answered.
  The row never moves: a mute changes the badge's colours, not the order.
  */
  const setMuted = useCallback(
    async (chatId: PeerId, muted: boolean): Promise<void> => {
      const current = ref.current.find((dialog) => dialog.chat.id === chatId);
      if (!current || current.muted === muted) return;
      commit(applyMutedDialog(mainRef.current, chatId, muted), applyMutedDialog(archivedRef.current, chatId, muted));
      try {
        await setMutedRpc(chatId, muted);
        onNotice(muted ? t('dialogs.chatMuted', 'Chat Muted') : t('dialogs.chatUnmuted', 'Chat Unmuted'));
      } catch (failure) {
        // Re-apply the inverse state to the current lists, so an unrelated
        // update folded during the call is not thrown away with the snapshot.
        commit(applyMutedDialog(mainRef.current, chatId, !muted), applyMutedDialog(archivedRef.current, chatId, !muted));
        onError(failure);
      }
    },
    [commit, onError, onNotice],
  );

  const find = useCallback((chatId: PeerId): DialogDto | undefined => {
    return ref.current.find((dialog) => dialog.chat.id === chatId);
  }, []);

  const drop = useCallback(
    (chatId: PeerId): void => {
      if (ref.current.every((dialog) => dialog.chat.id !== chatId)) return;
      const without = (dialogs: DialogDto[]): DialogDto[] => dialogs.filter((dialog) => dialog.chat.id !== chatId);
      commit(without(mainRef.current), without(archivedRef.current));
    },
    [commit],
  );

  const clear = useCallback((): void => {
    ready.current = false;
    commit([], []);
    setLoading(true);
    setArchiveLoading(false);
    setReceiving(false);
  }, [commit]);

  const all = useMemo(() => [...main, ...archived], [main, archived]);

  return {
    all,
    main,
    archived,
    loading,
    archiveLoading,
    receiving,
    find,
    hydrate,
    apply,
    load,
    loadArchive,
    clear,
    applyUpdate,
    applyRead,
    applyReadAll,
    applyDeleted,
    setArchived,
    setPinned,
    setMuted,
    drop,
  };
}
