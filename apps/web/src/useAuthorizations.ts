import { useCallback, useEffect, useRef, useState } from 'react';
import { getAuthorizations } from './api';
import { failureText } from './failure';
import type { AuthorizationDto } from './types';

/**
The active-sessions list's controller: one read on open, and `reload`
for the retry behind a failed one.

The list is memory-only, with no IndexedDB kind: a session list is
security state, and a stale roster served from disk would misstate
where the account is signed in. That is the same reasoning as the
member and topic lists.

The hook owns the ordering — a stable partition that leads with the
current authorization and otherwise keeps Telegram's order — so the
section only groups what it is handed, and a test reads the order
straight off the hook's list. Like the topics controller, `loading`
is derived from having no answer yet rather than set around the read,
so a reload never blanks a list already on screen.
*/
interface AuthorizationsAnswer {
  authorizations: AuthorizationDto[] | null;
  error: string | null;
}

export interface AuthorizationsController {
  /**
  The sessions, current first, or null when no read has landed a list
  (still loading, or failed with nothing to show).
  */
  authorizations: AuthorizationDto[] | null;
  /**
  The first read has not landed yet.
  */
  loading: boolean;
  /**
  Why the last read failed, when it did. A reload that fails over a
  list already on screen keeps that list and reports here instead.
  */
  error: string | null;
  /**
  Re-runs the read.
  */
  reload: () => void;
}

export function useAuthorizations(): AuthorizationsController {
  const [answer, setAnswer] = useState<AuthorizationsAnswer | null>(null);
  const sequence = useRef(0);

  const reload = useCallback((): void => {
    const ticket = ++sequence.current;
    void getAuthorizations()
      .then((list) => {
        if (ticket !== sequence.current) return;
        const current = list.filter((session) => session.current);
        const others = list.filter((session) => !session.current);
        setAnswer({ authorizations: [...current, ...others], error: null });
      })
      .catch((failure: unknown) => {
        if (ticket !== sequence.current) return;
        setAnswer((previous) => ({ authorizations: previous?.authorizations ?? null, error: failureText(failure) }));
      });
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  return {
    authorizations: answer?.authorizations ?? null,
    loading: answer === null,
    error: answer?.error ?? null,
    reload,
  };
}
