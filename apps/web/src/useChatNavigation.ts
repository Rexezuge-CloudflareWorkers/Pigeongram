import { useCallback, useRef } from 'react';
import { t } from './i18n';
import type { Route, RouteApplyOptions } from './routes';
import type { ChatDto, DialogDto, PeerId } from './types';
import type { CommentsController, PrefetchedComments } from './comments-controller';
import type { OpenThreadResult, ThreadController } from './thread-controller';

/**
Applies a `Route` to the thread and comments controllers.

The router owns the URL and history; this hook owns what the screen shows.
Keeping the two apart lets the history half stay small and lets the reader
see the one non-obvious rule: a chat that is already open is reused, so
stepping back from comments does not re-fetch the window or jump the reader
back to the unread divider. A Telegram link asks for `force`, which keeps
its old "re-read around the linked post" behaviour.
*/

interface ChatNavigationOptions {
  /**
  The chat's dialog, in either list, or a transient one for a chat reached
  through search. A callback rather than the array because `boot` applies
  the URL immediately after the dialogs fetch resolves, before React has
  committed them; the route must find its chat in that same tick.
  */
  findDialog: (chatId: PeerId) => DialogDto | undefined;
  threads: ThreadController;
  comments: CommentsController;
  /**
  Reports whether the thread pane shows a forum's topics list (the chat) or
  a thread (null). The shell paints from it; this hook decides.
  */
  onTopicsView?: (chat: ChatDto | null) => void;
  /**
  The title and read watermark the topics list handed over for one topic,
  when the open came from there. A deep link has no entry.
  */
  topicInfo?: (chatId: PeerId, topicId: number) => { title: string; lastReadInboxId: number } | undefined;
  /**
  Whether the chat sits in the loaded list (not a transient preview or
  search hit). The topics list is only for listed forums: a previewed forum
  the account has not joined keeps its preview thread.
  */
  isListed?: (chatId: PeerId) => boolean;
}

export function useChatNavigation({
  findDialog,
  threads,
  comments,
  onTopicsView,
  topicInfo,
  isListed,
}: ChatNavigationOptions): (route: Route, options: RouteApplyOptions) => Promise<void> {
  // Every apply takes a ticket; a slower open that loses to a later back or
  // forward must not put its chat back on screen.
  const sequence = useRef(0);

  return useCallback(
    async (route: Route, options: RouteApplyOptions): Promise<void> => {
      if (route.view === 'settings') {
        // Settings layers over the current screen, so the thread behind it
        // stays mounted and loaded: stepping back returns to the same scroll
        // position without re-reading the window.
        return;
      }
      if (route.view === 'list' || route.view === 'archived') {
        // The archive is a screen of its own: it shows the archived chats, so
        // the open thread closes like it does for the chat list.
        sequence.current += 1;
        onTopicsView?.(null);
        comments.close();
        threads.close();
        return;
      }

      const ticket = ++sequence.current;
      const routeTopicId = route.view === 'chat' ? (route.topicId ?? null) : null;

      const dialog = findDialog(route.chatId);
      if (!dialog) {
        options.replaceTo({ view: 'list' });
        return;
      }

      // A forum chat opened without a topic shows its topics list in the
      // thread pane, not a thread: the plain chat window would mix every
      // topic's messages into one stream. A linked post still opens (the
      // post-jump redirect below names its topic once the read lands).
      if (
        route.view === 'chat' &&
        route.postId === null &&
        routeTopicId === null &&
        dialog.chat.isForum === true &&
        (isListed?.(route.chatId) ?? true)
      ) {
        onTopicsView?.(dialog.chat);
        comments.close();
        threads.close();
        return;
      }
      onTopicsView?.(null);

      const open = threads.thread;
      const loadedPost =
        route.postId !== null && open?.chat.id === route.chatId && open.messages.some((message) => message.id === route.postId);
      // A chat view reuses only the same topic's thread; the comments view
      // keeps whichever thread is open behind it (its route drops the topic).
      const topicMatches = route.view !== 'chat' || (open?.topicId ?? null) === routeTopicId;
      const reuse = !options.force && open?.chat.id === route.chatId && topicMatches && (route.postId === null || loadedPost);

      let page = reuse && open ? open.messages : null;
      let opened: OpenThreadResult | null = null;
      if (!reuse) {
        comments.close();
        const info = routeTopicId === null ? undefined : topicInfo?.(route.chatId, routeTopicId);
        // One read covers the window, the chat's slash commands and the
        // post's comments: the engine reads them at the same time, where
        // separate requests would queue behind each other.
        opened = await threads.open(dialog, {
          ...(route.postId !== null && { postId: route.postId }),
          ...(routeTopicId !== null && {
            topicId: routeTopicId,
            ...(info !== undefined && { topicTitle: info.title, topicReadInboxMaxId: info.lastReadInboxId }),
          }),
        });
        if (ticket !== sequence.current) return;
        page = opened.messages;
      }

      const post = page?.find((message) => message.id === route.postId) ?? null;
      if (route.view === 'chat') {
        // A linked post that the window could not produce (deleted, or a typo
        // in a shared URL) leaves the chat open without a dead post segment.
        if (route.postId !== null && post === null)
          options.replaceTo({ view: 'chat', chatId: route.chatId, postId: null, topicId: routeTopicId });
        // A plain post route into a forum lands in its topic once the read
        // names it (General, topic 1, stays as opened): replacing to the
        // topic route re-opens the window topic-filtered, so folds and the
        // cache key align. The topic route cannot re-trigger this.
        const anchorTopicId = post?.topicId ?? null;
        if (
          route.postId !== null &&
          post !== null &&
          routeTopicId === null &&
          dialog.chat.isForum === true &&
          anchorTopicId !== null &&
          anchorTopicId > 1
        ) {
          options.replaceTo({ view: 'chat', chatId: route.chatId, postId: route.postId, topicId: anchorTopicId });
          return;
        }
        comments.close();
        return;
      }

      if (post === null) {
        options.replaceTo({ view: 'chat', chatId: route.chatId, postId: null, topicId: null });
        return;
      }
      // The comments came with the window, so the screen does not ask for
      // them again; an already-open thread has no such read to hand over.
      const prefetched: PrefetchedComments | undefined =
        opened === null
          ? undefined
          : opened.comments === null
            ? { ok: false, error: opened.commentsError ?? t('errors.commentsRead', 'The Comments Could Not Be Read') }
            : { ok: true, result: opened.comments };
      await comments.open(dialog.chat, post, prefetched);
    },
    [comments, findDialog, isListed, onTopicsView, threads, topicInfo],
  );
}
