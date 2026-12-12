import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchStories } from './api';
import { failureText } from './failure';
import { applyStoriesRead, mergeStoriesPage } from './state/stories';
import type { PeerId, PeerStoriesDto } from './types';

/**
The stories tray's controller: the first page on mount, the pages after it
on demand, and a peer's read watermark folded back in when the viewer
marks its stories read.

Memory-only, with no IndexedDB kind: a tray is a live read like the topic
and member lists, and a stale roster — an expired story, a moved
watermark — served from disk would be worse than the round trip. A failed
first read therefore degrades silently: the error is kept in state for the
tests, but the list stays empty and the tray renders nothing, so a broken
stories read never toasts over the chat list. `loading` is derived from
having no answer yet rather than set around the read, so a refresh never
blanks a tray already on screen.

The sequence ticket is the stale-response guard, the same smallest one the
topics and authorizations controllers use: every first-page read takes a
new ticket, and an answer that lands behind a newer read is dropped. A
later page carries the ticket of the read it followed, so a refresh that
starts while one is in flight discards it.
*/

interface StoriesAnswer {
  peers: PeerStoriesDto[];
  nextOffset: string | null;
  error: string | null;
}

export interface StoriesController {
  peers: PeerStoriesDto[];
  /**
  The cursor the next page starts after, or null when the list is exhausted.
  */
  nextOffset: string | null;
  /**
  The first page is still in flight.
  */
  loading: boolean;
  /**
  A later page is still in flight.
  */
  loadingMore: boolean;
  /**
  Why the current read failed, when it did. A refresh that fails over a
  list already on screen keeps that list and reports here instead.
  */
  error: string | null;
  /**
  Reads the first page, replacing what loaded.
  */
  load: () => void;
  /**
  Re-reads the first page, replacing what loaded: the socket-ready resync
  lands here.
  */
  refresh: () => void;
  /**
  Reads the next page, when one remains.
  */
  loadMore: () => void;
  /**
  Folds a mark-read answer into one peer's watermark, so its ring greys
  without a re-read.
  */
  foldRead: (chatId: PeerId, maxId: number, ids: readonly number[]) => void;
}

export function useStories(): StoriesController {
  const [answer, setAnswer] = useState<StoriesAnswer | null>(null);
  const [moreInFlight, setMoreInFlight] = useState(false);
  const sequence = useRef(0);
  const moreRef = useRef(false);

  const readFirstPage = useCallback((): void => {
    const ticket = ++sequence.current;
    void fetchStories()
      .then((page) => {
        if (ticket !== sequence.current) return;
        setAnswer({ peers: page.peerStories, nextOffset: page.nextOffset, error: null });
      })
      .catch((failure: unknown) => {
        if (ticket !== sequence.current) return;
        setAnswer((previous) =>
          previous === null ? { peers: [], nextOffset: null, error: failureText(failure) } : { ...previous, error: failureText(failure) },
        );
      });
  }, []);

  useEffect(() => {
    readFirstPage();
  }, [readFirstPage]);

  const loadMore = useCallback((): void => {
    if (answer === null || answer.nextOffset === null || moreRef.current) return;
    const ticket = sequence.current;
    const offset = answer.nextOffset;
    moreRef.current = true;
    setMoreInFlight(true);
    void fetchStories({ offset })
      .then((page) => {
        if (ticket !== sequence.current) return;
        setAnswer((previous) =>
          previous === null
            ? previous
            : { peers: mergeStoriesPage(previous.peers, page.peerStories), nextOffset: page.nextOffset, error: null },
        );
      })
      .catch((failure: unknown) => {
        if (ticket !== sequence.current) return;
        setAnswer((previous) => (previous === null ? previous : { ...previous, error: failureText(failure) }));
      })
      .finally(() => {
        moreRef.current = false;
        setMoreInFlight(false);
      });
  }, [answer]);

  const foldRead = useCallback((chatId: PeerId, maxId: number, ids: readonly number[]): void => {
    setAnswer((previous) => (previous === null ? previous : { ...previous, peers: applyStoriesRead(previous.peers, chatId, maxId, ids) }));
  }, []);

  return {
    peers: answer?.peers ?? [],
    nextOffset: answer?.nextOffset ?? null,
    loading: answer === null,
    loadingMore: moreInFlight,
    error: answer?.error ?? null,
    load: readFirstPage,
    refresh: readFirstPage,
    loadMore,
    foldRead,
  };
}
