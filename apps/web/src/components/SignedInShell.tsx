import { useTranslation } from 'react-i18next';
import { useLayoutEffect, useRef, useState } from 'react';
import { useShellCalls } from '../useShellCalls';
import { TelegramLinkProvider } from '../telegram-links';
import type { MeDto, PeerId } from '../types';
import { useComments } from '../useComments';
import { useDialogs } from '../useDialogs';
import { useForwarding } from '../useForwarding';
import { useShellChatActions } from '../useShellChatActions';
import { useMessageFolds } from '../useMessageFolds';
import { useShellOverlays } from '../useShellOverlays';
import { useShellBoot } from '../useShellBoot';
import { useShellUpdateHandler } from '../useShellUpdateHandler';
import { useTypingIndicators } from '../useTypingIndicators';
import { useShellLogout } from '../useShellLogout';
import { useShellStories } from '../useShellStories';
import { useShellCommentSent, useShellSentHandlers } from '../useShellSentHandlers';
import { useSignedInNavigation } from '../useSignedInNavigation';
import { useThread } from '../useThread';
import { selectedDialogState } from '../selected-dialog';
import { useExternalLinkPrompt } from '../useExternalLinkPrompt';
import { useNativeShellHost } from '../native-host';
import { ArchiveBar } from './ArchiveBar';
import { ChatList } from './ChatList';
import { StoriesTray } from './StoriesTray';
import { ReceivingBanner } from './ReceivingBanner';
import { ShellDialogs } from './ShellDialogs';
import { ShellOverlays } from './ShellOverlays';
import { SidebarHeader } from './SidebarHeader';
import { ShellSettings } from './ShellSettings';
import { ThreadPane } from './ThreadPane';
import { Toasts } from './Toasts';
import type { SignedInShellProps } from './signed-in-shell-types';
import { useDropNotice } from './useDropNotice';
import { ShellViewer } from './ShellViewer';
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
  const [memberChange, setMemberChange] = useState<{ chatId: PeerId; seq: number } | null>(null);
  const [topicChange, setTopicChange] = useState<{ chatId: PeerId; seq: number } | null>(null);
  const { notice, notify, clearNotice } = useDropNotice();
  const { theme, setTheme } = useTheme();
  const { seed, setSeed, contrast, setContrast } = useDynamicColor(theme);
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
    setUnreadMarked,
    setAutoDelete,
    setBlocked,
    drop: dropDialog,
    clear: clearDialogs,
  } = dialogs;

  const { onSent: handleSentFold, onEdited: handleEdited, onDeleted: handleDeleted } = useMessageFolds(applyUpdate, applyDeleted);
  const { handleSent, handleUnavailable } = useShellSentHandlers({
    onSentFold: handleSentFold,
    findDialog,
    loadDialogs,
    dropDialog,
  });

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

  const handleCommentSent = useShellCommentSent({ applyUpdate, bumpCommentCount });

  const comments = useComments({ onCommentSent: handleCommentSent, onError, onNotice: notify, promptExternalLink: externalLink.prompt });
  const closeComments = comments.close;
  const clearCommentsPending = comments.clearPending;
  const applyCommentUpdate = comments.applyUpdate;

  const selectedRef = useRef<PeerId | null>(null);
  const selected = threads.thread?.chat ?? null;
  // The open chat's list state (presence, archive, mute) comes from the list, which the live updates keep current.
  const selectedDialog = selectedDialogState(selected, findDialog);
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
    topicsChat,
    openTopic,
    backToTopics,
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

  const { leaving, blocking, muting, deleting } = useShellChatActions({
    selected,
    findDialog,
    drop: dropDialog,
    closeThread,
    replaceTo: router.replaceTo,
    notify,
    onError,
    setBlocked,
    setMuted,
  });

  // The search sheet and the new-message picker, and the actions that settle them.
  const overlays = useShellOverlays({ openSearchResult, openFoundChat });

  // The socket handler must always see the latest selection, so it is tracked in a layout effect.
  useLayoutEffect(() => {
    selectedRef.current = selected?.id ?? null;
  }, [selected]);

  // ---- signed-in data: dialogs, live updates, thread ----------------------

  const drafts = useShellBoot({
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

  const native = useNativeShellHost({ theme, seed, drafts, openFoundChat });
  const selectedPreview = selected !== null && preview?.chatId === selected.id ? preview : null;
  const typing = useTypingIndicators();
  const stories = useShellStories();
  const handleUpdate = useShellUpdateHandler({
    applyCommentUpdate,
    applyThreadUpdate,
    applyUpdate,
    pruneDeleted,
    pruneChatDeleted,
    applyLeft: leaving.applyEcho,
    applyDeletedChat: deleting.applyEcho,
    drafts,
    typing,
    applyMe: (next) => setMe(next),
    applyChatMember: (update) => setMemberChange((previous) => ({ chatId: update.chatId, seq: (previous?.seq ?? 0) + 1 })),
    applyTopicChange: (chatId) => setTopicChange((previous) => ({ chatId, seq: (previous?.seq ?? 0) + 1 })),
    selectedRef,
  });

  const calls = useShellCalls({ handleUpdate, loadDialogs, refreshStories: stories.refresh, findDialog, onError });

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
    clearDrafts: drafts.clear,
    purge,
    setMe,
    onError,
    onSignedOut,
  });

  return (
    <div className={`app${selected || topicsChat ? ' thread-open' : ''}`} data-theme={theme}>
      <aside className="sidebar">
        <SidebarHeader
          me={me}
          connected={calls.connected}
          pwa={pwa}
          onSignOut={handleLogout}
          onOpenArchive={openArchive}
          onOpenSettings={openSettings}
          onNewChat={overlays.openNewChat}
          onSearch={overlays.openGlobalSearch}
        />
        {showArchive ? <ArchiveBar count={archivedDialogs.length} onBack={leaveArchive} /> : null}
        <StoriesTray peers={stories.peers} onOpen={(peer) => stories.setOpeningStory({ peer })} />
        <div className="relative flex min-h-0 flex-1 flex-col">
          <ChatList
            dialogs={showArchive ? archivedDialogs : mainDialogs}
            activeChatId={selected?.id ?? topicsChat?.id ?? null}
            loading={showArchive ? archiveLoading : dialogsLoading}
            pending={threads.pending}
            typingFor={typing.forChat}
            onSelect={openChat}
            onMarkRead={markAllRead}
            onSetUnreadMarked={(chatId, marked) => void setUnreadMarked(chatId, marked)}
            onSetPinned={(chatId, pinned) => void setPinned(chatId, pinned)}
            onRequestMute={muting.requestFromList}
            onLeaveChat={leaving.requestFromList}
            onRequestBlock={blocking.requestFromList}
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
        onOpenStory={stories.openStory}
      >
        <ThreadPane
          threads={threads}
          comments={comments}
          topicsChat={topicsChat}
          topicsChange={topicChange}
          onOpenTopic={openTopic}
          onBackToTopics={backToTopics}
          drafts={drafts}
          selectedDialogDraft={selected ? (findDialog(selected.id)?.draft ?? null) : null}
          selected={selected}
          typing={
            selected ? typing.forChat(selected.id, threads.thread?.chat.id === selected.id ? (threads.thread.topicId ?? null) : null) : null
          }
          presence={selectedDialog.presence}
          archived={selectedDialog.archived}
          preview={selectedPreview}
          onJoin={joinPreview}
          canArchive={selectedDialog.inList}
          muted={selectedDialog.muted}
          canMute={selectedDialog.inList}
          onRequestMute={muting.requestFromThread}
          unreadMarked={selectedDialog.unreadMarked}
          onSetUnreadMarked={
            selectedDialog.inList && selected
              ? (marked) => {
                  void setUnreadMarked(selected.id, marked);
                }
              : undefined
          }
          autoDeletePeriodSeconds={selectedDialog.autoDeletePeriodSeconds}
          canSetAutoDelete={selectedDialog.canSetAutoDelete}
          onSetAutoDelete={async (periodSeconds) => {
            if (selected) await setAutoDelete(selected.id, periodSeconds);
          }}
          onError={onError}
          blocked={selectedDialog.blocked}
          canBlock={selectedDialog.canBlock}
          onRequestBlock={blocking.requestFromThread}
          canLeave={selected?.canLeave ?? false}
          onLeaveChat={leaving.requestFromThread}
          onOpenChat={openFoundChat}
          selfId={me?.id ?? null}
          memberChange={memberChange}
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
          onSearch={() => overlays.openThreadSearch(selected, threads.thread?.topicId ?? null)}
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
        <ShellViewer viewer={viewer.viewer} onClose={closeViewer} />
      </TelegramLinkProvider>
      <ShellOverlays
        chat={selected}
        topicId={threads.thread?.topicId ?? null}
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
        stories={stories}
        share={native.share}
      />
      <ShellSettings
        open={settings !== null}
        section={settings?.section ?? null}
        me={me}
        onMeChange={(next) => setMe(next)}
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
      <ShellDialogs blocking={blocking} muting={muting} leaving={leaving} deleting={deleting} externalLink={externalLink} />
      {calls.overlay}
      <Toasts error={error} notice={notice} onDismissError={onDismissError} onDismissNotice={clearNotice} />
    </div>
  );
}
