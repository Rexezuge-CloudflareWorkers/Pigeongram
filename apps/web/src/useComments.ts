import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchComments, readHistory } from './api';
import { dropComments, isCacheAvailable, readComments, writeComments } from './cache';
import type { CommentsSnapshot } from './cache';
import { failureText } from './failure';
import { useLatestLayout } from './useLatest';
import type { CommentsController, PostKey, PrefetchedComments } from './comments-controller';
import { activeReplyKeyboard, foldKeyboardSeed } from './reply-keyboard';
import { applyCommentDeleted, applyCommentRestored, mergeMessages, replaceRange, updateCommentsThread } from './state';
import type { CommentsThread } from './state';
import type { ChatDto, GetCommentsResult, MessageDto, MessageReplyKeyboardButtonDto, PeerId } from './types';
import { useCommentsPoll } from './useCommentsPoll';
import { useCommentsSend } from './useCommentsSend';
import { useCommentsUpdates } from './useCommentsUpdates';
import { useMessageButtons } from './useMessageButtons';
import { useMessageDelete } from './useMessageDelete';

/**
The comments screen's controller: the open channel-post thread with its loaded
window and cursor, the reads and pages, and the two halves that act on it —
`useCommentsSend` owns the sends and reactions, `useCommentsUpdates` folds the
live updates in. A hook rather than state inside `App` so both stay readable
(and under the god-file cap) and the comments flow can be understood on its
own.
*/

/**
Comments page size; mirrors the thread's history window.
*/
const COMMENTS_LIMIT = 50;

/**
The pagination cursor of a `getComments` result, when older comments remain.
*/
function commentsCursor(result: GetCommentsResult): { id: number; date: number } | null {
  if (result.nextOffsetId === undefined || result.nextOffsetDate === undefined) return null;
  return { id: result.nextOffsetId, date: result.nextOffsetDate };
}

interface UseCommentsOptions {
  /**
  A comment the caller sent was accepted: bump the channel post's count in the
  open channel thread, and fold the comment into the dialogs when it landed in
  the discussion group.
  */
  onCommentSent: (chatId: PeerId, postId: number, comment: MessageDto) => void;
  /**
  Reports a background failure (a reaction that had to roll back) to the
  global toast.
  */
  onError: (error: unknown) => void;
  /**
  Shows an informational message (a bot's callback answer, a clipboard
  confirmation) in the global notice toast.
  */
  onNotice: (text: string) => void;
  /**
  Claims a bot callback answer's external URL for the confirmation dialog
  the shell paints, instead of opening it from the answer.
  */
  promptExternalLink?: (url: string) => boolean;
}

export function useComments({ onCommentSent, onError, onNotice, promptExternalLink }: UseCommentsOptions): CommentsController {
  const [thread, setThread] = useState<CommentsThread | null>(null);
  const [keyboardSeed, setKeyboardSeed] = useState<MessageDto | null>(null);
  const [dismissedKeyboardId, setDismissedKeyboardId] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Which read failed last, so the inline error's retry re-runs it: the open
  // (with its prefetched outcome) or the older page. Cleared with the screen.
  const failedRead = useRef<(() => Promise<void>) | null>(null);

  // The socket handler is created once (when the socket attaches) but must
  // always see the latest thread; a layout effect runs with the commit, so no
  // event can observe a thread the state no longer describes.
  const threadRef = useLatestLayout(thread);
  // A page in flight, tracked outside React state so a scroll event and the
  // button cannot both start one before the disabled state paints.
  const loadingOlderRef = useRef(false);

  const { applyPoll, refreshPoll, votingIds, vote } = useCommentsPoll(threadRef, setThread, onError);
  const { pressingIds: pressingButtonIds, press: pressButton } = useMessageButtons(onNotice, onError, promptExternalLink);

  // The discussion group shows the newest reply keyboard a message carried —
  // even one the loaded window cannot show yet, which the seed stands in for —
  // and a dismissed one-time keyboard stays hidden until a newer message
  // replaces it.
  const replyKeyboard = useMemo(() => {
    const active = activeReplyKeyboard(thread?.comments ?? [], keyboardSeed);
    return active !== null && active.messageId === dismissedKeyboardId ? null : active;
  }, [thread?.comments, keyboardSeed, dismissedKeyboardId]);

  /**
  Advances the reply-keyboard seed with a message from a read or an update.
  */
  const applyKeyboard = useCallback((message: MessageDto, edited = false): void => {
    setKeyboardSeed((current) => foldKeyboardSeed(current, message, edited));
  }, []);

  /**
  Folds a read of the thread into the open window and reports the read to
  Telegram. An already-loaded older-pages cursor stays put: a refresh can
  only make the window newer, and rewinding it would re-fetch pages the view
  already holds.
  */
  /**
  Paints a stored comment window without sending a read receipt. A cached
  paint is not the reader being in the discussion group.
  */
  const paintComments = useCallback((post: PostKey, snapshot: CommentsSnapshot): void => {
    setThread((current) =>
      updateCommentsThread(current, post, (open) => ({
        ...open,
        comments: mergeMessages(open.comments, snapshot.comments),
        count: snapshot.count,
        discussionChatId: snapshot.discussionChatId,
        discussionMessageId: snapshot.discussionMessageId,
        botCommands: snapshot.commands ?? [],
        nextOffset: open.nextOffset ?? snapshot.nextOffset,
      })),
    );
  }, []);

  const applyComments = useCallback((post: PostKey, result: GetCommentsResult): void => {
    if (isCacheAvailable()) {
      void writeComments({
        chatId: post.chatId,
        postId: post.messageId,
        comments: result.comments,
        count: result.count,
        nextOffset: commentsCursor(result),
        discussionChatId: result.discussionChatId,
        discussionMessageId: result.discussionMessageId,
        commands: result.commands ?? [],
      }).catch(() => {
        // A failed write costs the faster paint, not the screen.
      });
    }
    setKeyboardSeed((current) => result.comments.reduce<MessageDto | null>((seed, message) => foldKeyboardSeed(seed, message), current));
    const fresh = [...result.comments].sort((left, right) => left.id - right.id);
    const oldest = fresh[0]?.id;
    const newest = fresh.at(-1)?.id;
    setThread((current) =>
      updateCommentsThread(current, post, (open) => ({
        ...open,
        comments:
          oldest === undefined || newest === undefined
            ? mergeMessages(open.comments, result.comments)
            : replaceRange(open.comments, fresh, oldest, newest),
        count: result.count,
        discussionChatId: result.discussionChatId,
        discussionMessageId: result.discussionMessageId,
        botCommands: result.commands ?? [],
        nextOffset: open.nextOffset ?? commentsCursor(result),
      })),
    );
    if (result.discussionChatId !== null) {
      // Reading the thread is reading the group; the badge may cover other
      // threads, so the dialog row is left alone and the server pushes a read
      // update when it agrees.
      void readHistory(result.discussionChatId).catch(() => {
        // Read receipts are best-effort; the next open retries.
      });
    }
  }, []);

  const refresh = useCallback(
    async (post: PostKey): Promise<void> => {
      applyComments(post, await fetchComments(post.chatId, post.messageId, { limit: COMMENTS_LIMIT }));
    },
    [applyComments],
  );

  const openRef = useRef<CommentsController['open'] | null>(null);

  const open = useCallback(
    async (chat: ChatDto, message: MessageDto, prefetched?: PrefetchedComments): Promise<void> => {
      const count = message.comments?.count ?? 0;
      // A fresh open re-reads the thread, so the previous post's keyboard —
      // and a dismissal of it — must not survive into the next one.
      setKeyboardSeed(null);
      setDismissedKeyboardId(null);
      // Reopening the same post keeps the loaded window and its cursor and
      // just re-reads it; another post starts from scratch.
      setThread((current) =>
        current && current.chat.id === chat.id && current.post.id === message.id
          ? { ...current, post: message, count }
          : {
              chat,
              post: message,
              discussionChatId: null,
              discussionMessageId: null,
              botCommands: [],
              comments: [],
              count,
              nextOffset: null,
              newMessageIds: new Set(),
            },
      );
      setError(null);
      failedRead.current = null;
      setLoading(true);
      try {
        const post = { chatId: chat.id, messageId: message.id };
        if (prefetched === undefined) {
          if (isCacheAvailable()) {
            try {
              const stored = await readComments(post.chatId, post.messageId);
              if (stored !== null) paintComments(post, stored);
            } catch {
              // A cache miss leaves the empty window and the bridge read stands.
            }
          }
          await refresh(post);
        } else if (prefetched.ok) {
          applyComments(post, prefetched.result);
        } else {
          // A prefetched refusal painted nothing but the post: the inline
          // error carries it, and its retry re-runs the open without the
          // prefetched outcome. Comments a cache paint already supplied are
          // the window's truth, so a refusal over them is the toast instead.
          const openThread = threadRef.current;
          if (openThread !== null && openThread.comments.length > 0) {
            onError(prefetched.error);
          } else {
            setError(prefetched.error);
            failedRead.current = () => openRef.current?.(chat, message) ?? Promise.resolve();
          }
        }
      } catch (failure) {
        const openThread = threadRef.current;
        if (openThread !== null && openThread.comments.length > 0) {
          onError(failure);
        } else {
          setError(failureText(failure));
          failedRead.current = () => openRef.current?.(chat, message) ?? Promise.resolve();
        }
      } finally {
        setLoading(false);
      }
    },
    [applyComments, paintComments, refresh, onError, threadRef],
  );
  useEffect(() => {
    openRef.current = open;
  }, [open]);

  const close = useCallback((): void => {
    setThread(null);
    setKeyboardSeed(null);
    setDismissedKeyboardId(null);
    setError(null);
    failedRead.current = null;
  }, []);

  const retry = useCallback(async (): Promise<void> => {
    const rerun = failedRead.current;
    if (rerun === null) return;
    failedRead.current = null;
    await rerun();
  }, []);

  const loadOlder = useCallback(async (): Promise<void> => {
    const open = threadRef.current;
    const oldest = open?.nextOffset;
    if (!open || !oldest || loadingOlderRef.current) return;
    const post = { chatId: open.chat.id, messageId: open.post.id };
    loadingOlderRef.current = true;
    setLoadingOlder(true);
    setError(null);
    failedRead.current = null;
    try {
      const result = await fetchComments(post.chatId, post.messageId, {
        limit: COMMENTS_LIMIT,
        offsetId: oldest.id,
        offsetDate: oldest.date,
      });
      if (isCacheAvailable()) {
        void writeComments({
          chatId: post.chatId,
          postId: post.messageId,
          comments: mergeMessages(open.comments, result.comments),
          count: result.count,
          nextOffset: commentsCursor(result),
          discussionChatId: open.discussionChatId,
          discussionMessageId: open.discussionMessageId,
          commands: [...open.botCommands],
        }).catch(() => {});
      }
      setThread((current) =>
        updateCommentsThread(current, post, (open) => ({
          ...open,
          comments: mergeMessages(open.comments, result.comments),
          count: result.count,
          nextOffset: commentsCursor(result),
        })),
      );
    } catch (failure) {
      // A failed older page over a painted window is the shell's toast; the
      // Load Older control beside it is the retry.
      onError(failure);
    } finally {
      loadingOlderRef.current = false;
      setLoadingOlder(false);
    }
  }, [onError, threadRef]);

  /**
  Removes comments from the open window ahead of Telegram's answer.
  */
  const removeMessages = useCallback(
    (chatId: PeerId, messageIds: readonly number[]): void => {
      if (messageIds.length === 0) return;
      const open = threadRef.current;
      if (open !== null && isCacheAvailable()) void dropComments(open.chat.id, open.post.id).catch(() => {});
      setThread((current) => applyCommentDeleted(current, chatId, messageIds));
    },
    [threadRef],
  );

  /**
  Puts comments a refused delete took out back into the open window.
  */
  const restoreMessages = useCallback((messages: readonly MessageDto[]): void => {
    setThread((current) => applyCommentRestored(current, messages));
  }, []);

  const deletion = useMessageDelete({ remove: removeMessages, restore: restoreMessages, onError });

  const { pending, reactingIds, send, attach, sendPoll, react, retryPending, discardPending, clearPending } = useCommentsSend({
    thread,
    setThread,
    refresh,
    onCommentSent,
    onError,
  });
  const applyUpdate = useCommentsUpdates(threadRef, setThread, { applyPoll, refreshPoll, applyKeyboard });

  /**
  Presses a reply keyboard button of the discussion group: a text button
  sends its text, exactly as typing and sending it would, and a one-time
  keyboard hides once pressed.
  */
  const pressReplyKeyboardButton = useCallback(
    (button: MessageReplyKeyboardButtonDto, replyTo?: number): void => {
      if (replyKeyboard === null || button.kind !== 'text') return;
      if (replyKeyboard.keyboard.oneTime) setDismissedKeyboardId(replyKeyboard.messageId);
      void send(button.text, replyTo);
    },
    [replyKeyboard, send],
  );

  return {
    thread,
    loading,
    loadingOlder,
    pending,
    error,
    retry,
    reactingIds,
    votingIds,
    pressingButtonIds,
    replyKeyboard,
    open,
    close,
    loadOlder,
    send,
    attach,
    sendPoll,
    retryPending,
    discardPending,
    clearPending,
    react,
    deletion,
    removeMessages,
    restoreMessages,
    vote,
    pressButton,
    pressReplyKeyboardButton,
    applyUpdate,
  };
}
