import { useCallback, useMemo, useState } from 'react';
import { saveDraft } from './api';
import { chatThreadKey } from './thread-state';
import type { DraftDto, PeerId } from './types';

/**
The account's drafts, as the shell holds them.

Telegram keeps one draft per peer per forum topic, so the server drafts are
a map by chat-and-topic key (`chatThreadKey`): a named topic keeps its own
draft apart, while General (`1`) and the plain peer draft share the plain
key, because the SPA addresses General with no topic at all. A topic above
General restores only into that topic; a plain or General thread takes the
plain-key draft. The boot fills it from `getDrafts` — the read that also
covers the peers no dialog names — and live `draft` updates and the
reader's own debounced saves fold into the same map, which is what makes a
second tab (or the phone) visible here at once. A chat-list dialog carries
its own draft too; the map is the restore path for peers the list does not
hold, above all a comment in progress in a discussion group.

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
  The draft a thread composer restores for a chat (and topic), if Telegram
  holds one for it.
  */
  forChat: (chatId: PeerId, topicId?: number | null) => DraftDto | undefined;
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
  applyEvent: (update: { chatId: PeerId; text: string | null; replyToMsgId: number | null; topicId?: number | null; date: number }) => void;
  /**
  Saves one chat's draft to Telegram and folds it locally at once. Never
  rejects: the next keystroke retries, and a refused save must not cost the
  reader their composer's focus. `topicId` above General addresses the
  draft to that topic; General and plain chats save the peer draft.
  */
  save: (chatId: PeerId, text: string, replyToId?: number, topicId?: number | null) => Promise<void>;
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

/**
The server map's key for one draft: the chat-and-topic key, with General
(`1`) and the plain peer draft sharing the plain key — the SPA never
addresses General by id, so the two are one draft here. A named topic above
General keeps its own key apart.
*/
function draftKey(chatId: PeerId, topicId: number | null | undefined): string {
  return chatThreadKey(chatId, topicId !== undefined && topicId !== null && topicId > 1 ? topicId : null);
}

export function useDrafts(): DraftsController {
  const [server, setServer] = useState<ReadonlyMap<string, DraftDto>>(new Map());
  const [local, setLocal] = useState<ReadonlyMap<string, LocalHold>>(new Map());

  const applySnapshot = useCallback((drafts: readonly DraftDto[]): void => {
    setServer(new Map(drafts.map((draft) => [draftKey(draft.chatId, draft.topicId), draft])));
  }, []);

  const applyEvent = useCallback(
    (update: { chatId: PeerId; text: string | null; replyToMsgId: number | null; topicId?: number | null; date: number }): void => {
      const key = draftKey(update.chatId, update.topicId);
      setServer((current) => {
        if (update.text === null) {
          if (!current.has(key)) return current;
          const next = new Map(current);
          next.delete(key);
          return next;
        }
        const next = new Map(current);
        next.set(key, {
          chatId: update.chatId,
          text: update.text,
          replyToMsgId: update.replyToMsgId,
          topicId: update.topicId ?? null,
          date: update.date,
        });
        return next;
      });
    },
    [],
  );

  const save = useCallback(async (chatId: PeerId, text: string, replyToId?: number, topicId?: number | null): Promise<void> => {
    const trimmed = text.trim();
    const key = draftKey(chatId, topicId);
    const namedTopic = topicId !== undefined && topicId !== null && topicId > 1 ? topicId : null;
    // Fold locally first: the preview and a reopen read this map, and the
    // bridge answer only confirms what the reader already sees.
    setServer((current) => {
      const next = new Map(current);
      if (trimmed.length === 0) {
        next.delete(key);
      } else {
        next.set(key, { chatId, text, replyToMsgId: replyToId ?? null, topicId: namedTopic, date: Date.now() });
      }
      return next;
    });
    try {
      await saveDraft({
        chatId,
        text: trimmed.length === 0 ? null : text,
        replyTo: replyToId,
        ...(namedTopic !== null && { topicId: namedTopic }),
      });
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
      const prefix = `${chatId}:`;
      let removed = false;
      const next = new Map(current);
      for (const key of current.keys()) {
        if (!key.startsWith(prefix)) {
          continue;
        }

        next.delete(key);
        removed = true;
      }
      return removed ? next : current;
    });
  }, []);

  const clear = useCallback((): void => {
    setServer(new Map());
    setLocal(new Map());
  }, []);

  return useMemo<DraftsController>(
    () => ({
      applySnapshot,
      forChat: (chatId, topicId) => server.get(draftKey(chatId, topicId)),
      forComments: (discussionChatId, rootId) => {
        const draft = server.get(draftKey(discussionChatId, null));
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
