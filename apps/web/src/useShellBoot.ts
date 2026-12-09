import { useEffect, useRef } from 'react';
import { fetchBootstrap } from './api';
import { claimCacheOwner } from './cache';
import { setCacheOwner } from './cache/settings';
import type { Route } from './routes';
import type { DialogDto, MeDto, PeerId } from './types';
import { useDrafts } from './useDrafts';
import type { DraftsController } from './useDrafts';

/**
The signed-in shell's first read. The cached chat list paints first, then
the boot read replaces it, while a deep link resolves beside both so a
shared URL never waits for the sidebar to become usable.

The router boots as soon as the screen it has to apply can be decided, rather
than after the boot read: a cached sidebar is clickable while the read is in
flight, and a route the router refuses to apply is a click that does nothing.

Kept out of the shell so the account plane stays under the god-file cap.
*/

interface ShellBootOptions {
  initialMe: MeDto | null;
  setMe: (me: MeDto | null) => void;
  hydrateDialogs: (ownerId: number | null) => Promise<void>;
  applyDialogs: (dialogs: DialogDto[]) => void;
  loadDialogs: () => Promise<void>;
  loadArchive: () => Promise<void>;
  canOpen: (route: Route) => boolean;
  findDialog: (chatId: PeerId) => DialogDto | undefined;
  bootRouter: () => void;
  currentRoute: () => Route;
  prepareInitialRoute: (route: Route) => unknown;
  replaceTo: (route: Route) => void;
  onArchiveContext: (archived: boolean) => void;
}

export function useShellBoot({
  initialMe,
  setMe,
  hydrateDialogs,
  applyDialogs,
  loadDialogs,
  loadArchive,
  canOpen,
  findDialog,
  bootRouter,
  currentRoute,
  prepareInitialRoute,
  replaceTo,
  onArchiveContext,
}: ShellBootOptions): DraftsController {
  // The drafts controller lives with the boot that seeds it: the snapshot
  // lands here, and the shell hands the same controller to the composers.
  const drafts = useDrafts();
  const booted = useRef(false);
  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    void (async () => {
      const ownerId = initialMe?.id ?? null;
      if (initialMe) {
        setMe(initialMe);
        // The cache belongs to this identity. A store another account wrote is
        // purged before anything can paint from it, and the media cache in the
        // worker is scoped to the same identity.
        await claimCacheOwner(String(initialMe.id));
      }
      const target = currentRoute();
      const deepLink = target.view === 'chat' || target.view === 'comments';

      // The cached list paints before the network read, and before a deep link
      // is resolved: it is the snapshot's dialogs that let the route find its
      // chat without a bridge call. A snapshot from another account is never
      // applied, and the boot read below replaces it either way.
      if (ownerId !== null) await hydrateDialogs(ownerId);

      const bootstrap = (async (): Promise<void> => {
        try {
          // The account and the chat list come back in one request. This read
          // starts beside initial deep-link resolution so the thread does not
          // wait for the sidebar to become usable.
          const boot = await fetchBootstrap();
          const owner = boot.me ?? initialMe ?? null;
          setMe(owner);
          if (owner?.id !== undefined && owner.id !== null) setCacheOwner(String(owner.id));
          applyDialogs(boot.dialogs);
          drafts.applySnapshot(boot.drafts);
        } catch {
          // The combined read failed; the chat list on its own may still work,
          // and it reports its own failure if it does not.
          await loadDialogs();
        }
      })();
      const initial = prepareInitialRoute(target);

      if (!deepLink) {
        // The list, the archive and settings name no chat, so the cached
        // sidebar is already everything their route needs. Booting here is what
        // makes a row clickable before the boot read lands.
        bootRouter();
        await Promise.all([bootstrap, initial]);
        return;
      }

      // A deep link must name a chat first: from the cached list when it holds
      // it, otherwise by asking the bridge, otherwise from the archive (a chat
      // shared out of a folder the list does not carry).
      await initial;
      if (!canOpen(target)) {
        await bootstrap;
        if (!canOpen(target)) await loadArchive();
      }
      bootRouter();
      void (async () => {
        // The route may have been resolvable from a transient chat the boot read
        // replaced; a chat that landed in neither list goes back to the list.
        await bootstrap;
        if (canOpen(target)) return;
        await loadArchive();
        const resolved = findDialog(target.chatId);
        if (resolved) {
          onArchiveContext(resolved.archived);
        } else {
          replaceTo({ view: 'list' });
        }
      })();
    })();
  }, [
    initialMe,
    setMe,
    hydrateDialogs,
    applyDialogs,
    drafts,
    loadDialogs,
    loadArchive,
    canOpen,
    findDialog,
    bootRouter,
    currentRoute,
    prepareInitialRoute,
    replaceTo,
    onArchiveContext,
  ]);
  return drafts;
}
