import { useCallback, useMemo, useRef, useState } from 'react';
import { fetchArchivedDialogs, fetchDialogs } from './api';
import { useDialogCache } from './useDialogCache';
import { useDialogWrites } from './useDialogWrites';
import {
  applyDeletedMessages,
  applyEditedMessage,
  applyNewMessage,
  applyOutboxReadUpdate,
  applyReadThrough,
  applyReadUpdate,
  applyUserStatus,
} from './state';
import { applyAutoDeleteDialog } from './state/auto-delete';
import { applyDraftDialog } from './state/draft';
import { applyChatProfileDialog, applyMeDialog } from './state/chat-profile';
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
  Sets a chat's auto-delete timer, or clears it with `0`.
  */
  setAutoDelete: (chatId: PeerId, periodSeconds: number) => Promise<void>;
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
        case 'auto_delete': {
          commit(
            applyAutoDeleteDialog(current, update.chatId, update.periodSeconds),
            applyAutoDeleteDialog(currentArchive, update.chatId, update.periodSeconds),
          );
          return;
        }
        case 'draft': {
          const draft =
            update.text === null
              ? null
              : { chatId: update.chatId, text: update.text, replyToMsgId: update.replyToMsgId, date: update.date };
          commit(applyDraftDialog(current, update.chatId, draft), applyDraftDialog(currentArchive, update.chatId, draft));
          return;
        }
        case 'chat_profile': {
          // A title or photo change renames the row in place: the chat does
          // not move, and the archive holds it in exactly one list.
          commit(applyChatProfileDialog(current, update.chatId, update), applyChatProfileDialog(currentArchive, update.chatId, update));
          return;
        }
        case 'me': {
          // The account's own edit renames its Saved Messages row; every
          // other row's title is somebody else's to change.
          commit(applyMeDialog(current, update.me), applyMeDialog(currentArchive, update.me));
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

  // The writes live in `useDialogWrites`: this controller keeps the lists,
  // the cache and the folds, and the archive/pin/mute/auto-delete callbacks
  // are the only writes against them.
  const { setArchived, setPinned, setMuted, setAutoDelete } = useDialogWrites({ ref, mainRef, archivedRef, commit, onError, onNotice });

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
    setAutoDelete,
    drop,
  };
}
