import { useCallback, useEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { ServiceError } from '@rexezuge/errors';
import { failureText } from './failure';
import { fetchChatScreen } from './api';
import { isCacheAvailable, readThread, writeThread } from './cache';
import { useDataSaver } from './data-saver';
import { firstUnread } from './reading';
import { foldKeyboardSeed } from './reply-keyboard';
import { mergeMessages } from './state';
import { cachedOpen, mergeCacheRefresh, ThreadCache } from './thread-cache';
import type { OpenThreadResult } from './thread-controller';
import type { ThreadPositionMemory } from './thread-position';
import type { ChatThread } from './thread-state';
import { OPEN_LIMIT, supportsCommands, unreadWindow } from './thread-window';
import type { OpenThreadOptions } from './thread-window';
import type { BotCommandDto, ChatDto, DialogDto, MessageDto, PeerId } from './types';

/**
The opening half of the thread controller: the first read of a chat, the
cache a reopen paints from, and the read that revalidates it.

Split from `useThread` so the controller keeps the send and update half while
this one owns the opening state the view renders — the spinner, the failure,
the command menu. The cache is memory only and paints before the server
answers; the server stays the truth.
*/

interface UseThreadOpenOptions {
  thread: ChatThread | null;
  setThread: Dispatch<SetStateAction<ChatThread | null>>;
  /**
  Reports a background failure (a refresh over a painted window) to the
  shell's toast: the messages on screen are the truth, so the refusal is an
  interruption there, not a card.
  */
  onError: (failure: unknown) => void;
  positions: ThreadPositionMemory;
  /**
  Takes the newest markup-bearing message a read saw, or null when the open
  starts or is reset: the composer's reply keyboard follows it. The controller
  owns the state so a live message can advance it too.
  */
  setKeyboardSeed: (seed: MessageDto | null) => void;
  /**
  Reports a chat Telegram no longer offers to this account, once per open: the
  chat list drops the row, and the thread shows the unavailable card instead of
  a retry that cannot work.
  */
  onUnavailable: (chatId: PeerId) => void;
}

interface ThreadOpening {
  open: (dialog: DialogDto, options?: OpenThreadOptions) => Promise<OpenThreadResult>;
  /**
  Re-runs the last open, for the load-failed card's Try Again. Null once the
  open has been reset by a close.
  */
  retry: () => Promise<void>;
  /**
  Cancels an open in flight and clears the chat-specific answers, so a close
  or a newer open cannot be overwritten by a stale read.
  */
  reset: () => void;
  loading: boolean;
  error: string | null;
  setError: (message: string | null) => void;
  /**
  Whether the open chat answered `not_found`: Telegram does not offer it to
  this account any more (deleted, or the account left it). The view shows the
  unavailable card rather than an empty thread and a working composer.
  */
  unavailable: boolean;
  botCommands: readonly BotCommandDto[];
  description: string | null;
}

/**
Whether a failed read means the chat is gone rather than unreachable for a
moment. The engine answers Telegram's own refusals with a `not_found` status,
so this is the same fact the chat list acts on.
*/
function isUnavailable(failure: unknown): boolean {
  return failure instanceof ServiceError && failure.status === 404;
}

/**
The empty slash-command menu, before a chat is opened.
*/
const NO_COMMANDS: readonly BotCommandDto[] = [];

/**
The newest message a read carried that has a reply markup: the message whose
keyboard the chat currently shows. Null when the read held none.
*/
function keyboardCandidate(messages: readonly MessageDto[]): MessageDto | null {
  return messages.reduce<MessageDto | null>((seed, message) => foldKeyboardSeed(seed, message), null);
}

export function useThreadOpen({
  thread,
  setThread,
  onError,
  positions,
  setKeyboardSeed,
  onUnavailable,
}: UseThreadOpenOptions): ThreadOpening {
  const { loadPinnedMessages } = useDataSaver();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [botCommands, setBotCommands] = useState<readonly BotCommandDto[]>(NO_COMMANDS);
  const [description, setDescription] = useState<string | null>(null);
  const cache = useRef<ThreadCache | null>(null);
  if (cache.current === null) cache.current = new ThreadCache();
  // Every open takes a ticket: a slow read for a chat the reader already left
  // must not paint over the one they are in, and closing cancels too.
  const ticket = useRef(0);
  // The open itself, held in a ref so `retry` can re-run the latest one
  // without depending on the callback being rebuilt.
  const openRef = useRef<ThreadOpening['open'] | null>(null);
  // The last open, so the load-failed card can re-run it. Cleared with the
  // reset, so a retry after a close has nothing stale to send.
  const lastOpen = useRef<{ dialog: DialogDto; options?: OpenThreadOptions } | null>(null);
  // Whether a window is on screen for the chat being read: a failure over a
  // painted window is a toast, a failure over nothing is the card. `report`
  // runs from reads the ticket guards, so it reads the window the open
  // painted rather than the thread prop: the paint lands in the same tick as
  // the refresh it accompanies, and the prop does not follow until the
  // effect runs.
  const paintedRef = useRef<ChatThread | null>(null);

  /**
  Files a failed read: a chat Telegram no longer offers is not an error to
  retry, so it reports itself to the caller once and leaves the error slot
  empty for the card to explain. Any other refusal blocks only when nothing
  painted — over a cached window it is the shell's toast, and the messages
  stay.
  */
  const report = useCallback(
    (failure: unknown, chatId: PeerId): void => {
      if (isUnavailable(failure)) {
        setUnavailable(true);
        onUnavailable(chatId);
        return;
      }
      const open = paintedRef.current;
      if (open !== null && open.chat.id === chatId && open.messages.length > 0) {
        onError(failure);
        return;
      }
      setError(failureText(failure));
    },
    [onError, onUnavailable],
  );

  // The cache follows the open thread: a send, a read or a live message moves
  // the copy a reopen would paint, and `ThreadCache` refuses a window that does
  // not reach the newest message.
  useEffect(() => {
    if (thread === null) return;
    cache.current?.set(thread);
    if (!isCacheAvailable()) return;
    const timer = setTimeout(() => {
      void writeThread(thread);
    }, 500);
    return () => clearTimeout(timer);
  }, [thread]);

  const reset = useCallback((): void => {
    ticket.current += 1;
    lastOpen.current = null;
    setLoading(false);
    setError(null);
    setUnavailable(false);
    setBotCommands(NO_COMMANDS);
    setDescription(null);
    setKeyboardSeed(null);
  }, [setKeyboardSeed]);

  const retry = useCallback(async (): Promise<void> => {
    const last = lastOpen.current;
    if (last === null) return;
    await openRef.current?.(last.dialog, last.options);
  }, []);

  /**
  Reads the newest page beside a painted cache entry and folds it in. The same
  read refreshes the commands and description, so a bot's menu is not stale just
  because the window was.
  */
  const refresh = useCallback(
    async (
      chat: ChatDto,
      dialog: DialogDto,
      openingReadInboxMaxId: number,
      sequence: number,
      topicId: number | null = null,
    ): Promise<void> => {
      try {
        const screen = await fetchChatScreen(chat.id, null, {
          limit: OPEN_LIMIT,
          ...(topicId !== null && topicId > 0 && { topicId }),
          withCommands: supportsCommands(chat.kind),
          withPinned: loadPinnedMessages,
        });
        if (sequence !== ticket.current) return;
        setBotCommands(screen.commands);
        setDescription(screen.description);
        setKeyboardSeed(keyboardCandidate(screen.messages));
        setThread((current) => {
          if (!current || current.chat.id !== chat.id) return current;
          return { ...mergeCacheRefresh(current, screen.messages, dialog, openingReadInboxMaxId), pinnedMessage: screen.pinned };
        });
      } catch (failure) {
        if (sequence !== ticket.current) return;
        report(failure, chat.id);
      }
    },
    [setThread, setKeyboardSeed, report, loadPinnedMessages],
  );

  const open = useCallback(
    async (dialog: DialogDto, options?: OpenThreadOptions): Promise<OpenThreadResult> => {
      const chat = dialog.chat;
      const postId = options?.postId ?? null;
      const topicId = options?.topicId ?? null;
      const topicTitle = options?.topicTitle ?? null;
      // The watermark this open seeds: a topic handed over by the topics list
      // brings its own last-read id. A deep link names only the topic id, so
      // the dialog's chat-level watermark stands in there — it can overstate
      // how much of this topic was read, and the divider lands accordingly.
      const openingReadInboxMaxId = options?.topicReadInboxMaxId ?? dialog.readInboxMaxId;
      // A fresh read is a new session: only a comments detour keeps the
      // remembered position, because it leaves this thread open.
      positions.forget();
      lastOpen.current = { dialog, options };
      const sequence = ++ticket.current;
      // The menu and the empty-chat description belong to the chat being
      // opened, so the previous chat's answer must not survive a failed read.
      setError(null);
      setUnavailable(false);
      setBotCommands(NO_COMMANDS);
      setDescription(null);
      setKeyboardSeed(null);

      // A chat with unread messages opens at its own divider, not where the
      // last visit left it, and a linked post has its own landing rule: the
      // cache only serves a plain reopen.
      let cached = postId === null ? (cache.current?.get(chat.id, topicId, Date.now()) ?? null) : null;
      if (cached === null && postId === null && isCacheAvailable()) {
        // The persistent cache is the second level: an open in this session
        // paints from memory, a fresh load paints from IndexedDB. Both go
        // through the same rule, so a stale window is never trusted.
        cached = await readThread(chat.id, topicId);
        if (sequence !== ticket.current) return { messages: [], comments: null, commentsError: null };
      }
      const paintedRaw = cachedOpen(cached, dialog);
      const painted =
        paintedRaw === null
          ? null
          : {
              ...paintedRaw,
              topicId,
              topicTitle: topicTitle ?? paintedRaw.topicTitle ?? null,
              readInboxMaxId: options?.topicReadInboxMaxId ?? paintedRaw.readInboxMaxId,
            };
      if (painted !== null) {
        paintedRef.current = painted;
        setLoading(false);
        setThread(painted);
        setKeyboardSeed(keyboardCandidate(painted.messages));
        void refresh(chat, dialog, painted.readInboxMaxId, sequence, topicId);
        return { messages: painted.messages, comments: null, commentsError: null };
      }

      paintedRef.current = null;
      setThread({
        chat,
        topicId,
        topicTitle,
        messages: [],
        readInboxMaxId: openingReadInboxMaxId,
        readOutboxMaxId: dialog.readOutboxMaxId,
        unreadDividerId: null,
        focusMessageId: postId,
        hasMoreOlder: true,
        windowEndId: null,
        latestMessageId: dialog.lastMessage?.id ?? null,
        newMessageIds: new Set(),
        pinnedMessage: null,
      });
      setLoading(true);
      try {
        // A chat with unread messages opens at where reading stopped, not at
        // the newest page: the watermark anchors a window that reaches a little
        // way back for context and the rest of the page towards the unread
        // side. A large backlog can still extend past that page; forward paging
        // continues from the window's end.
        const unread =
          postId === null && (topicId === null ? dialog.unread > 0 : openingReadInboxMaxId > 0)
            ? unreadWindow(openingReadInboxMaxId)
            : null;
        // The window, the chat's slash commands and — when a post is named —
        // its comments are one request: the engine reads them at the same
        // time, where separate requests would queue behind each other. A
        // window around the unread divider is not the newest page, so the
        // newest message rides along for the reply keyboard.
        const screen = await fetchChatScreen(chat.id, postId, {
          limit: OPEN_LIMIT,
          ...(postId !== null && { anchorId: postId }),
          ...(unread !== null && unread),
          ...(topicId !== null && topicId > 0 && { topicId }),
          withCommands: supportsCommands(chat.kind),
          withLatest: unread !== null,
          withPinned: loadPinnedMessages,
        });
        if (sequence !== ticket.current) return { messages: [], comments: null, commentsError: null };
        setBotCommands(screen.commands);
        setDescription(screen.description);
        setKeyboardSeed(keyboardCandidate(screen.latestMessage === null ? screen.messages : [...screen.messages, screen.latestMessage]));
        const screenEnd = screen.messages.at(-1)?.id ?? null;
        // A live message can arrive while the window is in flight. If the
        // window was at the newest message when it was requested, those
        // messages continue it and are kept; otherwise they sit beyond the
        // backlog and wait for forward paging. An own send is the reader's own
        // action and stays either way, with the gap left for paging to fill;
        // an empty window has no range to be behind, so its messages stay too.
        const openedLatest = dialog.lastMessage?.id ?? null;
        const reachedAtOpen = screenEnd !== null && (openedLatest === null || screenEnd >= openedLatest);
        setThread((current) =>
          current && current.chat.id === chat.id
            ? {
                ...current,
                messages: mergeMessages(
                  screen.messages,
                  current.messages.filter((message) => reachedAtOpen || screenEnd === null || message.outgoing || message.id <= screenEnd),
                ),
                unreadDividerId: firstUnread(screen.messages, openingReadInboxMaxId)?.id ?? null,
                // A plain read starts at the newest message, so a short window
                // is the whole history. A jump window is anchored mid-history
                // and can be short without being the start, so it always has a
                // page to ask for until one comes back empty.
                hasMoreOlder: postId === null ? screen.messages.length >= OPEN_LIMIT : screen.messages.length > 0,
                windowEndId: reachedAtOpen ? Math.max(screenEnd ?? 0, current.latestMessageId ?? 0) : screenEnd,
                pinnedMessage: screen.pinned,
              }
            : current,
        );
        return { messages: screen.messages, comments: screen.comments, commentsError: screen.commentsError };
      } catch (failure) {
        if (sequence !== ticket.current) return { messages: [], comments: null, commentsError: failureText(failure) };
        report(failure, chat.id);
        return { messages: [], comments: null, commentsError: failureText(failure) };
      } finally {
        if (sequence === ticket.current) setLoading(false);
      }
    },
    [positions, refresh, setThread, setKeyboardSeed, report, loadPinnedMessages],
  );
  useEffect(() => {
    openRef.current = open;
  }, [open]);

  return { open, retry, reset, loading, error, setError, unavailable, botCommands, description };
}
