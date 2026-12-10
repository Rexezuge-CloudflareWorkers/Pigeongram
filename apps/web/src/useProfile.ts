import { useCallback, useRef, useState } from 'react';
import { fetchProfile } from './api';
import { isCacheAvailable, readProfile, writeProfile } from './cache';
import { failureText } from './failure';
import { applyChatProfileToProfile, type ChatProfileChange } from './state/chat-profile';
import type { PeerId, ProfileDto } from './types';

/**
The profile of the peer a reader opened.

The profile is read on demand: the reader asks for it by opening the
profile, and a thread open pays for nothing. A profile that has been read
is kept, so opening it again is free — the engine hands out one event at a
time, and a second read would be a second round trip for the same answer.
*/

/**
How many profiles are kept. A reader walks through chats, and a profile
they looked at once is worth seeing again; the oldest falls out.
*/
const CACHE_LIMIT = 8;

interface ProfileController {
  /**
  The profile of the peer that was asked for, once it has been read.
  */
  profile: ProfileDto | null;
  /**
  Whether a read is in flight.
  */
  loading: boolean;
  /**
  Why the profile could not be read, when it could not.
  */
  error: string | null;
  /**
  Reads a peer's profile, unless it is already known. `force` bypasses the
  kept copy and the persistent cache, re-reading from Telegram.
  */
  read: (chatId: PeerId, force?: boolean) => void;
  /**
  Folds a chat's new auto-delete period into the kept profile, when one is
  kept: the profile carries the same period from its full-peer read, and a
  stale cached value must not repaint the old timer.
  */
  noteAutoDelete: (chatId: PeerId, periodSeconds: number) => void;
  /**
  Folds a chat profile change into the kept profile, when one is kept: the
  popup renders its read's title, description and photo, and a rename made
  in the edit dialog (or another tab) must not be repainted over by a
  later popup opening from the kept copy.
  */
  noteChatProfile: (chatId: PeerId, change: ChatProfileChange) => void;
}

/**
The profile of the peer the reader is looking at.

`peer` is the chat the profile is about, and everything the hook hands
back belongs to it: a profile never describes another peer. A reader who
moves on while a read is in flight must not be shown the answer to the chat
they left.
*/
export function useProfile(peer: PeerId | null): ProfileController {
  const [read, setRead] = useState<{ chatId: PeerId; profile: ProfileDto } | null>(null);
  const [loadingFor, setLoadingFor] = useState<PeerId | null>(null);
  const [failed, setFailed] = useState<{ chatId: PeerId; message: string } | null>(null);
  const cache = useRef(new Map<PeerId, ProfileDto>());
  const wanted = useRef<PeerId | null>(null);
  const pending = useRef<PeerId | null>(null);

  const load = useCallback((chatId: PeerId, force = false): void => {
    wanted.current = chatId;
    // A failed read is what the retry re-runs: it bypasses the kept copy and
    // the persistent cache alike, so it cannot answer itself with the stale
    // state that just failed to refresh.
    const cached = cache.current.get(chatId);
    if (cached && !force) {
      setRead({ chatId, profile: cached });
      setFailed(null);
      setLoadingFor(null);
      return;
    }
    if (pending.current === chatId) return;
    pending.current = chatId;
    setLoadingFor(chatId);
    setFailed(null);
    void (async () => {
      // The persistent cache answers a profile the reader already looked at
      // on an earlier load. It never answers a failed read, and a stale one is
      // harmless: a profile is descriptive text, not a watermark or a count.
      let stored: ProfileDto | null = null;
      if (!force && isCacheAvailable()) {
        try {
          stored = await readProfile(chatId);
        } catch {
          stored = null;
        }
      }
      if (wanted.current !== chatId) return;
      if (stored !== null) {
        cache.current.set(chatId, stored);
        remember(cache.current);
        setRead({ chatId, profile: stored });
        setLoadingFor(null);
        return;
      }
      const result = await fetchProfile(chatId);
      if (wanted.current !== chatId) return;
      cache.current.set(chatId, result.profile);
      remember(cache.current);
      void writeProfile(result.profile);
      setRead({ chatId, profile: result.profile });
      setLoadingFor(null);
    })()
      .catch((failure: unknown) => {
        if (wanted.current !== chatId) return;
        setFailed({ chatId, message: failureText(failure) });
        setLoadingFor(null);
      })
      .finally(() => {
        if (pending.current === chatId) pending.current = null;
      });
  }, []);

  const noteAutoDelete = useCallback((chatId: PeerId, periodSeconds: number): void => {
    const cached = cache.current.get(chatId);
    if (cached !== undefined && cached.autoDeletePeriodSeconds !== periodSeconds) {
      const updated = { ...cached, autoDeletePeriodSeconds: periodSeconds };
      cache.current.set(chatId, updated);
      void writeProfile(updated);
    }
    setRead((current) =>
      current !== null && current.chatId === chatId && current.profile.autoDeletePeriodSeconds !== periodSeconds
        ? { chatId, profile: { ...current.profile, autoDeletePeriodSeconds: periodSeconds } }
        : current,
    );
  }, []);

  const noteChatProfile = useCallback((chatId: PeerId, change: ChatProfileChange): void => {
    const cached = cache.current.get(chatId);
    if (cached !== undefined) {
      const updated = applyChatProfileToProfile(cached, change);
      if (updated !== cached) {
        cache.current.set(chatId, updated);
        void writeProfile(updated);
      }
    }
    setRead((current) => {
      if (current === null || current.chatId !== chatId) return current;
      const profile = applyChatProfileToProfile(current.profile, change);
      return profile === current.profile ? current : { chatId, profile };
    });
  }, []);

  return {
    profile: read !== null && read.chatId === peer ? read.profile : null,
    loading: loadingFor !== null && loadingFor === peer,
    error: failed !== null && failed.chatId === peer ? failed.message : null,
    read: load,
    noteAutoDelete,
    noteChatProfile,
  };
}

/**
Keeps the cache to its size: the oldest profile is the one that fell out.
*/
function remember(cache: Map<PeerId, ProfileDto>): void {
  if (cache.size <= CACHE_LIMIT) return;
  const oldest = cache.keys().next();
  if (oldest.done) return;
  cache.delete(oldest.value);
}
