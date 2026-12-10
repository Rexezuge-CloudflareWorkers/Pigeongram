import type { DialogDto, MessageDto, PeerId, UpdateEvent } from './types';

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
  Mutes a chat's notifications — permanently, or until `muteUntil` (unix
  seconds) when one is named — or unmutes them.
  */
  setMuted: (chatId: PeerId, muted: boolean, muteUntil?: number) => Promise<void>;
  /**
  Marks a chat as unread, or clears the manual mark.
  */
  setUnreadMarked: (chatId: PeerId, marked: boolean) => Promise<void>;
  /**
  Sets a chat's auto-delete timer, or clears it with `0`.
  */
  setAutoDelete: (chatId: PeerId, periodSeconds: number) => Promise<void>;
  /**
  Blocks a chat's peer, or unblocks them.
  */
  setBlocked: (chatId: PeerId, blocked: boolean) => Promise<void>;
  /**
  Drops a chat from both lists without asking the server.
  *
  This is what a chat Telegram no longer offers to this account looks like:
  the engine answered `not_found` for its window, so the row goes. The next
  list read is the truth — a chat the account still holds comes back.
  */
  drop: (chatId: PeerId) => void;
}
