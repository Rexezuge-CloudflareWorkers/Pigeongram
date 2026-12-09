import { useTranslation } from 'react-i18next';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { useCallHost } from '../calls/host';
import { TelegramLinkProvider } from '../telegram-links';
import type { MeDto, MessageDto, PeerId } from '../types';
import { useComments } from '../useComments';
import { useDialogs } from '../useDialogs';
import { useForwarding } from '../useForwarding';
import { useShellChatDeletion } from '../useShellChatDeletion';
import { useShellChatLeaving } from '../useShellChatLeaving';
import { useMessageFolds } from '../useMessageFolds';
import { useShellOverlays } from '../useShellOverlays';
import { useShellBoot } from '../useShellBoot';
import { useShellUpdateHandler } from '../useShellUpdateHandler';
import { useShellLogout } from '../useShellLogout';
import { useSignedInNavigation } from '../useSignedInNavigation';
import { useThread } from '../useThread';
import { useExternalLinkPrompt } from '../useExternalLinkPrompt';
import { ArchiveBar } from './ArchiveBar';
import { ChatList } from './ChatList';
import { DeleteChatDialog } from './DeleteChatDialog';
import { ExternalLinkDialog } from './ExternalLinkDialog';
import { LeaveChatDialog } from './LeaveChatDialog';
import { MediaViewer } from './MediaViewer';
import { Presence } from './Presence';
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
  const { pruneDeleted, pruneChatDeleted, purge } = useShellCache();
  // Whether the sidebar is browsing the archive; a chat opened from it keeps the context.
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
    setMuted,
    drop: dropDialog,
    clear: clearDialogs,
  } = dialogs;

  const { onSent: handleSentFold, onEdited: handleEdited, onDeleted: handleDeleted } = useMessageFolds(applyUpdate, applyDeleted);
  // A first message can create a chat the list does not carry yet; the list
  // stays the truth, so only that case pays for a read.
  const handleSent = useCallback(
    (message: MessageDto): void => {
      handleSentFold(message);
      if (findDialog(message.chatId) === undefined) void loadDialogs();
    },
    [handleSentFold, findDialog, loadDialogs],
  );

  // A 404 thread read drops the row locally; the next list read is the truth.
  const handleUnavailable = useCallback(
    (chatId: PeerId): void => {
      dropDialog(chatId);
    },
    [dropDialog],
  );

  // Before the thread/comments controllers: both ask through it for a callback URL.
  const externalLink = useExternalLinkPrompt();

  const threads = useThread({
    onSent: handleSent,
    onEdited: handleEdited,
    onError,
    onNotice: notify,
    onDeleted: handleDeleted,
    onUnavailable: handleUnavailable,
    promptExternalLink: externalLink.prompt,
  });
  const forwarding = useForwarding(handleSent, threads.applyUpdate, notify);
  // Stable helpers, so the callbacks that depend on them keep their identity.
  const applyThreadUpdate = threads.applyUpdate;
  const closeThread = threads.close;
  const clearThreadPending = threads.clearPending;
  const bumpCommentCount = threads.bumpCommentCount;

  // A comment sent into a discussion group folds into the dialogs too; the
  // channel is the right target only for the first comment.
  const handleCommentSent = useCallback(
    (chatId: PeerId, postId: number, comment: MessageDto): void => {
      bumpCommentCount(chatId, postId);
      if (comment.chatId !== chatId) {
        applyUpdate({ type: 'new_message', message: comment }, null);
      }
    },
    [applyUpdate, bumpCommentCount],
  );

  const comments = useComments({ onCommentSent: handleCommentSent, onError, onNotice: notify, promptExternalLink: externalLink.prompt });
  const closeComments = comments.close;
  const clearCommentsPending = comments.clearPending;
  const applyCommentUpdate = comments.applyUpdate;

  const selectedRef = useRef<PeerId | null>(null);
  const selected = threads.thread?.chat ?? null;
  // The open chat's presence comes from the list, which the live updates keep current.
  const selectedPresence = selected ? (findDialog(selected.id)?.chat.presence ?? null) : null;
  // Whether the open chat sits in the archive (the header offers the move the other way).
  const selectedArchived = selected ? (findDialog(selected.id)?.archived ?? false) : false;
  const selectedMuted = selected ? (findDialog(selected.id)?.muted ?? false) : false;
  // The sidebar follows the reader's archive choice, not the open chat's.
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
    pendingLinkHrefs,
    preview,
    invite,
    joinInvite,
    dismissInvite,
    joinPreview,
    markRead,
    markAllRead,
  } = useSignedInNavigation({
    dialogs,
    threads,
    comments,
    onArchiveContext: setArchiveContext,
    onError,
    onNotice: notify,
    promptExternalLink: externalLink.prompt,
  });

  const leaving = useShellChatLeaving({
    selected,
    findDialog,
    drop: dropDialog,
    closeThread,
    replaceTo: router.replaceTo,
    notify,
    onError,
  });
  const deleting = useShellChatDeletion({
    selected,
    findDialog,
    drop: dropDialog,
    closeThread,
    replaceTo: router.replaceTo,
    notify,
    onError,
  });

  const selectedPreview = selected !== null && preview?.chatId === selected.id ? preview : null;

  // The search sheet and the new-message picker, and the actions that settle them.
  const overlays = useShellOverlays({ openSearchResult, openFoundChat });

  // The socket handler must always see the latest selection, so it is tracked in a layout effect.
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

  const handleUpdate = useShellUpdateHandler({
    applyCommentUpdate,
    applyThreadUpdate,
    applyUpdate,
    pruneDeleted,
    pruneChatDeleted,
    applyLeft: leaving.applyEcho,
    applyDeletedChat: deleting.applyEcho,
    selectedRef,
  });

  /**
  The calls own the updates socket: a call's signalling rides it, and a
  call arrives as an ordinary bridge event.
  */
  const findChat = useCallback((chatId: PeerId) => findDialog(chatId)?.chat ?? null, [findDialog]);
  const calls = useCallHost({ enabled: true, onUpdate: handleUpdate, onResync: loadDialogs, findChat, onError });
  const connected = calls.connected;

  const handleLogout = useShellLogout({
    closeThread,
    closeComments,
    clearThreadPending,
    clearCommentsPending,
    closeViewer,
    closeForwarding: forwarding.close,
    resetRouter,
    onArchiveContext: setArchiveContext,
    clearDialogs,
    purge,
    setMe,
    onError,
    onSignedOut,
  });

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
            onSetMuted={(chatId, muted) => void setMuted(chatId, muted)}
            onLeaveChat={leaving.requestFromList}
            onDeleteChat={deleting.requestFromList}
            emptyLabel={showArchive ? t('chats.noArchived', 'No Archived Chats.') : undefined}
          />
          <ReceivingBanner visible={dialogsReceiving} />
        </div>
      </aside>
      <TelegramLinkProvider
        handler={handleTelegramLink}
        pendingHrefs={pendingLinkHrefs}
        onHashtag={overlays.searchHashtag}
        onOpenForward={openForwardOrigin}
        onExternalLink={externalLink.prompt}
      >
        <ThreadPane
          threads={threads}
          comments={comments}
          selected={selected}
          presence={selectedPresence}
          archived={selectedArchived}
          preview={selectedPreview}
          onJoin={joinPreview}
          canArchive={selected !== null && findDialog(selected.id) !== undefined}
          muted={selectedMuted}
          canMute={selected !== null && findDialog(selected.id) !== undefined}
          onSetMuted={async (muted) => {
            if (!selected) return;
            await setMuted(selected.id, muted);
          }}
          canLeave={selected?.canLeave ?? false}
          onLeaveChat={leaving.requestFromThread}
          onDeleteChat={deleting.requestFromThread}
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
      <Presence visible={settings !== null}>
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
      </Presence>
      <ExternalLinkDialog url={externalLink.pendingUrl} onConfirm={externalLink.confirm} onCancel={externalLink.dismiss} />
      <DeleteChatDialog {...deleting.dialogProps} returnFocus={() => {}} />
      <LeaveChatDialog {...leaving.dialogProps} returnFocus={() => {}} />
      {calls.overlay}
      <Toasts error={error} notice={notice} onDismissError={onDismissError} onDismissNotice={clearNotice} />
    </div>
  );
}
