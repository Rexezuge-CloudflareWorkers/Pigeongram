import { useCallback, useEffect } from 'react';
import { useNativePushSync } from './native-push';
import { syncNativeTheme, takeNativePendingShare, useNativeShell } from './native-shell';
import type { DraftsController } from './useDrafts';
import type { AppTheme } from './components/useTheme';
import { themeSurface, type Seed } from './components/useDynamicColor';
import type { ChatDto } from './types';

export interface NativeShareController {
  readonly text: string | null;
  readonly select: (chat: ChatDto) => void;
  readonly close: () => void;
}

interface NativeShellHostOptions {
  readonly theme: AppTheme;
  readonly seed: Seed;
  readonly drafts: DraftsController;
  readonly openFoundChat: (chat: ChatDto) => void;
}

/**
Joins the signed-in shell to the native channel: the system bars follow the
selected theme and accent, rotated push tokens are registered, and a text
shared into the app waits for a chat choice before landing in its draft.
*/
export function useNativeShellHost({ theme, seed, drafts, openFoundChat }: NativeShellHostOptions): { share: NativeShareController } {
  const native = useNativeShell();
  useNativePushSync();

  useEffect(() => {
    syncNativeTheme(theme, themeSurface(theme, seed));
  }, [theme, seed, native.connected]);

  const select = useCallback(
    (chat: ChatDto): void => {
      const shared = takeNativePendingShare();
      if (shared === null) return;
      void drafts.save(chat.id, shared);
      openFoundChat(chat);
    },
    [drafts, openFoundChat],
  );
  const close = useCallback((): void => {
    takeNativePendingShare();
  }, []);

  return { share: { text: native.pendingShare, select, close } };
}
