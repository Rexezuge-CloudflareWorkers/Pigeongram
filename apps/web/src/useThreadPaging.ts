import { useCallback, useRef, useState } from 'react';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import { fetchHistory } from './api';
import { isCacheAvailable, readPage, writePage } from './cache';
import { mergeMessages, replaceRange } from './state';
import { threadReachesLatest } from './thread-state';
import type { ChatThread } from './thread-state';
import { newerWindow, PAGE_LIMIT } from './thread-window';

/**
The thread's two paging directions. Kept in their own hook so the controller
stays under the god-file cap and the "older" and "newer" cursors sit beside
each other: `loadOlder` prepends from the oldest row, while `loadNewer`
continues from the end of the contiguous window, not from whatever a send or
a held live message has appended beyond it.
*/
interface UseThreadPagingOptions {
  threadRef: RefObject<ChatThread | null>;
  setThread: Dispatch<SetStateAction<ChatThread | null>>;
  /**
  A failed page is the shell's toast: the loaded window stays, and the
  Load Older / Load Newer control beside it is the retry.
  */
  onError: (failure: unknown) => void;
}

interface ThreadPaging {
  loadingOlder: boolean;
  loadingNewer: boolean;
  loadOlder: () => Promise<void>;
  loadNewer: () => Promise<void>;
  /**
  Fast-forwards the loaded window to the chat's newest messages. A backlog
  window is replaced rather than walked page by page: the reader asked for
  the bottom, not for every message in between.
  */
  jumpToLatest: () => Promise<void>;
}

export function useThreadPaging({ threadRef, setThread, onError }: UseThreadPagingOptions): ThreadPaging {
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [loadingNewer, setLoadingNewer] = useState(false);
  // A page in flight, tracked outside React state so a scroll event and the
  // button cannot both start one before the disabled state paints.
  const loadingOlderRef = useRef(false);
  const loadingNewerRef = useRef(false);

  const loadOlder = useCallback(async (): Promise<void> => {
    // The scroll handler and the button both call this; the in-flight ref is
    // what keeps a burst of scroll events to one page.
    const open = threadRef.current;
    const chat = open?.chat;
    const oldest = open?.messages[0];
    if (!open || !chat || !oldest || !open.hasMoreOlder || loadingOlderRef.current) return;
    loadingOlderRef.current = true;
    setLoadingOlder(true);
    const oldestId = oldest.id;
    try {
      if (isCacheAvailable()) {
        // Paint the page from the last read before the bridge answers. The
        // same contiguity guard as the live fold keeps a jump or a racing
        // page from leaving a hole in the window.
        try {
          const cached = await readPage(chat.id, oldestId);
          if (cached !== null) {
            setThread((current) =>
              current && current.chat.id === chat.id && current.messages[0]?.id === oldestId
                ? {
                    ...current,
                    messages: mergeMessages(current.messages, cached.messages),
                    hasMoreOlder: cached.hasMoreOlder,
                  }
                : current,
            );
          }
        } catch {
          // A cache miss is never an error: the bridge read below is the answer.
        }
      }
      const result = await fetchHistory(chat.id, {
        limit: PAGE_LIMIT,
        offsetId: oldest.id,
        // The bridge speaks unix seconds; the DTO carries milliseconds.
        offsetDate: Math.floor(oldest.date / 1000),
        ...(open.topicId !== null && open.topicId !== undefined && open.topicId > 0 && { topicId: open.topicId }),
      });
      if (isCacheAvailable()) {
        void writePage({
          chatId: chat.id,
          anchorId: oldestId,
          messages: result.messages,
          hasMoreOlder: result.messages.length >= PAGE_LIMIT,
        }).catch(() => {
          // Persistence is best effort; the painted window is already truth.
        });
      }
      // A jump may have replaced the whole window meanwhile; its page starts
      // elsewhere, so prepending this one would leave a hole in between.
      setThread((current) =>
        current && current.chat.id === chat.id && current.messages[0]?.id === oldestId
          ? {
              ...current,
              messages: replaceRange(
                current.messages,
                result.messages,
                result.messages.length < PAGE_LIMIT ? Number.MIN_SAFE_INTEGER : (result.messages[0]?.id ?? oldestId),
                oldestId - 1,
              ),
              // A short page is the oldest one Telegram has.
              hasMoreOlder: result.messages.length >= PAGE_LIMIT,
            }
          : current,
      );
    } catch (failure) {
      onError(failure);
    } finally {
      loadingOlderRef.current = false;
      setLoadingOlder(false);
    }
  }, [threadRef, setThread, onError]);

  const loadNewer = useCallback(async (): Promise<void> => {
    const open = threadRef.current;
    const chat = open?.chat;
    const end = open?.windowEndId;
    // The loaded range already reaching the newest message has nothing to
    // read forward to; only a gap or a backlog offers this page.
    if (!open || !chat || end === null || end === undefined || threadReachesLatest(open) || loadingNewerRef.current) return;
    loadingNewerRef.current = true;
    setLoadingNewer(true);
    try {
      const result = await fetchHistory(chat.id, {
        limit: PAGE_LIMIT,
        ...newerWindow(end),
        ...(open.topicId !== null && open.topicId !== undefined && open.topicId > 0 && { topicId: open.topicId }),
      });
      const pageEnd = result.messages.reduce((newest, message) => Math.max(newest, message.id), end);
      setThread((current) => {
        // A jump may have moved the window to the newest page meanwhile.
        if (!current || current.chat.id !== chat.id || current.windowEndId !== end) return current;
        // An empty page means the window was already at the end of the chat;
        // jumping the cursor to the newest known id stops the control from
        // asking for the same empty page again.
        const windowEndId =
          pageEnd > end ? Math.max(current.windowEndId ?? end, pageEnd) : (current.latestMessageId ?? current.windowEndId ?? end);
        return { ...current, messages: mergeMessages(current.messages, result.messages), windowEndId };
      });
    } catch (failure) {
      onError(failure);
    } finally {
      loadingNewerRef.current = false;
      setLoadingNewer(false);
    }
  }, [threadRef, setThread, onError]);

  /**
  Replaces the loaded window with the newest page, so a backlog or an older
  linked post can be left behind in one read. The messages newer than that page
  are kept — a send or a live message that raced the request belongs on screen —
  and the unread divider and focus anchor go with the old window.
  */
  const jumpToLatest = useCallback(async (): Promise<void> => {
    const open = threadRef.current;
    const chat = open?.chat;
    if (!open || !chat || threadReachesLatest(open) || loadingNewerRef.current) return;
    loadingNewerRef.current = true;
    setLoadingNewer(true);
    try {
      const result = await fetchHistory(chat.id, {
        limit: PAGE_LIMIT,
        ...(open.topicId !== null && open.topicId !== undefined && open.topicId > 0 && { topicId: open.topicId }),
      });
      setThread((current) => {
        if (!current || current.chat.id !== chat.id) return current;
        const newest = result.messages.at(-1)?.id ?? null;
        if (newest === null) {
          // An empty answer has nowhere to land. Claim the newest known id so
          // the control stops offering the same unanswerable jump.
          return { ...current, windowEndId: current.latestMessageId ?? current.windowEndId };
        }
        const beyond = current.messages.filter((message) => message.id > newest);
        const end = Math.max(newest, beyond.at(-1)?.id ?? 0);
        return {
          ...current,
          messages: mergeMessages(result.messages, beyond),
          hasMoreOlder: result.messages.length >= PAGE_LIMIT,
          windowEndId: end,
          latestMessageId: Math.max(current.latestMessageId ?? 0, end),
          unreadDividerId: null,
          focusMessageId: null,
        };
      });
    } catch (failure) {
      onError(failure);
    } finally {
      loadingNewerRef.current = false;
      setLoadingNewer(false);
    }
  }, [threadRef, setThread, onError]);

  return { loadingOlder, loadingNewer, loadOlder, loadNewer, jumpToLatest };
}
