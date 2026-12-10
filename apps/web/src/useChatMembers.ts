import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchChatMembers } from './api';
import { failureText } from './failure';
import type { ChatMemberDto, PeerId } from './types';

/**
The member list's controller: the first page on open, a debounced
Telegram-side search, and the pages after it.

The list is read fresh every time its dialog opens — the dialog mounts
only while open, so this hook's state is the dialog's lifetime. Nothing
here reaches the IndexedDB cache: a participant list is a directory read,
not a paint, and a stale roster served from disk would be worse than the
round trip. A live `chat_member` change for this chat arrives as
`refreshSeq` and re-reads the first page, which is also what folds the
dialog's own writes back into its rows.
*/

const SEARCH_DEBOUNCE_MS = 300;

/**
One fetched page set: the accumulated rows for exactly one search.
*/
interface MembersAnswer {
  key: string;
  members: ChatMemberDto[];
  total: number;
  nextOffset: number | null;
  error: string | null;
}

export interface ChatMembersController {
  members: ChatMemberDto[];
  total: number;
  nextOffset: number | null;
  /**
  The first page for the current search is still in flight.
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
  query: string;
  setQuery: (query: string) => void;
  /**
  Re-reads the first page for the current search.
  */
  read: () => void;
  /**
  Reads the next page, when one remains.
  */
  loadMore: () => void;
}

export function useChatMembers(chatId: PeerId, refreshSeq: number): ChatMembersController {
  const [query, setQuery] = useState('');
  const [answer, setAnswer] = useState<MembersAnswer | null>(null);
  const [moreKey, setMoreKey] = useState<string | null>(null);
  const sequence = useRef(0);
  const moreInFlight = useRef(false);

  const key = `${chatId}:${query.trim()}`;
  const current = answer !== null && answer.key === key ? answer : null;
  const loading = current === null;

  const readFirstPage = useCallback(
    (needle: string): void => {
      const ticket = ++sequence.current;
      const pageKey = `${chatId}:${needle}`;
      void fetchChatMembers(chatId, needle.length > 0 ? { query: needle } : {})
        .then((page) => {
          if (ticket !== sequence.current) return;
          setAnswer({
            key: pageKey,
            members: page.members,
            total: page.total,
            nextOffset: page.nextOffset ?? null,
            error: null,
          });
        })
        .catch((failure: unknown) => {
          if (ticket !== sequence.current) return;
          setAnswer({ key: pageKey, members: [], total: 0, nextOffset: null, error: failureText(failure) });
        });
    },
    [chatId],
  );

  // The first page on open, on a debounced search change, and on a live
  // member change for this chat.
  useEffect(() => {
    const needle = query.trim();
    const timer = setTimeout(() => readFirstPage(needle), refreshSeq === 0 && needle.length > 0 ? SEARCH_DEBOUNCE_MS : 0);
    return () => clearTimeout(timer);
  }, [query, refreshSeq, readFirstPage]);

  const read = useCallback((): void => {
    readFirstPage(query.trim());
  }, [query, readFirstPage]);

  const loadMore = useCallback((): void => {
    if (current === null || current.nextOffset === null || moreInFlight.current) return;
    const ticket = sequence.current;
    const pageKey = current.key;
    const offset = current.nextOffset;
    const needle = query.trim();
    moreInFlight.current = true;
    setMoreKey(pageKey);
    void fetchChatMembers(chatId, {
      ...(needle.length > 0 && { query: needle }),
      offset,
    })
      .then((page) => {
        if (ticket !== sequence.current) return;
        setAnswer((previous) =>
          previous !== null && previous.key === pageKey
            ? {
                key: pageKey,
                members: [...previous.members, ...page.members],
                total: page.total,
                nextOffset: page.nextOffset ?? null,
                error: null,
              }
            : previous,
        );
      })
      .catch((failure: unknown) => {
        if (ticket !== sequence.current) return;
        setAnswer((previous) => (previous !== null && previous.key === pageKey ? { ...previous, error: failureText(failure) } : previous));
      })
      .finally(() => {
        moreInFlight.current = false;
        setMoreKey((pending) => (pending === pageKey ? null : pending));
      });
  }, [chatId, current, query]);

  return {
    members: current?.members ?? [],
    total: current?.total ?? 0,
    nextOffset: current?.nextOffset ?? null,
    loading,
    loadingMore: moreKey !== null && moreKey === key,
    error: current?.error ?? null,
    query,
    setQuery,
    read,
    loadMore,
  };
}
