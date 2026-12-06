import { useTranslation } from 'react-i18next';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { logout } from '../api';
import { useCallHost } from '../calls/host';
import { TelegramLinkProvider } from '../telegram-links';
import type { MeDto, MessageDto, PeerId, UpdateEvent } from '../types';
import { useComments } from '../useComments';
import { useDialogs } from '../useDialogs';
import { useForwarding } from '../useForwarding';
import { useMessageFolds } from '../useMessageFolds';
import { useShellOverlays } from '../useShellOverlays';
import { useShellBoot } from '../useShellBoot';
import { useSignedInNavigation } from '../useSignedInNavigation';
import { useThread } from '../useThread';
import { useLeaveChat } from '../useLeaveChat';
import { ArchiveBar } from './ArchiveBar';
import { ChatList } from './ChatList';
import { MediaViewer } from './MediaViewer';
import { ReceivingBanner } from './ReceivingBanner';
import { ShellOverlays } from './ShellOverlays';
import { SidebarHeader } from './SidebarHeader';
import { SettingsScreen } from './SettingsScreen';
import { ThreadPane } from './ThreadPane';
import { Toasts } from './Toasts';
import type { SignedInShellProps } from './signed-in-shell-types';
import { useDropNotice } from './useDropNotice';
import { useExitAnimation } from './useExitAnimation';
import { useShellCache } from './useShellCache';
import { useTheme } from './useTheme';
import { useDynamicColor } from './useDynamicColor';

/**
The signed-in shell: the chat list and its archive, the thread and comments
panes, the media viewer, the forward picker, the call overlay and the account
menu — with the controllers that wire them together. `App` keeps the login
flow, the screen picker and the app-wide behaviors, and the shell's routing
lives in `useSignedInNavigation`; this keeps the account plane, so neither file
is one feature away from the god-file cap.
*/

export function SignedInShell({ initialMe, error, pwa, onError, onDismissError, onSignedOut }: SignedInShellProps) {
  const { t } = useTranslation();
  const [me, setMe] = useState<MeDto | null>(initialMe);
  const { notice, notify, clearNotice } = useDropNotice();
  const { theme, setTheme } = useTheme();
  const { seed, setSeed, contrast, setContrast } = useDynamicColor();
  const { pruneDeleted, purge } = useShellCache();
  /**
  Whether the sidebar is browsing the archive. The route owns the archive
  screen (`/archived`), and a chat opened from it keeps the context: the list
  is the chat's, so reading one of its chats does not leave it behind.
  */
  const [archiveContext, setArchiveContext] = useState(false);

  /**
  The chat list: the main chats and the archive, in one list. The controller
  owns both reads and the live updates, so every lookup of a chat — the
  router, the thread, the read receipts — finds it in the same place.
  */
  const dialogs = useDialogs({ onError, onNotice: notify, me });
  const {
    all: allDialogs,
    main: mainDialogs,
    archived: archivedDialogs,
    loading: dialogsLoading,
    archiveLoading,
    receiving: dialogsReceiving,
    find: findDialog,
    hydrate: hydrateDialogs,
    apply: applyDialogs,
    load: loadDialogs,
    loadArchive,
    applyUpdate,
    applyDeleted,
    setArchived,
    setPinned,
    drop: dropDialog,
    clear: clearDialogs,
  } = dialogs;

  const { onSent: handleSentFold, onEdited: handleEdited, onDeleted: handleDeleted } = useMessageFolds(applyUpdate, applyDeleted);
  /**
  A send that created a chat rather than continuing one: the new-message
  picker opens a transient thread for a chat the account has never messaged,
  and the list stays the truth about which chats exist. The first message is
  what makes the dialog, so the list is read once when it lands — a chat that
  was already there needs nothing, which keeps this off the ordinary send path.
  */
  const handleSent = useCallback(
    (message: MessageDto): void => {
      handleSentFold(message);
      if (findDialog(message.chatId) === undefined) void loadDialogs();
    },
    [handleSentFold, findDialog, loadDialogs],
  );

  /**
  A chat Telegram no longer offers to this account: its thread says so, and the
  row leaves the sidebar. Dropping it is local — the next list read is the
  truth, and a chat the account still holds comes back.
  */
  const handleUnavailable = useCallback(
    (chatId: PeerId): void => {
      dropDialog(chatId);
    },
    [dropDialog],
  );

  const threads = useThread({
    onSent: handleSent,
    onEdited: handleEdited,
    onError,
    onNotice: notify,
    onDeleted: handleDeleted,
    onUnavailable: handleUnavailable,
  });
  const forwarding = useForwarding(handleSent, threads.applyUpdate, notify);
  // Stable helpers, so the callbacks that depend on them keep their identity.
  const applyThreadUpdate = threads.applyUpdate;
  const closeThread = threads.close;
  const clearThreadPending = threads.clearPending;
  const bumpCommentCount = threads.bumpCommentCount;

  /**
  A comment the caller sent was accepted: bump the post's count in the open
  channel thread, and fold the comment into the dialogs when it landed in the
  discussion group. The channel is the right target only for the first comment
  (Telegram mirrors it into the group but the send response may describe it in
  the channel), so that case is left to the dialogs' own update.
  */
  const handleCommentSent = useCallback(
    (chatId: PeerId, postId: number, comment: MessageDto): void => {
      bumpCommentCount(chatId, postId);
      if (comment.chatId !== chatId) {
        applyUpdate({ type: 'new_message', message: comment }, null);
      }
    },
    [applyUpdate, bumpCommentCount],
  );

  const comments = useComments({ onCommentSent: handleCommentSent, onError, onNotice: notify });
  const closeComments = comments.close;
  const clearCommentsPending = comments.clearPending;
  const applyCommentUpdate = comments.applyUpdate;

  const selectedRef = useRef<PeerId | null>(null);
  const selected = threads.thread?.chat ?? null;
  // The open chat's presence comes from the list, which the live updates keep current.
  const selectedPresence = selected ? (findDialog(selected.id)?.chat.presence ?? null) : null;
  // Whether the open chat sits in the archive: the thread header offers the
  // move in the direction the chat is not in.
  const selectedArchived = selected ? (findDialog(selected.id)?.archived ?? false) : false;
  // What the sidebar lists: the archive exactly while the reader asked for it.
  // An archived chat being open does not make the archive show by itself, so
  // "Back To Chats" can leave the thread open and hand the sidebar back to the
  // chat list. Opening an archived chat sets the context (the route apply
  // does), and moving a chat in or out of the archive follows it.
  const showArchive = archiveContext;

  const {
    router: { boot: bootRouter, route: currentRoute, reset: resetRouter },
    router,
    canOpen,
    prepareInitialRoute,
    viewer,
    openViewer,
    closeViewer,
    openChat,
    openSearchResult,
    openForwardOrigin,
    openFoundChat,
    openArchive,
    leaveArchive,
    settings,
    openSettings,
    openSettingsSection,
    closeSettings,
    handleTelegramLink,
    preview,
    invite,
    joinInvite,
    dismissInvite,
    joinPreview,
    markRead,
    markAllRead,
  } = useSignedInNavigation({ dialogs, threads, comments, onArchiveContext: setArchiveContext, onError, onNotice: notify });

  const leaving = useLeaveChat({
    selectedId: selected?.id ?? null,
    drop: dropDialog,
    closeThread,
    replaceTo: router.replaceTo,
    notify,
    onError,
  });

  const selectedPreview = selected !== null && preview?.chatId === selected.id ? preview : null;

  // The search sheet and the new-message picker, and the actions that settle them.
  const overlays = useShellOverlays({ openSearchResult, openFoundChat });

  // The socket handler is created once (when the socket attaches) but must
  // always see the latest selection. A layout effect runs with the commit, so
  // no socket event can observe the previous chat after a switch.
  useLayoutEffect(() => {
    selectedRef.current = selected?.id ?? null;
  }, [selected]);

  // ---- signed-in data: dialogs, live updates, thread ----------------------

  useShellBoot({
    initialMe,
    setMe,
    hydrateDialogs,
    applyDialogs,
    loadDialogs,
    loadArchive,
    canOpen,
    findDialog,
    bootRouter,
    currentRoute,
    prepareInitialRoute,
    replaceTo: router.replaceTo,
    onArchiveContext: setArchiveContext,
  });

  const handleUpdate = useCallback(
    (update: UpdateEvent): void => {
      // A membership loss removes the chat itself, so it owns the event: the
      // row goes and an open thread retreats to the list in every tab.
      if (update.type === 'left') {
        leaving.applyLeft(update.chatId);
        return;
      }
      // The comments screen and the open thread listen to the same stream:
      // each folds in what belongs to it and lets everything else pass.
      applyCommentUpdate(update);
      applyThreadUpdate(update);
      applyUpdate(update, selectedRef.current);
      pruneDeleted(update);
    },
    [applyCommentUpdate, applyThreadUpdate, applyUpdate, leaving.applyLeft, pruneDeleted],
  );

  /**
  The calls own the updates socket: a call's signalling rides it, and a
  call arrives as an ordinary bridge event.
  */
  const findChat = useCallback((chatId: PeerId) => findDialog(chatId)?.chat ?? null, [findDialog]);
  const calls = useCallHost({ enabled: true, onUpdate: handleUpdate, onResync: loadDialogs, findChat, onError });
  const connected = calls.connected;

  const handleLogout = useCallback(async (): Promise<void> => {
    try {
      await logout();
    } catch (failure) {
      onError(failure);
    }
    closeThread();
    closeComments();
    clearThreadPending();
    clearCommentsPending();
    closeViewer();
    forwarding.close();
    resetRouter();
    setArchiveContext(false);
    clearDialogs();
    purge();
    setMe(null);
    onSignedOut();
  }, [
    clearCommentsPending,
    purge,
    clearThreadPending,
    closeComments,
    closeThread,
    closeViewer,
    clearDialogs,
    forwarding.close,
    onError,
    onSignedOut,
    resetRouter,
  ]);

  const viewerExit = useExitAnimation(viewer.viewer !== null, 240);

  return (
    <div className={`app${selected ? ' thread-open' : ''}`} data-theme={theme}>
      <aside className="sidebar">
        <SidebarHeader
          me={me}
          connected={connected}
          pwa={pwa}
          onSignOut={handleLogout}
          onOpenArchive={openArchive}
          onOpenSettings={openSettings}
          onNewChat={overlays.openNewChat}
          onSearch={overlays.openGlobalSearch}
        />
        {showArchive ? <ArchiveBar count={archivedDialogs.length} onBack={leaveArchive} /> : null}
        <div className="relative flex min-h-0 flex-1 flex-col">
          <ChatList
            dialogs={showArchive ? archivedDialogs : mainDialogs}
            activeChatId={selected?.id ?? null}
            loading={showArchive ? archiveLoading : dialogsLoading}
            pending={threads.pending}
            onSelect={openChat}
            onMarkRead={markAllRead}
            onSetPinned={(chatId, pinned) => void setPinned(chatId, pinned)}
            emptyLabel={showArchive ? t('chats.noArchived', 'No Archived Chats.') : undefined}
          />
          <ReceivingBanner visible={dialogsReceiving} />
        </div>
      </aside>
      <TelegramLinkProvider handler={handleTelegramLink} onHashtag={overlays.searchHashtag} onOpenForward={openForwardOrigin}>
        <ThreadPane
          threads={threads}
          comments={comments}
          selected={selected}
          presence={selectedPresence}
          archived={selectedArchived}
          preview={selectedPreview}
          onJoin={joinPreview}
          canArchive={selected !== null && findDialog(selected.id) !== undefined}
          canLeave={selected?.canLeave ?? false}
          onLeaveChat={async () => {
            if (selected) await leaving.leave(selected.id, selected.kind);
          }}
          onSetArchived={async (archived) => {
            if (!selected) return;
            await setArchived(selected.id, archived);
            // The move is optimistic, so a refused one has already rolled
            // back: follow the folder the chat actually landed in.
            setArchiveContext(findDialog(selected.id)?.archived ?? false);
          }}
          onBack={router.back}
          calls={calls}
          onSearch={() => overlays.openThreadSearch(selected)}
          onForward={forwarding.open}
          onOpenMedia={openViewer}
          onReadThrough={markRead}
          onMarkAllRead={markAllRead}
          onOpenComments={(message) => {
            if (selected) router.navigateTo({ view: 'comments', chatId: selected.id, postId: message.id });
          }}
          onOpenPost={(messageId) => {
            if (selected) openChat(selected, { postId: messageId });
          }}
        />
        {viewerExit.mounted && viewer.viewer ? (
          <MediaViewer
            messages={viewer.viewer.messages}
            initialMessageId={viewer.viewer.initialMessageId}
            exiting={viewerExit.exiting}
            onClose={closeViewer}
          />
        ) : null}
      </TelegramLinkProvider>
      <ShellOverlays
        chat={selected}
        dialogs={allDialogs}
        forwardTarget={forwarding.target}
        onForward={forwarding.forward}
        onCloseForward={forwarding.close}
        search={overlays.search}
        onOpenResult={overlays.openSearchResult}
        onCloseSearch={overlays.closeSearch}
        newChat={overlays.newChat}
        onSelectNewChat={overlays.selectNewChat}
        onCloseNewChat={overlays.closeNewChat}
        invite={invite}
        onJoinInvite={joinInvite}
        onCloseInvite={dismissInvite}
      />
      {/*
        Settings layers over the shell: the chat list and the thread behind it
        stay mounted (and loaded) while it is up.
      */}
      {settings === null ? null : (
        <SettingsScreen
          section={settings.section}
          theme={theme}
          onSetTheme={setTheme}
          seed={seed}
          onSetSeed={setSeed}
          contrast={contrast}
          onSetContrast={setContrast}
          onOpenSection={openSettingsSection}
          onClose={closeSettings}
          onError={(message) => onError(message)}
          onNotice={notify}
        />
      )}
      {calls.overlay}
      <Toasts error={error} notice={notice} onDismissError={onDismissError} onDismissNotice={clearNotice} />
    </div>
  );
}
