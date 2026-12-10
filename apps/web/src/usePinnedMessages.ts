import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchPinnedMessages } from './api';
import { isCacheAvailable, readPinned, writePinned } from './cache';
import { failureText } from './failure';
import type { MessageDto, PeerId } from './types';

/**
The pinned list of the open chat: the page the overlay shows and the read
that keeps it current while it is open.

The thread's banner is owned by the thread controller; this controller is
only the overlay's list, read on demand when the reader asks for it. It
watches the thread's pin revision so another device's pin or unpin moves the
open list too, without owning a socket of its own.
*/

/**
How many pinned messages one page reads. Telegram serves the list newest first,
so the first page is also what the reader most likely wants.
*/
const PINNED_PAGE_LIMIT = 50;

interface UsePinnedMessagesOptions {
  /**
  The open chat's id, or null while no thread is open.
  */
  chatId: PeerId | null;
  /**
  The open thread's forum topic, or null for a plain chat. Above General the
  list reads only that topic's pins (and paints only that topic's cached
  list); General reads the whole chat's pins.
  */
  topicId?: number | null;
  /**
  Moves on every `message_pinned` the thread folded.
  */
  revision: number;
  /**
  Whether the reader allows pinned reads. Off keeps the list closed and reads
  nothing, even when a pin arrives while the thread is open.
  */
  enabled: boolean;
}

export interface PinnedMessagesController {
  isOpen: boolean;
  messages: readonly MessageDto[];
  loading: boolean;
  loadingOlder: boolean;
  /**
  Why the page could not be read, when it could not.
  */
  error: string | null;
  /**
  Whether a page older than the loaded one may exist.
  */
  hasMore: boolean;
  /**
  Re-reads the first page, for the dialog's inline error.
  */
  retry: () => void;
  openList: () => void;
  close: () => void;
  loadOlder: () => void;
}

/**
The list as one value, named by the chat and topic it belongs to. Carrying
both inside the state is what makes a switch safe without a reset effect: a
page read for the chat or topic the reader left simply is not the current
value.
*/
interface PinnedView {
  chatId: PeerId;
  /**
  The normalized topic the list belongs to: the named topic above General,
  or null for the whole chat's list.
  */
  topicId: number | null;
  open: boolean;
  messages: readonly MessageDto[];
  loading: boolean;
  loadingOlder: boolean;
  error: string | null;
  nextOffsetId: number | null;
}

export function usePinnedMessages({ chatId, topicId, revision, enabled }: UsePinnedMessagesOptions): PinnedMessagesController {
  const scopedTopicId = topicId !== undefined && topicId !== null && topicId > 1 ? topicId : null;
  const [view, setView] = useState<PinnedView | null>(null);
  // Every first-page read takes a ticket: a slow answer for a list the reader
  // already refreshed or left must not paint over the current one.
  const ticket = useRef(0);
  // A revision can move while the list is closed; the reader asked for nothing
  // then, so only an open list pays for the refresh.
  const openRef = useRef(false);
  // Guards the same tick: state alone lets two scroll events start two pages
  // before the first `loadingOlder` commit is visible.
  const olderInFlight = useRef(false);
  const lastRevision = useRef<{ chatId: PeerId | null; topicId: number | null; revision: number; enabled: boolean }>({
    chatId,
    topicId: scopedTopicId,
    revision,
    enabled,
  });

  const openList = useCallback((): void => {
    if (!enabled || chatId === null) return;
    openRef.current = true;
    const sequence = ++ticket.current;
    setView({
      chatId,
      topicId: scopedTopicId,
      open: true,
      messages: [],
      loading: true,
      loadingOlder: false,
      error: null,
      nextOffsetId: null,
    });
    if (isCacheAvailable()) {
      void readPinned(chatId, scopedTopicId)
        .then((stored) => {
          if (stored === null || sequence !== ticket.current) return;
          setView((current) =>
            current !== null && current.chatId === chatId && current.topicId === scopedTopicId
              ? { ...current, messages: stored.messages, nextOffsetId: stored.nextOffsetId }
              : current,
          );
        })
        .catch(() => {});
    }
    void fetchPinnedMessages(chatId, {
      limit: PINNED_PAGE_LIMIT,
      ...(scopedTopicId !== null && { topicId: scopedTopicId }),
    })
      .then((result) => {
        if (sequence !== ticket.current) return;
        if (isCacheAvailable()) {
          void writePinned({
            chatId,
            topicId: scopedTopicId,
            messages: result.messages,
            nextOffsetId: result.nextOffsetId ?? null,
          }).catch(() => {});
        }
        setView((current) =>
          current !== null && current.chatId === chatId && current.topicId === scopedTopicId
            ? {
                ...current,
                messages: result.messages,
                loading: false,
                nextOffsetId: result.nextOffsetId ?? null,
              }
            : current,
        );
      })
      .catch((failure: unknown) => {
        if (sequence !== ticket.current) return;
        setView((current) =>
          current !== null && current.chatId === chatId && current.topicId === scopedTopicId
            ? { ...current, loading: false, error: failureText(failure) }
            : current,
        );
      });
  }, [chatId, enabled, scopedTopicId]);

  // Another device pinned or unpinned something while the list is open. The
  // page is read in the background, so it keeps showing what it has until the
  // fresh one lands. A switch back on refreshes the hidden list before it
  // reappears, so a pin made while it was off cannot show a stale page.
  useEffect(() => {
    const previous = lastRevision.current;
    lastRevision.current = { chatId, topicId: scopedTopicId, revision, enabled };
    if (!enabled || chatId === null || !openRef.current) return;
    const reenabled = !previous.enabled && enabled;
    // A chat or topic switch closes the list (its view no longer matches), so
    // only a revision move within the same chat and topic refreshes it here.
    if (!reenabled && (previous.chatId !== chatId || previous.topicId !== scopedTopicId || revision === previous.revision)) return;
    const sequence = ticket.current;
    void fetchPinnedMessages(chatId, {
      limit: PINNED_PAGE_LIMIT,
      ...(scopedTopicId !== null && { topicId: scopedTopicId }),
    })
      .then((result) => {
        if (sequence !== ticket.current) return;
        if (isCacheAvailable()) {
          void writePinned({
            chatId,
            topicId: scopedTopicId,
            messages: result.messages,
            nextOffsetId: result.nextOffsetId ?? null,
          }).catch(() => {});
        }
        setView((current) =>
          current !== null && current.chatId === chatId && current.topicId === scopedTopicId && current.open
            ? { ...current, messages: result.messages, nextOffsetId: result.nextOffsetId ?? null }
            : current,
        );
      })
      .catch(() => {
        // A stale list settles on the next open; the reader did not ask for this read.
      });
  }, [revision, chatId, enabled, scopedTopicId]);

  const close = useCallback((): void => {
    openRef.current = false;
    setView((current) => (current !== null && current.open ? { ...current, open: false } : current));
  }, []);

  const loadOlder = useCallback((): void => {
    if (
      !enabled ||
      chatId === null ||
      view === null ||
      view.chatId !== chatId ||
      view.topicId !== scopedTopicId ||
      view.nextOffsetId === null ||
      view.loadingOlder ||
      olderInFlight.current
    ) {
      return;
    }
    olderInFlight.current = true;
    const sequence = ticket.current;
    const offsetId = view.nextOffsetId;
    setView((current) =>
      current !== null && current.chatId === chatId && current.topicId === scopedTopicId ? { ...current, loadingOlder: true } : current,
    );
    void fetchPinnedMessages(chatId, {
      limit: PINNED_PAGE_LIMIT,
      offsetId,
      ...(scopedTopicId !== null && { topicId: scopedTopicId }),
    })
      .then((result) => {
        if (sequence !== ticket.current) return;
        setView((current) => {
          if (current === null || current.chatId !== chatId || current.topicId !== scopedTopicId) return current;
          const seen = new Set(current.messages.map((message) => message.id));
          const merged = [...current.messages, ...result.messages.filter((message) => !seen.has(message.id))];
          if (isCacheAvailable()) {
            void writePinned({
              chatId,
              topicId: scopedTopicId,
              messages: merged,
              nextOffsetId: result.nextOffsetId ?? null,
            }).catch(() => {});
          }
          return {
            ...current,
            messages: merged,
            nextOffsetId: result.nextOffsetId ?? null,
            loadingOlder: false,
          };
        });
      })
      .catch((failure: unknown) => {
        if (sequence !== ticket.current) return;
        setView((current) =>
          current !== null && current.chatId === chatId && current.topicId === scopedTopicId
            ? { ...current, loadingOlder: false, error: failureText(failure) }
            : current,
        );
      })
      .finally(() => {
        olderInFlight.current = false;
      });
  }, [chatId, view, enabled, scopedTopicId]);

  // The switch hides the list without writing state: turning it back on finds
  // the same view, refreshed by the effect above. A topic switch hides it the
  // same way a chat switch does, because the view names its topic too.
  const current = enabled && view !== null && view.chatId === chatId && view.topicId === scopedTopicId ? view : null;
  return {
    isOpen: current?.open ?? false,
    messages: current?.messages ?? [],
    loading: current?.loading ?? false,
    loadingOlder: current?.loadingOlder ?? false,
    error: current?.error ?? null,
    hasMore: current?.nextOffsetId !== null && current?.nextOffsetId !== undefined,
    retry: openList,
    openList,
    close,
    loadOlder,
  };
}
