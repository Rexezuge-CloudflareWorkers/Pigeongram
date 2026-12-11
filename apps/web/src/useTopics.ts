import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchTopics } from './api';
import { failureText } from './failure';
import type { PeerId, TopicDto, TopicOffset } from './types';

/**
The topics list's controller: the first page on open, and the pages after it.

The list is read fresh every time its pane opens — the pane mounts only
while shown, so this hook's state is the pane's lifetime. Nothing here
reaches the IndexedDB cache: a topic list is a directory read, not a paint,
and a stale roster (a closed topic, a moved watermark) served from disk
would be worse than the round trip. Pages append by Telegram's offset
triple, passed back verbatim.
*/

const TOPIC_LIMIT = 100;

interface TopicsAnswer {
  chatId: PeerId;
  topics: TopicDto[];
  nextOffset: TopicOffset | null;
  error: string | null;
}

export interface TopicsController {
  topics: TopicDto[];
  /**
  The cursor the next page starts after, or null when the list is exhausted.
  */
  nextOffset: TopicOffset | null;
  /**
  The first page is still in flight.
  */
  loading: boolean;
  /**
  A later page is still in flight.
  */
  loadingMore: boolean;
  /**
  Why the current read failed, when it did.
  */
  error: string | null;
  /**
  Re-runs the failed read: the first page when nothing loaded, else the
  next page.
  */
  retry: () => void;
  /**
  Reads the next page, when one remains.
  */
  loadOlder: () => void;
  /**
  Re-reads the first page, replacing what loaded: the write answers and
  the live topic service messages both land here.
  */
  refetch: () => void;
}

export function useTopics(chatId: PeerId, revision = 0): TopicsController {
  const [answer, setAnswer] = useState<TopicsAnswer | null>(null);
  const [moreInFlight, setMoreInFlight] = useState(false);
  const sequence = useRef(0);
  const moreRef = useRef(false);

  const current = answer !== null && answer.chatId === chatId ? answer : null;
  const loading = current === null;

  const readFirstPage = useCallback((): void => {
    const ticket = ++sequence.current;
    void fetchTopics({ chatId, limit: TOPIC_LIMIT })
      .then((page) => {
        if (ticket !== sequence.current) return;
        setAnswer({ chatId, topics: page.topics, nextOffset: page.nextOffset, error: null });
      })
      .catch((failure: unknown) => {
        if (ticket !== sequence.current) return;
        setAnswer({ chatId, topics: [], nextOffset: null, error: failureText(failure) });
      });
  }, [chatId]);

  // The first page on open (and when the forum changes under the pane), and
  // again whenever the shell's topic revision moves for this chat.
  useEffect(() => {
    readFirstPage();
  }, [readFirstPage, revision]);

  const loadOlder = useCallback((): void => {
    if (current === null || current.nextOffset === null || moreRef.current) return;
    const ticket = sequence.current;
    const offset = current.nextOffset;
    moreRef.current = true;
    setMoreInFlight(true);
    void fetchTopics({
      chatId,
      limit: TOPIC_LIMIT,
      offsetDate: offset.date,
      offsetId: offset.id,
      offsetTopic: offset.topic,
    })
      .then((page) => {
        if (ticket !== sequence.current) return;
        setAnswer((previous) => {
          if (previous === null || previous.chatId !== chatId) return previous;
          const known = new Set(previous.topics.map((topic) => topic.id));
          const fresh = page.topics.filter((topic) => !known.has(topic.id));
          return { chatId, topics: [...previous.topics, ...fresh], nextOffset: page.nextOffset, error: null };
        });
      })
      .catch((failure: unknown) => {
        if (ticket !== sequence.current) return;
        setAnswer((previous) =>
          previous !== null && previous.chatId === chatId ? { ...previous, error: failureText(failure) } : previous,
        );
      })
      .finally(() => {
        moreRef.current = false;
        setMoreInFlight(false);
      });
  }, [chatId, current]);

  const retry = useCallback((): void => {
    if (current === null || current.topics.length === 0) readFirstPage();
    else loadOlder();
  }, [current, loadOlder, readFirstPage]);

  return {
    topics: current?.topics ?? [],
    nextOffset: current?.nextOffset ?? null,
    loading,
    loadingMore: moreInFlight,
    error: current?.error ?? null,
    retry,
    loadOlder,
    refetch: readFirstPage,
  };
}
