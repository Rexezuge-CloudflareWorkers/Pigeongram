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
import { applyBlockedDialog } from './state/blocked';
import { applyDraftDialog } from './state/draft';
import { applyChatProfileDialog, applyMeDialog } from './state/chat-profile';
import { applyMutedDialog } from './state/muted';
import { applyPinnedDialog } from './state/pinned';
import { applyUnreadMarkedDialog } from './state/unread-marked';
import type { DialogDto, MeDto, MessageDto, PeerId, UpdateEvent } from './types';
import type { DialogsController } from './dialogs-controller';

export type { DialogsController } from './dialogs-controller';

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
          commit(
            applyMutedDialog(current, update.chatId, update.muted, update.muteUntil),
            applyMutedDialog(currentArchive, update.chatId, update.muted, update.muteUntil),
          );
          return;
        }
        case 'unread_marked': {
          commit(
            applyUnreadMarkedDialog(current, update.chatId, update.marked),
            applyUnreadMarkedDialog(currentArchive, update.chatId, update.marked),
          );
          return;
        }
        case 'blocked': {
          commit(
            applyBlockedDialog(current, update.chatId, update.blocked),
            applyBlockedDialog(currentArchive, update.chatId, update.blocked),
          );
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
          // A named topic's draft folds into that topic's composer (the
          // drafts map), never into the chat-level row preview; a plain or
          // General draft is the row's own.
          if (update.topicId !== undefined && update.topicId !== null && update.topicId > 1) return;
          const draft =
            update.text === null
              ? null
              : {
                  chatId: update.chatId,
                  text: update.text,
                  replyToMsgId: update.replyToMsgId,
                  topicId: update.topicId ?? null,
                  date: update.date,
                };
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
  // the cache and the folds, and the archive/pin/mute/unread-mark/auto-delete/block
  // callbacks are the only writes against them.
  const { setArchived, setPinned, setMuted, setUnreadMarked, setAutoDelete, setBlocked } = useDialogWrites({
    ref,
    mainRef,
    archivedRef,
    commit,
    onError,
    onNotice,
  });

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
    setUnreadMarked,
    setAutoDelete,
    setBlocked,
    drop,
  };
}
