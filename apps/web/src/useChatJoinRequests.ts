import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchChatJoinRequests } from './api';
import { failureText } from './failure';
import type { ChatJoinRequestDto, PeerId } from './types';

/**
The pending join requests' controller: one read when the dialog learns a
link needs approval or carries a pending count, and a re-read after every
answer the dialog makes.

Nothing here reaches the IndexedDB cache, for the invite links' own
reason: an answered request served from disk would still look pending.
Telegram sends a user account no join-request update, so there is no live
fold to make; `read()` after an answer is the whole refresh, beside the
links re-read that refreshes the pending counts.
*/

interface JoinRequestsAnswer {
  key: PeerId;
  requests: ChatJoinRequestDto[];
  error: string | null;
}

export interface ChatJoinRequestsController {
  requests: ChatJoinRequestDto[];
  /**
  The read is still in flight.
  */
  loading: boolean;
  /**
  Why the current read failed, when it did.
  */
  error: string | null;
  /**
  Re-reads the requests, keeping the rows on screen while it runs.
  */
  read: () => void;
}

export function useChatJoinRequests(chatId: PeerId, enabled: boolean): ChatJoinRequestsController {
  const [answer, setAnswer] = useState<JoinRequestsAnswer | null>(null);
  const [retry, setRetry] = useState(0);
  const sequence = useRef(0);

  useEffect(() => {
    if (!enabled) return;
    const ticket = ++sequence.current;
    void fetchChatJoinRequests(chatId)
      .then((result) => {
        if (ticket !== sequence.current) return;
        setAnswer({ key: chatId, requests: result.requests, error: null });
      })
      .catch((failure: unknown) => {
        if (ticket !== sequence.current) return;
        setAnswer({ key: chatId, requests: [], error: failureText(failure) });
      });
  }, [chatId, retry, enabled]);

  const read = useCallback((): void => {
    setRetry((count) => count + 1);
  }, []);

  const current = answer !== null && answer.key === chatId ? answer : null;

  return {
    requests: current?.requests ?? [],
    loading: enabled && current === null,
    error: current?.error ?? null,
    read,
  };
}
