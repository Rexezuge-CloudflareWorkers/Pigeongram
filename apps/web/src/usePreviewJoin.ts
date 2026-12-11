import { useCallback } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { joinChat } from './api';
import { t } from './i18n';
import { launchTelegramApp, targetAppLink } from './links';
import type { ChatPreview } from './navigation-types';
import type { ThreadController } from './thread-controller';
import type { DialogDto, PeerId } from './types';

/**
Joins the open preview chat: the write half of the signed-in navigation's
preview, split out so that hook stays under the god-file cap.
*/

interface UsePreviewJoinOptions {
  activePreview: ChatPreview | null;
  setPreview: Dispatch<SetStateAction<ChatPreview | null>>;
  threads: ThreadController;
  transientDialogs: MutableRefObject<Map<PeerId, DialogDto>>;
  load: () => Promise<void>;
  onNotice: (text: string) => void;
  onError: (failure: unknown) => void;
}

export function usePreviewJoin({
  activePreview,
  setPreview,
  threads,
  transientDialogs,
  load,
  onNotice,
  onError,
}: UsePreviewJoinOptions): () => void {
  /**
  The resolved DTO is folded into the thread in place, so the composer
  appears without re-reading the window; the chat list is read again because
  the chat now belongs there.
  */
  return useCallback((): void => {
    const current = activePreview;
    if (current === null || current.joining || current.requested) return;
    setPreview((state) => (state !== null && state.chatId === current.chatId ? { ...state, joining: true } : state));
    void joinChat(current.target)
      .then((result) => {
        if (result.status === 'joined' && result.chat !== null) {
          const chat = result.chat;
          threads.updateChat(chat);
          const dialog = transientDialogs.current.get(chat.id);
          if (dialog !== undefined) transientDialogs.current.set(chat.id, { ...dialog, chat });
          setPreview(null);
          void load();
          return;
        }
        if (result.status === 'request_sent') {
          setPreview((state) => (state !== null && state.chatId === current.chatId ? { ...state, requested: true } : state));
          onNotice(t('invite.requestPending', 'Your Join Request Was Sent. An Admin Has To Approve It.'));
          return;
        }
        if (result.status !== 'webview') return;
        onNotice(t('invite.nativeAppRequired', 'Telegram Needs This Join Completed In Its Own App.'));
        const link = targetAppLink(current.target);
        if (link !== null) launchTelegramApp(link.deepLink, link.webUrl);
      })
      .catch(onError)
      .finally(() => {
        setPreview((state) => (state !== null && state.chatId === current.chatId ? { ...state, joining: false } : state));
      });
  }, [activePreview, load, onError, onNotice, setPreview, threads, transientDialogs]);
}
