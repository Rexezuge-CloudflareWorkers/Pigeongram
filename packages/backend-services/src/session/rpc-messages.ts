import { Long, SearchFilters } from '@mtcute/core';
import { readComments, resolveCommentTarget } from './comments';
import { toMessageDto, toPollDto } from './dto';
import { EngineError } from './errors';
import {
  clampInt,
  optionalAnswerIndexes,
  optionalInt,
  optionalMessageId,
  optionalRandomId,
  optionalScheduleDate,
  optionalText,
  optionalTopicId,
  requireBoolean,
  requireCallbackData,
  requireCaption,
  requireMessageId,
  requireMessageIds,
  requirePeerId,
  requireText,
  topicThreadFragment,
} from './params';
import { captionInputMedia } from './edit-media';
import { completeOldestAlbum, readTopicWindow, readWindow } from './history-window';
import { resolveReplyPreviews } from './reply-previews';
import type { PartialMethodTable } from './rpc-methods';

/**
The message half of the bridge: history windows, sends, forwards, reads,
reactions, votes, callback buttons and comment threads.

The window reads themselves live in `history-window.ts` (split out to stay
under the god-file cap): an anchored jump lands the post mid-page, and the
oldest album of a window is completed so its grid never renders a partial
row at the top edge.
*/
export const messagesRpcMethods = {
  getHistory: {
    readOnly: true,
    run: async (context, params) => {
      const chatId = requirePeerId(params.chatId);
      const limit = clampInt(params.limit, 1, 100, 50);
      const offsetId = optionalInt(params.offsetId);
      const offsetDate = optionalInt(params.offsetDate);
      // Only the newer direction is meaningful: the bridge has no forward
      // paging, so a positive skip would hide the messages next to a jump.
      const addOffset = clampInt(params.addOffset, -50, 0, 0);
      const anchorId = optionalInt(params.anchorId);
      const topicId = optionalTopicId(params.topicId);
      // A topic window reads through the thread-filtered search, whose
      // offset carries no date — `offsetDate` is dropped on that path only.
      const page =
        topicId === undefined
          ? await readWindow(context.client, chatId, { limit, offsetId, offsetDate, addOffset, anchorId })
          : await readTopicWindow(context.client, chatId, { limit, offsetId, addOffset, anchorId, topicId });
      const messages = await completeOldestAlbum(context.client, chatId, page, topicId);
      // Quotes complete on the first paint: the originals a page names but does
      // not contain are read here, inside the same event.
      const withPreviews = await resolveReplyPreviews(context.client, messages.map(toMessageDto));
      // mtcute answers newest-first; the bridge promises oldest-first.
      return { messages: withPreviews.toReversed() };
    },
  },

  sendMessage: {
    readOnly: false,
    run: async (context, params) => {
      const chatId = requirePeerId(params.chatId);
      const text = requireText(params.text);
      const replyTo = optionalMessageId(params.replyTo);
      const topicId = optionalTopicId(params.topicId);
      const randomId = optionalRandomId(params.randomId);
      const scheduleDate = optionalScheduleDate(params.scheduleDate);
      const message = await context.client.sendText(chatId, text, {
        ...topicThreadFragment(topicId),
        ...(replyTo !== undefined && { replyTo }),
        ...(randomId !== undefined && { randomId }),
        ...(scheduleDate !== undefined && { schedule: new Date(scheduleDate) }),
      });
      return { message: toMessageDto(message), ...(scheduleDate !== undefined && { scheduled: true }) };
    },
  },

  editMessage: {
    readOnly: false,
    run: async (context, params) => {
      const chatId = requirePeerId(params.chatId);
      const messageId = requireMessageId(params.messageId);
      const scheduleDate = optionalScheduleDate(params.scheduleDate);
      // The target decides the branch (see `edit-media.ts`): a text message
      // keeps the `requireText` bound, a media message takes caption rules
      // (1024 at most, empty clears) with its existing media passed back.
      const media = await captionInputMedia(context.client, chatId, messageId);
      const text = media === undefined ? requireText(params.text) : requireCaption(params.text);
      const message = await context.client.editMessage({
        chatId,
        message: messageId,
        text,
        ...(media !== undefined && { media }),
        ...(scheduleDate !== undefined && { scheduleDate: new Date(scheduleDate) }),
      });
      return { message: toMessageDto(message), ...(scheduleDate !== undefined && { scheduled: true }) };
    },
  },

  /**
  Reads a page of the chat's pinned messages, newest first.

  Telegram's pinned list is a search with the pinned filter, so this read
  shares the in-chat search's cursor and ordering. It is read-only and rides
  the chat screen's batch: the thread's banner and the pinned list open with
  the first page. Above General the same search is thread-filtered, so a
  topic thread's banner and list show only that topic's pins; General (or an
  absent topic) reads the whole chat's pins.
  */
  getPinnedMessages: {
    readOnly: true,
    run: async (context, params) => {
      const chatId = requirePeerId(params.chatId);
      const limit = clampInt(params.limit, 1, 100, 50);
      const offset = optionalInt(params.offsetId);
      const topicId = optionalTopicId(params.topicId);
      const found = await context.client.searchMessages({
        chatId,
        filter: SearchFilters.Pinned,
        limit,
        ...topicThreadFragment(topicId),
        ...(offset !== undefined && { offset }),
      });
      return { messages: found.map(toMessageDto), nextOffsetId: found.next };
    },
  },

  /**
  Pins one message in its chat, or unpins it. Telegram enforces the right —
  creator, `pin_messages` admin right, or the default permission — and the SPA
  gates the menu on `ChatDto.canPinMessages` so an obvious refusal is never
  offered. The result is folded by the requesting tab, and the engine echoes a
  `message_pinned` update because mtcute can swallow the call's own update.
  */
  setMessagePinned: {
    readOnly: false,
    run: async (context, params) => {
      const chatId = requirePeerId(params.chatId);
      const messageId = requireMessageId(params.messageId);
      const pinned = requireBoolean(params.pinned, 'pinned');
      if (pinned) await context.client.pinMessage({ chatId, message: messageId });
      else await context.client.unpinMessage({ chatId, message: messageId });
      return { chatId, messageId, pinned };
    },
  },

  forwardMessages: {
    readOnly: false,
    run: async (context, params) => {
      const chatId = requirePeerId(params.chatId);
      const toChatId = requirePeerId(params.toChatId);
      const messageIds = requireMessageIds(params.messageIds);
      const toTopicId = optionalTopicId(params.toTopicId);
      const forwarded = await context.client.forwardMessagesById({
        fromChatId: chatId,
        toChatId,
        messages: messageIds,
        // Forwarding takes mtcute's separate `toThreadId`, not the send-side
        // `threadId`, and only above General: General needs no addressing.
        ...(toTopicId !== undefined && toTopicId > 1 && { toThreadId: toTopicId }),
      });
      return { messages: forwarded.map(toMessageDto) };
    },
  },

  /**
  Deletes messages for both sides.

  Telegram's `revoke` is always on: a "delete for me" would only bind this
  session, and the message would come back if the session were ever re-created.
  The account's own messages are always deletable, and another member's only
  with the chat's `delete_messages` right, which Telegram enforces — the SPA
  gates the affordance on `ChatDto.canDeleteMessages`, this is the backstop.

  mtcute swallows the update its own call generates (it advances the pts
  quietly), so the requesting tab folds the returned ids itself and the engine
  broadcasts the same `deleted` event to the other tabs.
  */
  deleteMessages: {
    readOnly: false,
    run: async (context, params) => {
      const chatId = requirePeerId(params.chatId);
      const messageIds = requireMessageIds(params.messageIds);
      await context.client.deleteMessagesById(chatId, messageIds, { revoke: true });
      // The album ledger counts unread album members; a member that no longer
      // exists would keep subtracting from the badge, so the write path drops
      // it. A delete is already a write, so this stays off the read paths.
      context.albums.pruneDeleted(chatId, messageIds);
      return { chatId, messageIds };
    },
  },

  readHistory: {
    readOnly: false,
    run: async (context, params) => {
      const chatId = requirePeerId(params.chatId);
      const maxId = optionalInt(params.maxId);
      const topicId = optionalTopicId(params.topicId);
      // A topic read needs the watermark it stops at: the mark-everything
      // form (no maxId) must never fire from a topic view, where it would
      // mark the whole chat read. Per-topic scoping of the call itself is
      // unverified live — mtcute's `readHistory` takes no topic, so the
      // server's reading of a topic-scoped maxId is what settles it.
      if (topicId !== undefined && topicId > 1 && (maxId === undefined || maxId === 0)) {
        throw new EngineError('maxId is required to mark a forum topic read', 400);
      }
      if (maxId === undefined || maxId === 0) {
        await context.client.readHistory(chatId);
      } else {
        await context.client.readHistory(chatId, { maxId });
      }
      return {};
    },
  },

  sendReaction: {
    readOnly: false,
    run: async (context, params) => {
      const chatId = requirePeerId(params.chatId);
      const messageId = requireMessageId(params.messageId);
      const emoji = optionalText(params.emoji, 32, 'emoji');
      const customEmojiId = optionalText(params.customEmojiId, 32, 'customEmojiId');
      if (emoji !== undefined && customEmojiId !== undefined) {
        throw new EngineError('Provide emoji or customEmojiId, not both', 400);
      }
      let reaction: string | Long | null = emoji ?? null;
      if (customEmojiId !== undefined) {
        if (!/^\d+$/.test(customEmojiId)) {
          throw new EngineError('customEmojiId must be a decimal document id', 400);
        }
        reaction = Long.fromString(customEmojiId);
      }
      const message = await context.client.sendReaction({ chatId, message: messageId, emoji: reaction });
      return { message: message ? toMessageDto(message) : null };
    },
  },

  sendVote: {
    readOnly: false,
    run: async (context, params) => {
      const chatId = requirePeerId(params.chatId);
      const messageId = requireMessageId(params.messageId);
      const options = optionalAnswerIndexes(params.options);
      const poll = await context.client.sendVote({ chatId, message: messageId, options });
      return { poll: toPollDto(poll) };
    },
  },

  pressCallbackButton: {
    readOnly: false,
    run: async (context, params) => {
      const chatId = requirePeerId(params.chatId);
      const messageId = requireMessageId(params.messageId);
      const data = requireCallbackData(params.data);
      const answer = await context.client.getCallbackAnswer({ chatId, message: messageId, data });
      return {
        text: answer.message ?? null,
        alert: answer.alert === true,
        url: answer.url ?? null,
      };
    },
  },

  getPollResults: {
    readOnly: true,
    run: async (context, params) => {
      const chatId = requirePeerId(params.chatId);
      const messageId = requireMessageId(params.messageId);
      const poll = await context.client.getPollResults({ chatId, message: messageId });
      return { poll: toPollDto(poll) };
    },
  },

  getComments: {
    readOnly: true,
    run: async (context, params) => {
      const chatId = requirePeerId(params.chatId);
      const messageId = requireMessageId(params.messageId);
      const limit = clampInt(params.limit, 1, 100, 50);
      const offsetId = optionalInt(params.offsetId);
      const offsetDate = optionalInt(params.offsetDate);
      const { discussion, page, commands } = await readComments(context.client, {
        chatId,
        messageId,
        limit,
        ...(offsetId !== undefined && { offsetId }),
        ...(offsetDate !== undefined && { offsetDate }),
      });
      return {
        // Top-level comments reply to the thread root, whose quote is hidden;
        // passing it as ignored keeps the resolution from reading it on every
        // page of an ordinary thread.
        comments: await resolveReplyPreviews(
          context.client,
          page.comments.map(toMessageDto),
          discussion === null ? undefined : new Set([discussion.rootId]),
        ),
        count: page.count,
        discussionChatId: discussion?.chatId ?? null,
        discussionMessageId: discussion?.rootId ?? null,
        commands,
        ...(page.nextOffset && { nextOffsetId: page.nextOffset.id, nextOffsetDate: page.nextOffset.date }),
      };
    },
  },

  sendComment: {
    readOnly: false,
    run: async (context, params) => {
      const chatId = requirePeerId(params.chatId);
      const messageId = requireMessageId(params.messageId);
      const text = requireText(params.text);
      const replyTo = optionalMessageId(params.replyTo);
      const randomId = optionalRandomId(params.randomId);
      const { post, discussion } = await resolveCommentTarget(context.client, chatId, messageId, replyTo);
      if (replyTo === undefined) {
        // A top-level comment replies to the thread root. mtcute's
        // `commentText` resolves that root itself but takes the first message
        // of the thread-start window, which is a comment (or an album member)
        // once the window carries more than the root; resolve it here instead.
        // Without a thread yet, `commentText` covers the first comment
        // Telegram accepts through the channel.
        const message =
          discussion === null
            ? await context.client.commentText(post, text, { ...(randomId !== undefined && { randomId }) })
            : await context.client.sendText(discussion.peer, text, {
                replyTo: discussion.rootId,
                ...(randomId !== undefined && { randomId }),
              });
        return { message: toMessageDto(message) };
      }
      return {
        message: toMessageDto(
          await context.client.sendText(discussion!.peer, text, {
            replyTo,
            ...(randomId !== undefined && { randomId }),
          }),
        ),
      };
    },
  },
} as const satisfies PartialMethodTable;
