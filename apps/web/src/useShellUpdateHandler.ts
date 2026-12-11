import { useCallback } from 'react';
import type { RefObject } from 'react';
import type { MeDto, PeerId, UpdateEvent } from './types';
import type { DraftsController } from './useDrafts';
import type { TypingController } from './useTypingIndicators';

/**
The shell's one socket fold, kept out of the shell itself so the account
plane stays under the file cap.

A chat removal owns its event: there is no thread or preview left to fold
into, so the row goes, an open thread retreats and the cached paints are
dropped before any other listener sees it. Everything else passes through
the comments, thread and dialog folds in turn.
*/
export interface ShellUpdateHandlerOptions {
  applyCommentUpdate: (update: UpdateEvent) => void;
  applyThreadUpdate: (update: UpdateEvent) => void;
  applyUpdate: (update: UpdateEvent, selectedId: PeerId | null) => void;
  pruneDeleted: (update: UpdateEvent) => void;
  pruneChatDeleted: (update: UpdateEvent) => void;
  applyLeft: (chatId: PeerId) => void;
  applyDeletedChat: (chatId: PeerId) => void;
  /**
  The drafts map: a live draft change folds into it ahead of the other
  folds, and a removed chat's draft goes with its row.
  */
  drafts: DraftsController;
  /**
  The typing map: a live composing change folds into it ahead of the other
  folds, a sent message clears its sender there, and a removed chat prunes
  its entries with its row.
  */
  typing: TypingController;
  /**
  Folds the account's edited profile into the shell's identity: the one
  event no thread, list or comments fold owns.
  */
  applyMe: (me: MeDto) => void;
  /**
  Folds a participant change into the shell's member-change counter: the
  open participant list re-reads its first page when the counter moves for
  its chat. The event carries the member whole; the list refetch is what
  keeps its rows in Telegram's own order.
  */
  applyChatMember: (update: Extract<UpdateEvent, { type: 'chat_member' }>) => void;
  /**
  Folds a topic service message (created, edited, closed, or the General
  topic shown or hidden) into the shell's topic-change counter: the open
  topics pane re-reads its first page when the counter moves for its chat.
  */
  applyTopicChange: (chatId: PeerId) => void;
  selectedRef: RefObject<PeerId | null>;
}

export function useShellUpdateHandler({
  applyCommentUpdate,
  applyThreadUpdate,
  applyUpdate,
  pruneDeleted,
  pruneChatDeleted,
  applyLeft,
  applyDeletedChat,
  drafts,
  typing,
  applyMe,
  applyChatMember,
  applyTopicChange,
  selectedRef,
}: ShellUpdateHandlerOptions): (update: UpdateEvent) => void {
  return useCallback(
    (update: UpdateEvent): void => {
      if (update.type === 'me') {
        applyMe(update.me);
        // Not a return: the dialogs and thread folds still rename the
        // account's own row and open Saved Messages thread from it.
      }
      if (update.type === 'left') {
        applyLeft(update.chatId);
        drafts.prune(update.chatId);
        typing.prune(update.chatId);
        return;
      }
      if (update.type === 'chat_deleted') {
        applyDeletedChat(update.chatId);
        drafts.prune(update.chatId);
        typing.prune(update.chatId);
        pruneChatDeleted(update);
        return;
      }
      if (update.type === 'chat_member') applyChatMember(update);
      if (
        update.type === 'new_message' &&
        (update.message.serviceAction?.kind === 'topic_created' || update.message.serviceAction?.kind === 'topic_edited')
      ) {
        applyTopicChange(update.message.chatId);
      }
      if (update.type === 'draft') drafts.applyEvent(update);
      typing.applyEvent(update);
      applyCommentUpdate(update);
      applyThreadUpdate(update);
      applyUpdate(update, selectedRef.current);
      pruneDeleted(update);
    },
    [
      applyCommentUpdate,
      applyThreadUpdate,
      applyUpdate,
      pruneDeleted,
      pruneChatDeleted,
      applyLeft,
      applyDeletedChat,
      drafts,
      typing,
      applyMe,
      applyChatMember,
      applyTopicChange,
      selectedRef,
    ],
  );
}
