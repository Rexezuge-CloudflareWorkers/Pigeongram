import { useCallback } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { logout } from './api';
import type { MeDto } from './types';

/**
The shell's sign-out: ask the engine to forget the session, then unwind
every plane that session fed — the thread and comments, their pending
sends, the viewer, the forward picker, the router and the archive
context, the dialogs, the cache and the signed-in identity — before
handing back to `App`. Split from `SignedInShell` so the shell stays
under the god-file cap; the sequence itself is unchanged.
*/
export interface ShellLogoutOptions {
  closeThread: () => void;
  closeComments: () => void;
  clearThreadPending: () => void;
  clearCommentsPending: () => void;
  closeViewer: () => void;
  closeForwarding: () => void;
  resetRouter: () => void;
  onArchiveContext: (archived: boolean) => void;
  clearDialogs: () => void;
  clearDrafts: () => void;
  purge: () => void;
  setMe: Dispatch<SetStateAction<MeDto | null>>;
  onError: (failure: unknown) => void;
  onSignedOut: () => void;
}

export function useShellLogout({
  closeThread,
  closeComments,
  clearThreadPending,
  clearCommentsPending,
  closeViewer,
  closeForwarding,
  resetRouter,
  onArchiveContext,
  clearDialogs,
  clearDrafts,
  purge,
  setMe,
  onError,
  onSignedOut,
}: ShellLogoutOptions): () => Promise<void> {
  return useCallback(async (): Promise<void> => {
    try {
      await logout();
    } catch (failure) {
      onError(failure);
    }
    closeThread();
    closeComments();
    clearThreadPending();
    clearCommentsPending();
    closeViewer();
    closeForwarding();
    resetRouter();
    onArchiveContext(false);
    clearDialogs();
    clearDrafts();
    purge();
    setMe(null);
    onSignedOut();
  }, [
    clearCommentsPending,
    purge,
    clearThreadPending,
    closeComments,
    closeThread,
    closeViewer,
    closeForwarding,
    clearDialogs,
    onArchiveContext,
    onError,
    onSignedOut,
    resetRouter,
    setMe,
  ]);
}
