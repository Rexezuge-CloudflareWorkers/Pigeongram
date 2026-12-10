import { useCallback, useRef, useState } from 'react';
import { ServiceError } from '@rexezuge/errors';
import { readHistory, resolveChat } from './api';
import { t } from './i18n';
import type { ChatPreview, SignedInNavigation, UseSignedInNavigationOptions } from './navigation-types';
import type { Route, RouteApplyOptions, SettingsSection } from './routes';
import { parentRoute, routeForChat, routeForPath } from './routes';
import type { ChatDto, DialogDto, MessageDto, PeerId, TopicDto } from './types';
import { useChatNavigation } from './useChatNavigation';
import { useLinkRouting } from './useLinkRouting';
import { usePreviewJoin } from './usePreviewJoin';
import { useMediaViewer } from './useMediaViewer';
import { useNativeBack } from './native-back';
import { useRouter } from './useRouter';

/**
The signed-in screen's navigation: the route the URL names, the archive as a
screen of its own, the media viewer's history layer, and the actions that
move the reader between chats — a chat-list click, a Telegram link, a
forward's origin, and a read receipt.

It composes the existing hooks (`useRouter`, `useChatNavigation`,
`useMediaViewer`) so the shell above it only wires the data plane and paints
the screen. The link and preview half is the reason a chat outside the
loaded list can be opened at all; a preview is memory-only, because Telegram
is the only source that can resolve it again.
*/

/**
One best-effort read receipt. A named topic's receipt rides its topic id and
always carries a watermark — the engine refuses the mark-everything form
from a topic view, so a topic receipt with no usable maxId is skipped
outright rather than sent to be refused. A plain receipt with no maxId
marks the whole chat, as before.
*/
function sendReadReceipt(chatId: PeerId, maxId: number | undefined, topicId: number | null): void {
  if (topicId !== null && topicId > 1 && (maxId === undefined || maxId <= 0)) return;
  void readHistory(chatId, maxId, topicId).catch(() => {
    // Read receipts are best-effort; the next open retries.
  });
}

export function useSignedInNavigation({
  dialogs,
  threads,
  comments,
  onArchiveContext,
  onError,
  onNotice,
  promptExternalLink,
}: UseSignedInNavigationOptions): SignedInNavigation {
  const { find: findDialog, applyRead, applyReadAll, load, loadArchive } = dialogs;
  const viewer = useMediaViewer({ thread: threads.thread, comments: comments.thread });
  /**
  The chats a search found outside the loaded list, as dialogs good enough
  for the thread to open. They are memory-only: the route they are on cannot
  survive a reload, because the list would have to be read to resolve them
  again, and Telegram is the only source for that.
  */
  const transientDialogs = useRef(new Map<PeerId, DialogDto>());
  /**
  The latest link or forward resolution. A slower answer must not take the
  reader away from a screen they moved to after the click.
  */
  const resolution = useRef(0);
  const resolveDialog = useCallback(
    (chatId: PeerId): DialogDto | undefined => findDialog(chatId) ?? transientDialogs.current.get(chatId),
    [findDialog],
  );
  /**
  The forum chat whose topics list the thread pane shows, set by the route
  application (`useChatNavigation` decides forum-list vs thread).
  */
  const [topicsChat, setTopicsChat] = useState<ChatDto | null>(null);
  /**
  What the topics list handed over per topic (display title, own read
  watermark), memory-only like the transients beside it. Keyed chat:topic.
  */
  const topicInfo = useRef(new Map<string, { title: string; lastReadInboxId: number }>());
  const topicInfoFor = useCallback(
    (chatId: PeerId, topicId: number): { title: string; lastReadInboxId: number } | undefined =>
      topicInfo.current.get(`${chatId}:${topicId}`),
    [],
  );
  const navigate = useChatNavigation({
    findDialog: resolveDialog,
    threads,
    comments,
    onTopicsView: setTopicsChat,
    topicInfo: topicInfoFor,
    isListed: (chatId) => findDialog(chatId) !== undefined,
  });

  /**
  The preview chat the thread is showing, if any. It sits outside the list,
  so it is shown only while its chat is the open one — a route away from it
  hides the mark without forgetting which chat was resolved.
  */
  const [preview, setPreview] = useState<ChatPreview | null>(null);
  const openChatId = threads.thread?.chat.id ?? null;
  const activePreview = preview !== null && preview.chatId === openChatId ? preview : null;
  /**
  The route the screen is on, as state so the shell re-renders when it moves
  (the thread and archive controllers cover the chat screens; settings is an
  overlay over them and changes nothing else). Initialised from the URL, so a
  deep link paints its screen before the boot read resolves.
  */
  const [activeRoute, setActiveRoute] = useState<Route>(() => routeForPath(location.pathname));

  /**
  The route drives the screen, and the archive is a screen of its own: the
  sidebar shows the archived chats while the route names it or while the open
  chat came from it. Settings leaves both alone: it layers over the screen the
  reader was on, so the sidebar and the thread behind it stay as they were.
  */
  const applyRoute = useCallback(
    (route: Route, options: RouteApplyOptions): Promise<void> => {
      resolution.current += 1;
      setActiveRoute(route);
      if (route.view !== 'settings') {
        const target = route.view === 'chat' || route.view === 'comments' ? resolveDialog(route.chatId) : null;
        onArchiveContext(route.view === 'archived' || target?.archived === true);
        // The archive is read when it is opened, not before: the main list is
        // the account's chats, and the archive is a screen the reader asks for.
        if (route.view === 'archived') void loadArchive();
      }
      return navigate(route, options);
    },
    [resolveDialog, loadArchive, navigate, onArchiveContext],
  );
  const canOpen = useCallback(
    (route: Route): boolean =>
      route.view === 'list' || route.view === 'archived' || route.view === 'settings' || resolveDialog(route.chatId) !== undefined,
    [resolveDialog],
  );
  const router = useRouter({
    onRoute: applyRoute,
    canOpen,
    onViewerEnter: viewer.reopen,
    onViewerLeave: viewer.close,
  });

  // The Android shell's back press is the in-app back button: the page decides
  // whether it moved, and only the chat list hands the press back to the shell.
  useNativeBack(router);

  const openViewer = useCallback(
    (source: 'thread' | 'comments', messageId: number): void => {
      viewer.open(source, messageId);
      router.openViewer();
    },
    [router, viewer],
  );

  const closeViewer = useCallback((): void => {
    viewer.close();
    router.closeViewer();
  }, [router, viewer]);

  /**
  Keeps a chat outside the loaded list addressable: the route, the thread and
  the read receipts all look a chat up in one place.
  */
  const registerTransient = useCallback(
    (chat: ChatDto): void => {
      if (findDialog(chat.id) === undefined) {
        transientDialogs.current.set(chat.id, {
          chat,
          lastMessage: null,
          unread: 0,
          readInboxMaxId: 0,
          readOutboxMaxId: 0,
          pinned: false,
          muted: false,
          draft: null,
          archived: false,
          autoDeletePeriodSeconds: null,
        });
      }
    },
    [findDialog],
  );

  const prepareInitialRoute = useCallback(
    async (route: Route): Promise<void> => {
      if (route.view !== 'chat' && route.view !== 'comments') return;
      if (resolveDialog(route.chatId) !== undefined) return;
      try {
        const result = await resolveChat({ chatId: route.chatId });
        if (result.member) registerTransient(result.chat);
      } catch (failure) {
        if (failure instanceof ServiceError && failure.status === 404) return;
        onError(failure);
      }
    },
    [onError, registerTransient, resolveDialog],
  );

  const openChat = useCallback(
    (chat: ChatDto, target?: { postId?: number; commentId?: number; topicId?: number }): void => {
      resolution.current += 1;
      // A chat-list click leaves a preview behind; opening the preview itself
      // keeps it (the caller sets it after this call).
      setPreview((current) => (current === null || current.chatId === chat.id ? current : null));
      const postId = target?.postId ?? null;
      router.navigateTo(
        routeForChat(chat.id, postId, target?.commentId, target?.topicId ?? null),
        postId === null ? undefined : { force: true },
      );
    },
    [router],
  );

  /**
  Opens a topic from the topics list: the row's title (General when Telegram
  left it blank) and its own read watermark ride along for the thread open,
  then the topic route takes over. Memory-only, like the transients.
  */
  const openTopic = useCallback(
    (chatId: PeerId, topic: TopicDto): void => {
      const title = topic.id === 1 && topic.title.trim() === '' ? t('topics.general', 'General') : topic.title;
      topicInfo.current.set(`${chatId}:${topic.id}`, { title, lastReadInboxId: topic.lastReadInboxId });
      router.navigateTo(routeForChat(chatId, null, undefined, topic.id));
    },
    [router],
  );

  /**
  The topic header's back: to this forum's topics list, the parent route of
  the topic route — pushed, so a deep-linked topic (seeded over the chat
  list) still lands on the list first.
  */
  const backToTopics = useCallback((): void => {
    router.navigateTo(parentRoute(router.route()));
  }, [router]);

  /**
  Opens a search hit at its message. The transient dialog is registered
  before the route applies, so `canOpen` and the thread's own lookup find it
  in the same tick.
  */
  const openSearchResult = useCallback(
    (chat: ChatDto, message: MessageDto): void => {
      registerTransient(chat);
      openChat(chat, { postId: message.id });
    },
    [openChat, registerTransient],
  );

  const { openForwardOrigin, handleTelegramLink, pendingLinkHrefs, openFoundChat, invite, joinInvite, dismissInvite } = useLinkRouting({
    dialogs: dialogs.all,
    resolutionRef: resolution,
    openChat,
    registerChat: registerTransient,
    setPreview,
    reload: load,
    onError,
    onNotice,
    promptExternalLink,
  });

  /**
  Opens the archive: the screen of the chats the account archived.
  
  A thread that is already open stays open: switching to the archive only
  changes the sidebar, the same way "Back To Chats" leaves an open archived
  chat in place. Without an open thread the archive is its own screen.
  */
  const openArchive = useCallback((): void => {
    if (openChatId !== null) {
      onArchiveContext(true);
      void loadArchive();
      return;
    }
    router.navigateTo({ view: 'archived' });
  }, [loadArchive, onArchiveContext, openChatId, router]);

  const leaveArchive = useCallback(
    (): void => (router.route().view === 'archived' ? router.back() : onArchiveContext(false)),
    [router, onArchiveContext],
  );

  /**
  Opens the settings screen over the current one: the thread and the sidebar
  stay mounted underneath, so stepping back returns to the same place.
  */
  const openSettings = useCallback((): void => {
    router.navigateTo({ view: 'settings', section: null });
  }, [router]);

  /**
  Moves between settings sections. The desktop rail replaces the entry (it is
  a tab switch, and leaving settings should stay one back press); the mobile
  index pushes, so back returns to the list of sections.
  */
  const openSettingsSection = useCallback(
    (section: SettingsSection, options?: { replace?: boolean }): void => {
      if (options?.replace === true) {
        router.replaceTo({ view: 'settings', section });
        return;
      }
      router.navigateTo({ view: 'settings', section });
    },
    [router],
  );

  const closeSettings = useCallback((): void => {
    router.back();
  }, [router]);

  const joinPreview = usePreviewJoin({
    activePreview,
    setPreview,
    threads,
    transientDialogs,
    load,
    onNotice,
    onError,
  });

  /**
  Persists what the user read, as reported by the thread's scroll position:
  the dialog's badge and watermark move immediately, the receipt is
  best-effort, and the server's own `read` update settles the exact count.
  
  A preview is not in the account's chat list and its messages were not sent
  to this account, so nothing is marked read there.
  */
  const markRead = useCallback(
    (chatId: PeerId, maxId: number): void => {
      if (activePreview?.chatId === chatId) return;
      const open = threads.thread && threads.thread.chat.id === chatId ? threads.thread : null;
      const boundary = open?.readInboxMaxId ?? findDialog(chatId)?.readInboxMaxId ?? 0;
      if (maxId <= boundary) return;
      threads.setReadWatermark(chatId, maxId);
      applyRead(chatId, maxId, open?.messages ?? []);
      sendReadReceipt(chatId, maxId, open?.topicId ?? null);
    },
    [activePreview, applyRead, findDialog, threads],
  );

  /**
  Marks the whole chat read: a chat-list action, or the thread's jump to the
  bottom. The unread backlog is not necessarily loaded, so the receipt is sent
  with no max id — the bridge marks everything to Telegram's own newest message
  — while the lists and the open thread move to the newest id the client knows.
  From a named topic thread the receipt instead carries that boundary and
  the topic: the mark-everything form must never fire from a topic view.
  */
  const markAllRead = useCallback(
    (chatId: PeerId): void => {
      if (activePreview?.chatId === chatId) return;
      const open = threads.thread && threads.thread.chat.id === chatId ? threads.thread : null;
      const dialog = findDialog(chatId);
      const current = Math.max(open?.readInboxMaxId ?? 0, dialog?.readInboxMaxId ?? 0);
      const newest = Math.max(open?.latestMessageId ?? 0, open?.messages.at(-1)?.id ?? 0, dialog?.lastMessage?.id ?? 0);
      if ((dialog?.unread ?? 0) === 0 && newest <= current) return;
      const boundary = Math.max(newest, current);
      threads.setReadWatermark(chatId, boundary);
      applyReadAll(chatId, boundary);
      const topicId = open?.topicId ?? null;
      sendReadReceipt(chatId, topicId !== null && topicId > 1 ? boundary : undefined, topicId);
    },
    [activePreview, applyReadAll, findDialog, threads],
  );

  return {
    router,
    prepareInitialRoute,
    canOpen,
    viewer,
    openViewer,
    closeViewer,
    openChat,
    topicsChat,
    openTopic,
    backToTopics,
    openSearchResult,
    openForwardOrigin,
    openFoundChat,
    openArchive,
    leaveArchive,
    settings: activeRoute.view === 'settings' ? { section: activeRoute.section } : null,
    openSettings,
    openSettingsSection,
    closeSettings,
    handleTelegramLink,
    pendingLinkHrefs,
    preview: activePreview,
    invite,
    joinInvite,
    dismissInvite,
    joinPreview,
    markRead,
    markAllRead,
  };
}
