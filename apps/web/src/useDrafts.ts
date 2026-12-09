import { useCallback, useMemo, useState } from 'react';
import { saveDraft } from './api';
import type { DraftDto, PeerId } from './types';

/**
The account's drafts, as the shell holds them.

Telegram keeps one draft per peer, so the server drafts are a map by marked
chat id. The boot fills it from `getDrafts` — the read that also covers the
peers no dialog names — and live `draft` updates and the reader's own
debounced saves fold into the same map, which is what makes a second tab
(or the phone) visible here at once. A chat-list dialog carries its own
draft too; the map is the restore path for peers the list does not hold,
above all a comment in progress in a discussion group.

A post whose discussion thread does not exist yet has no peer to save
against, so its half-typed comment is held locally by `(channel, post)`
until the thread resolves, then flushed to the server draft. A reload
loses that local hold; once the thread exists the draft is durable.
*/
export interface DraftsController {
  /**
  Replaces the server map with the boot read's drafts.
  */
  applySnapshot: (drafts: readonly DraftDto[]) => void;
  /**
  The draft a thread composer restores for a chat, if Telegram holds one.
  */
  forChat: (chatId: PeerId) => DraftDto | undefined;
  /**
  The draft a comments composer restores for a top-level comment: the
  discussion peer's draft when it answers the thread's root (or carries no
  reply target at all).
  */
  forComments: (discussionChatId: PeerId, rootId: number) => DraftDto | undefined;
  /**
  The locally held pre-thread comment draft for a post, if any.
  */
  localFor: (channelId: PeerId, postId: number) => { text: string; replyToMsgId: number | null } | undefined;
  /**
  Folds one live draft change (or an echoed own save) into the map.
  */
  applyEvent: (update: { chatId: PeerId; text: string | null; replyToMsgId: number | null; date: number }) => void;
  /**
  Saves one chat's draft to Telegram and folds it locally at once. Never
  rejects: the next keystroke retries, and a refused save must not cost the
  reader their composer's focus.
  */
  save: (chatId: PeerId, text: string, replyToId?: number) => Promise<void>;
  /**
  Routes a comments composer's save: to the discussion peer's server draft
  once the thread exists, into the local hold while it does not.
  */
  saveForComments: (input: {
    channelId: PeerId;
    postId: number;
    discussionChatId: PeerId | null;
    rootId: number | null;
    text: string;
    replyToId?: number;
  }) => Promise<void>;
  /**
  Moves a post's local hold onto the server draft now that its thread
  exists. A no-op without a hold.
  */
  flushLocal: (channelId: PeerId, postId: number, discussionChatId: PeerId, rootId: number) => Promise<void>;
  /**
  Drops a chat's draft without a server call — the chat was left or deleted.
  */
  prune: (chatId: PeerId) => void;
  /**
  Drops every draft, server and local: the sign-out.
  */
  clear: () => void;
}

interface LocalHold {
  text: string;
  replyToMsgId: number | null;
}

function localKey(channelId: PeerId, postId: number): string {
  return `${channelId}:${postId}`;
}

export function useDrafts(): DraftsController {
  const [server, setServer] = useState<ReadonlyMap<PeerId, DraftDto>>(new Map());
  const [local, setLocal] = useState<ReadonlyMap<string, LocalHold>>(new Map());

  const applySnapshot = useCallback((drafts: readonly DraftDto[]): void => {
    setServer(new Map(drafts.map((draft) => [draft.chatId, draft])));
  }, []);

  const applyEvent = useCallback((update: { chatId: PeerId; text: string | null; replyToMsgId: number | null; date: number }): void => {
    setServer((current) => {
      if (update.text === null) {
        if (!current.has(update.chatId)) return current;
        const next = new Map(current);
        next.delete(update.chatId);
        return next;
      }
      const next = new Map(current);
      next.set(update.chatId, {
        chatId: update.chatId,
        text: update.text,
        replyToMsgId: update.replyToMsgId,
        date: update.date,
      });
      return next;
    });
  }, []);

  const save = useCallback(async (chatId: PeerId, text: string, replyToId?: number): Promise<void> => {
    const trimmed = text.trim();
    // Fold locally first: the preview and a reopen read this map, and the
    // bridge answer only confirms what the reader already sees.
    setServer((current) => {
      const next = new Map(current);
      if (trimmed.length === 0) {
        next.delete(chatId);
      } else {
        next.set(chatId, { chatId, text, replyToMsgId: replyToId ?? null, date: Date.now() });
      }
      return next;
    });
    try {
      await saveDraft({ chatId, text: trimmed.length === 0 ? null : text, replyTo: replyToId });
    } catch {
      // The local fold above keeps the reopen honest in this tab; the next
      // keystroke (or the next boot read) reconciles the server copy.
    }
  }, []);

  const saveForComments = useCallback(
    async (input: {
      channelId: PeerId;
      postId: number;
      discussionChatId: PeerId | null;
      rootId: number | null;
      text: string;
      replyToId?: number;
    }): Promise<void> => {
      if (input.discussionChatId === null) {
        const key = localKey(input.channelId, input.postId);
        setLocal((current) => {
          const next = new Map(current);
          if (input.text.trim().length === 0) {
            next.delete(key);
          } else {
            next.set(key, { text: input.text, replyToMsgId: input.replyToId ?? input.rootId ?? null });
          }
          return next;
        });
        return;
      }
      await save(input.discussionChatId, input.text, input.replyToId ?? input.rootId ?? undefined);
    },
    [save],
  );

  const flushLocal = useCallback(
    async (channelId: PeerId, postId: number, discussionChatId: PeerId, rootId: number): Promise<void> => {
      const key = localKey(channelId, postId);
      const hold = local.get(key);
      if (!hold) return;
      setLocal((current) => {
        const next = new Map(current);
        next.delete(key);
        return next;
      });
      await save(discussionChatId, hold.text, hold.replyToMsgId ?? rootId);
    },
    [local, save],
  );

  const prune = useCallback((chatId: PeerId): void => {
    setServer((current) => {
      if (!current.has(chatId)) return current;
      const next = new Map(current);
      next.delete(chatId);
      return next;
    });
  }, []);

  const clear = useCallback((): void => {
    setServer(new Map());
    setLocal(new Map());
  }, []);

  return useMemo<DraftsController>(
    () => ({
      applySnapshot,
      forChat: (chatId) => server.get(chatId),
      forComments: (discussionChatId, rootId) => {
        const draft = server.get(discussionChatId);
        if (!draft) return;
        return draft.replyToMsgId === null || draft.replyToMsgId === rootId ? draft : undefined;
      },
      localFor: (channelId, postId) => local.get(localKey(channelId, postId)),
      applyEvent,
      save,
      saveForComments,
      flushLocal,
      prune,
      clear,
    }),
    [applySnapshot, applyEvent, save, saveForComments, flushLocal, prune, clear, server, local],
  );
}
