import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchChatInviteLinks } from './api';
import { failureText } from './failure';
import type { ChatInviteLinkDto, PeerId } from './types';

/**
The invite links' controller: one read on open, and a re-read after every
write the dialog makes.

The list is read fresh every time its dialog opens — the dialog mounts
only while open, so this hook's state is the dialog's lifetime. Nothing
here reaches the IndexedDB cache: a revoked link served from disk would
still look joinable, and the dialog exists to say which links are live.
Telegram sends no invite-link update, so there is no live fold to make;
`read()` after a write is the whole refresh.
*/

interface InviteLinksAnswer {
  key: PeerId;
  links: ChatInviteLinkDto[];
  error: string | null;
}

export interface ChatInviteLinksController {
  links: ChatInviteLinkDto[];
  /**
  The open's read is still in flight.
  */
  loading: boolean;
  /**
  Why the current read failed, when it did.
  */
  error: string | null;
  /**
  Re-reads the list, keeping the rows on screen while it runs.
  */
  read: () => void;
}

export function useChatInviteLinks(chatId: PeerId): ChatInviteLinksController {
  const [answer, setAnswer] = useState<InviteLinksAnswer | null>(null);
  const [retry, setRetry] = useState(0);
  const sequence = useRef(0);

  useEffect(() => {
    const ticket = ++sequence.current;
    void fetchChatInviteLinks(chatId)
      .then((result) => {
        if (ticket !== sequence.current) return;
        setAnswer({ key: chatId, links: result.links, error: null });
      })
      .catch((failure: unknown) => {
        if (ticket !== sequence.current) return;
        setAnswer({ key: chatId, links: [], error: failureText(failure) });
      });
  }, [chatId, retry]);

  const read = useCallback((): void => {
    setRetry((count) => count + 1);
  }, []);

  const current = answer !== null && answer.key === chatId ? answer : null;

  return {
    links: current?.links ?? [],
    loading: current === null,
    error: current?.error ?? null,
    read,
  };
}
