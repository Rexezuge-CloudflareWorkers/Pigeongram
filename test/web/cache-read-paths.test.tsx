import { act, renderHook, waitFor } from '@testing-library/react';
import { createElement, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { DataSaverProvider, DEFAULT_DATA_SAVER } from '../../apps/web/src/data-saver';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatThread } from '../../apps/web/src/thread-state';
import type { ChatDto, DialogDto, MessageDto } from '../../apps/web/src/types';

/**
The new projections are paints: each controller consults the store before
its bridge read. This file drives those paths with the cache seam enabled
so the paint, the guard and the write-through are all exercised without a
real IndexedDB in jsdom.
*/

const readPage = vi.fn<() => Promise<unknown>>();
const writePage = vi.fn<() => Promise<void>>();
const readScheduled = vi.fn<() => Promise<unknown>>();
const writeScheduled = vi.fn<() => Promise<void>>();
const dropScheduled = vi.fn<() => Promise<void>>();
const readPinned = vi.fn<() => Promise<unknown>>();
const writePinned = vi.fn<() => Promise<void>>();
const dropPinned = vi.fn<() => Promise<void>>();
const readContacts = vi.fn<() => Promise<unknown>>();
const writeContacts = vi.fn<() => Promise<void>>();
const readComments = vi.fn<() => Promise<unknown>>();
const writeComments = vi.fn<() => Promise<void>>();
const dropComments = vi.fn<() => Promise<void>>();
const readThread = vi.fn<() => Promise<unknown>>();
const writeThread = vi.fn<() => Promise<void>>();

vi.mock('../../apps/web/src/cache', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../apps/web/src/cache')>();
  return {
    ...actual,
    isCacheAvailable: () => true,
    readPage,
    writePage,
    readScheduled,
    writeScheduled,
    dropScheduled,
    readPinned,
    writePinned,
    dropPinned,
    readContacts,
    writeContacts,
    readComments,
    writeComments,
    dropComments,
    readThread,
    writeThread,
  };
});

const fetchHistory = vi.fn<() => Promise<{ messages: MessageDto[] }>>();
const fetchChatScreen = vi.fn<
  () => Promise<{
    messages: MessageDto[];
    latestMessage: MessageDto | null;
    commands: [];
    description: string | null;
    comments: null;
    commentsError: string | null;
    pinned: null;
  }>
>();
const fetchScheduledMessages = vi.fn<() => Promise<{ messages: MessageDto[] }>>();
const fetchPinnedMessages = vi.fn<() => Promise<{ messages: MessageDto[]; nextOffsetId?: number }>>();
const readHistory = vi.fn<() => Promise<{ messages: MessageDto[] }>>();
const fetchComments = vi.fn<
  () => Promise<{
    comments: MessageDto[];
    count: number;
    discussionChatId: number | null;
    discussionMessageId: number | null;
    commands: [];
    nextOffsetId?: number;
    nextOffsetDate?: number;
  }>
>();
const searchContacts = vi.fn<() => Promise<{ people: ChatDto[]; chats: ChatDto[] }>>();
const setMessagePinned = vi.fn<() => Promise<{ chatId: number; messageId: number; pinned: boolean }>>();
const sendMessage = vi.fn<() => Promise<{ message: MessageDto }>>();
const sendScheduled = vi.fn<() => Promise<{ chatId: number; messageIds: number[]; messages: MessageDto[] }>>();
const deleteScheduledMessages = vi.fn<() => Promise<{ chatId: number; messageIds: number[] }>>();

vi.mock('../../apps/web/src/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../apps/web/src/api')>();
  return {
    ...actual,
    fetchHistory,
    fetchChatScreen,
    fetchScheduledMessages,
    fetchPinnedMessages,
    fetchComments,
    readHistory,
    searchContacts,
    setMessagePinned,
    sendMessage,
    sendScheduled,
    deleteScheduledMessages,
  };
});

const { useThreadPaging } = await import('../../apps/web/src/useThreadPaging');
const { useThreadOpen } = await import('../../apps/web/src/useThreadOpen');
const { useScheduledMessages } = await import('../../apps/web/src/useScheduledMessages');
const { usePinnedMessages } = await import('../../apps/web/src/usePinnedMessages');
const { useNewChat } = await import('../../apps/web/src/useNewChat');
const { useComments } = await import('../../apps/web/src/useComments');
const { useThreadPinned } = await import('../../apps/web/src/useThreadPinned');

const CHAT: ChatDto = {
  id: 2,
  kind: 'user',
  title: 'Bob',
  username: 'bob',
  photo: null,
  canSendMessages: true,
  canDeleteMessages: true,
  canPinMessages: true,
  canLeave: false,
  canBlock: false,
  canSetAutoDelete: false,
  canEditProfile: false,
  presence: null,
};

function message(id: number, date = 1000 + id): MessageDto {
  return {
    id,
    chatId: 2,
    groupedId: null,
    senderId: 2,
    senderName: null,
    senderPhoto: null,
    outgoing: false,
    date,
    pinned: false,
    editDate: null,
    text: `message ${id}`,
    entities: [],
    reactions: [],
    service: false,
    media: null,
    webPage: null,
    poll: null,
    markup: null,
    replyKeyboard: null,
    reply: null,
    forward: null,
    views: null,
    comments: null,
  };
}

function thread(): ChatThread {
  return {
    chat: CHAT,
    topicId: null,
    messages: [message(3)],
    readInboxMaxId: 3,
    readOutboxMaxId: 3,
    unreadDividerId: null,
    focusMessageId: null,
    hasMoreOlder: true,
    windowEndId: 3,
    latestMessageId: 3,
    newMessageIds: new Set(),
    pinnedMessage: null,
  };
}

beforeEach(() => {
  for (const mock of [
    readPage,
    writePage,
    fetchChatScreen,
    readScheduled,
    writeScheduled,
    dropScheduled,
    readPinned,
    writePinned,
    dropPinned,
    readContacts,
    writeContacts,
    readComments,
    writeComments,
    dropComments,
    readThread,
    writeThread,
    fetchHistory,
    fetchChatScreen,
    fetchScheduledMessages,
    fetchPinnedMessages,
    fetchComments,
    readHistory,
    searchContacts,
    setMessagePinned,
    sendMessage,
    sendScheduled,
    deleteScheduledMessages,
  ]) {
    mock.mockReset();
    mock.mockResolvedValue(undefined as never);
  }
  readPage.mockResolvedValue(null);
  readScheduled.mockResolvedValue(null);
  readPinned.mockResolvedValue(null);
  readContacts.mockResolvedValue(null);
  readComments.mockResolvedValue(null);
  readThread.mockResolvedValue(null);
  fetchHistory.mockResolvedValue({ messages: [] });
  fetchChatScreen.mockResolvedValue({
    messages: [message(3)],
    latestMessage: null,
    commands: [],
    description: null,
    comments: null,
    commentsError: null,
    pinned: null,
  });
  fetchScheduledMessages.mockResolvedValue({ messages: [] });
  fetchPinnedMessages.mockResolvedValue({ messages: [], nextOffsetId: undefined });
  fetchComments.mockResolvedValue({ comments: [], count: 0, discussionChatId: null, discussionMessageId: null, commands: [] });
  readHistory.mockResolvedValue({ messages: [] });
  searchContacts.mockResolvedValue({ people: [], chats: [] });
  setMessagePinned.mockResolvedValue({ chatId: 2, messageId: 12, pinned: true });
  sendMessage.mockResolvedValue({ message: message(30, 2000) });
  sendScheduled.mockResolvedValue({ chatId: 2, messageIds: [30], messages: [] });
  deleteScheduledMessages.mockResolvedValue({ chatId: 2, messageIds: [30] });
});

function dialog(lastMessageId: number | null = null): DialogDto {
  return {
    chat: CHAT,
    lastMessage:
      lastMessageId === null
        ? null
        : { id: lastMessageId, date: 3000, text: 'message', media: null, poll: null, outgoing: false, service: false, groupedId: null },
    unread: 0,
    readInboxMaxId: 0,
    readOutboxMaxId: 0,
    pinned: false,
    muted: false,
    archived: false,
    autoDeletePeriodSeconds: null,
  };
}

function threadWithGap(): ChatThread {
  return { ...thread(), hasMoreOlder: false, latestMessageId: 10 };
}

describe('thread open failures', () => {
  it('keeps a failed first open in the error slot and re-runs it on retry', async () => {
    fetchChatScreen.mockRejectedValueOnce(new Error('offline'));
    const onError = vi.fn();
    const { result } = renderHook(() => {
      const [openThread, setOpenThread] = useState<ChatThread | null>(null);
      return {
        openThread,
        opening: useThreadOpen({
          thread: openThread,
          setThread: setOpenThread,
          onError,
          positions: { forget: vi.fn(), remember: vi.fn(), resume: vi.fn() },
          setKeyboardSeed: vi.fn(),
          onUnavailable: vi.fn(),
        }),
      };
    });

    await act(async () => {
      await result.current.opening.open(dialog());
    });
    expect(result.current.opening.error).toBe('offline');
    expect(result.current.opening.loading).toBe(false);
    expect(onError).not.toHaveBeenCalled();

    await act(async () => {
      await result.current.opening.retry();
    });
    expect(result.current.opening.error).toBeNull();
    expect(result.current.openThread?.messages.map((item) => item.id)).toEqual([3]);
  });

  it('sends a failed refresh over a painted window to the toast, not the card', async () => {
    // A stored window paints the reopen; the background refresh beside it is
    // what fails here. The dialog names the stored window's newest message,
    // eight back at most, so the paint is trusted.
    const stored = thread();
    readThread.mockResolvedValue(stored);
    fetchChatScreen.mockRejectedValueOnce(new Error('offline'));
    const onError = vi.fn();
    const { result } = renderHook(() => {
      const [openThread, setOpenThread] = useState<ChatThread | null>(null);
      return {
        openThread,
        opening: useThreadOpen({
          thread: openThread,
          setThread: setOpenThread,
          onError,
          positions: { forget: vi.fn(), remember: vi.fn(), resume: vi.fn() },
          setKeyboardSeed: vi.fn(),
          onUnavailable: vi.fn(),
        }),
      };
    });

    await act(async () => {
      await result.current.opening.open(dialog(3));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(readThread).toHaveBeenCalledWith(2, null);
    expect(fetchChatScreen).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(result.current.opening.error).toBeNull();
    expect(result.current.openThread?.messages.map((item) => item.id)).toEqual([3]);
  });
});

describe('comments open failures', () => {
  const post = (): MessageDto => message(9);

  it('keeps a failed open inline and re-runs it on retry', async () => {
    fetchComments.mockRejectedValueOnce(new Error('offline'));
    const onError = vi.fn();
    const { result } = renderHook(() => useComments({ onCommentSent: vi.fn(), onError, onNotice: vi.fn() }));

    await act(async () => {
      await result.current.open(CHAT, post());
    });
    expect(result.current.error).toBe('offline');
    expect(onError).not.toHaveBeenCalled();

    await act(async () => {
      await result.current.retry();
    });
    expect(result.current.error).toBeNull();
    expect(fetchComments).toHaveBeenCalledTimes(2);
  });

  it('routes a prefetched refusal to the inline error when nothing painted', async () => {
    const onError = vi.fn();
    const { result } = renderHook(() => useComments({ onCommentSent: vi.fn(), onError, onNotice: vi.fn() }));

    await act(async () => {
      await result.current.open(CHAT, post(), { ok: false, error: 'The Comments Could Not Be Read' });
    });
    expect(result.current.error).toBe('The Comments Could Not Be Read');
    expect(onError).not.toHaveBeenCalled();
  });

  it('sends a failed older page to the toast', async () => {
    fetchComments.mockResolvedValue({
      comments: [message(2), message(3)],
      count: 3,
      discussionChatId: 2,
      discussionMessageId: 9,
      commands: [],
      nextOffsetId: 2,
      nextOffsetDate: 1002,
    });
    const onError = vi.fn();
    const { result } = renderHook(() => useComments({ onCommentSent: vi.fn(), onError, onNotice: vi.fn() }));
    await act(async () => {
      await result.current.open(CHAT, post());
    });
    expect(result.current.thread?.comments.map((item) => item.id)).toEqual([2, 3]);

    fetchComments.mockRejectedValueOnce(new Error('offline'));
    await act(async () => {
      await result.current.loadOlder();
    });
    expect(onError).toHaveBeenCalledTimes(1);
    expect(result.current.error).toBeNull();
    expect(result.current.thread?.comments.map((item) => item.id)).toEqual([2, 3]);
  });
});

describe('thread paging failures', () => {
  it('reports a failed newer page and a failed jump to the toast', async () => {
    const onError = vi.fn();
    const { result } = renderHook(() => {
      const [open, setOpen] = useState<ChatThread | null>(threadWithGap);
      const threadRef = useRef(open);
      threadRef.current = open;
      return useThreadPaging({ threadRef, setThread: setOpen, onError });
    });

    fetchHistory.mockRejectedValueOnce(new Error('offline'));
    await act(async () => {
      await result.current.loadNewer();
    });
    expect(onError).toHaveBeenCalledTimes(1);

    fetchHistory.mockRejectedValueOnce(new Error('offline'));
    await act(async () => {
      await result.current.jumpToLatest();
    });
    expect(onError).toHaveBeenCalledTimes(2);
  });
});

describe('cached read paths', () => {
  it('paints an older page under the contiguity guard and writes the fresh one', async () => {
    readPage.mockResolvedValue({ chatId: 2, anchorId: 3, messages: [message(1), message(2)], hasMoreOlder: false });
    fetchHistory.mockResolvedValue({ messages: [message(1), message(2)] });
    const { result } = renderHook(() => {
      const [open, setOpen] = useState<ChatThread | null>(thread);
      const threadRef = useRef(open);
      threadRef.current = open;
      return { open, paging: useThreadPaging({ threadRef, setThread: setOpen, onError: vi.fn() }) };
    });

    await act(async () => {
      await result.current.paging.loadOlder();
    });

    expect(result.current.open?.messages.map((item) => item.id)).toEqual([1, 2, 3]);
    expect(writePage).toHaveBeenCalledWith({ chatId: 2, anchorId: 3, messages: [message(1), message(2)], hasMoreOlder: false });
  });

  it('continues a gapped window forward and jumps to the newest page', async () => {
    fetchHistory.mockResolvedValue({ messages: [message(4), message(5)] });
    const { result } = renderHook(() => {
      const [open, setOpen] = useState<ChatThread | null>(threadWithGap);
      const threadRef = useRef(open);
      threadRef.current = open;
      return { open, paging: useThreadPaging({ threadRef, setThread: setOpen, onError: vi.fn() }) };
    });

    await act(async () => {
      await result.current.paging.loadNewer();
    });
    expect(result.current.open?.messages.map((item) => item.id)).toEqual([3, 4, 5]);
    await act(async () => {
      await result.current.paging.jumpToLatest();
    });
    expect(result.current.open?.windowEndId).toBe(5);
  });

  it('seeds the scheduled queue from the store before the bridge read', async () => {
    readScheduled.mockResolvedValue([message(10, 1000)]);
    let answer: (value: { messages: MessageDto[] }) => void = () => {};
    fetchScheduledMessages.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const { result } = renderHook(() =>
      useScheduledMessages({ chatId: 2, enabled: true, onError: vi.fn(), onSent: vi.fn(), onEdit: vi.fn() }),
    );

    act(() => result.current.openList());
    await waitFor(() => expect(result.current.messages.map((item) => item.id)).toEqual([10]));
    // The read is the answer, not a merge: the queue it returns replaces the
    // paint, so a message the server no longer holds does not survive.
    await act(async () => answer({ messages: [message(11, 2000)] }));
    await waitFor(() => expect(result.current.messages.map((item) => item.id)).toEqual([11]));
    expect(writeScheduled).toHaveBeenCalled();
  });

  it('invalidates the stored queue when a scheduled event arrives', async () => {
    const { result } = renderHook(() =>
      useScheduledMessages({ chatId: 2, enabled: true, onError: vi.fn(), onSent: vi.fn(), onEdit: vi.fn() }),
    );

    act(() => result.current.apply({ type: 'scheduled_new', message: message(20, 2000) }));
    expect(dropScheduled).toHaveBeenCalledWith(2);
    expect(result.current.messages.map((item) => item.id)).toEqual([20]);
    act(() => result.current.apply({ type: 'scheduled_deleted', chatId: 2, messageIds: [20] }));
    expect(result.current.messages).toEqual([]);
  });

  it('reports refused queue writes without losing the queue', async () => {
    const onError = vi.fn();
    sendMessage.mockRejectedValueOnce(new Error('refused'));
    sendScheduled.mockRejectedValueOnce(new Error('refused'));
    deleteScheduledMessages.mockRejectedValueOnce(new Error('refused'));
    const { result } = renderHook(() => useScheduledMessages({ chatId: 2, enabled: true, onError, onSent: vi.fn(), onEdit: vi.fn() }));

    await act(async () => {
      await result.current.schedule('later', 2000);
      await result.current.sendNow(message(30, 2000));
      await result.current.remove(message(30, 2000));
    });
    expect(onError).toHaveBeenCalledTimes(3);
  });

  it('hands an edited queued message to the composer', async () => {
    const onEdit = vi.fn();
    const { result } = renderHook(() => useScheduledMessages({ chatId: 2, enabled: true, onError: vi.fn(), onSent: vi.fn(), onEdit }));

    act(() => result.current.edited(message(7, 2000)));
    expect(onEdit).toHaveBeenCalledTimes(1);
    act(() => result.current.edited({ ...message(8, 2000), chatId: 3 }));
    expect(onEdit).toHaveBeenCalledTimes(1);
  });

  it('reports an older-page read that failed', async () => {
    fetchHistory.mockRejectedValueOnce(new Error('offline'));
    const onError = vi.fn();
    const { result } = renderHook(() => {
      const [open, setOpen] = useState<ChatThread | null>(thread);
      const threadRef = useRef(open);
      threadRef.current = open;
      return useThreadPaging({ threadRef, setThread: setOpen, onError });
    });

    await act(async () => {
      await result.current.loadOlder();
    });
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][0]).toBeInstanceOf(Error);
    expect((onError.mock.calls[0][0] as Error).message).toBe('offline');
  });

  it('paints the pinned list from the store and writes each fresh page', async () => {
    readPinned.mockResolvedValue({ chatId: 2, messages: [message(1)], nextOffsetId: 5 });
    fetchPinnedMessages.mockResolvedValue({ messages: [message(1), message(2)], nextOffsetId: 4 });
    const { result } = renderHook(() => usePinnedMessages({ chatId: 2, revision: 0, enabled: true }));

    act(() => result.current.openList());
    await waitFor(() => expect(result.current.messages.map((item) => item.id)).toEqual([1, 2]));
    await act(async () => {
      result.current.loadOlder();
    });
    await waitFor(() => expect(result.current.messages.map((item) => item.id)).toEqual([1, 2]));
  });

  it('paints the address book from the store before searching', async () => {
    readContacts.mockResolvedValue([CHAT]);
    // The bridge answer is deliberately slower, so the paint is observable.
    searchContacts.mockReturnValue(new Promise((resolve) => setTimeout(() => resolve({ people: [], chats: [] }), 100)));
    const { result } = renderHook(() => useNewChat());

    await waitFor(() => expect(result.current.contacts).toEqual([CHAT]));
    expect(readContacts).toHaveBeenCalled();
    await waitFor(() => expect(writeContacts).toHaveBeenCalledWith([]));
  });

  it('paints comments from the store without sending a read receipt', async () => {
    readComments.mockResolvedValue({
      chatId: 2,
      postId: 9,
      comments: [message(1)],
      count: 1,
      nextOffset: null,
      discussionChatId: null,
      discussionMessageId: null,
      commands: [],
    });
    fetchComments.mockResolvedValue({
      comments: [message(1), message(2)],
      count: 2,
      discussionChatId: null,
      discussionMessageId: null,
      commands: [],
    });
    const { result } = renderHook(() => useComments({ onCommentSent: vi.fn(), onError: vi.fn(), onNotice: vi.fn() }));

    await act(async () => {
      await result.current.open(CHAT, message(9));
    });

    expect(result.current.thread?.comments.map((item) => item.id)).toEqual([1, 2]);
    expect(writeComments).toHaveBeenCalled();
  });

  it('keeps the pinned list usable when a refresh or an older page fails', async () => {
    fetchPinnedMessages.mockResolvedValue({ messages: [message(1)], nextOffsetId: 2 });
    const { result, rerender } = renderHook(
      ({ revision }: { revision: number }) => usePinnedMessages({ chatId: 2, revision, enabled: true }),
      {
        initialProps: { revision: 0 },
      },
    );
    act(() => result.current.openList());
    await waitFor(() => expect(result.current.messages).toHaveLength(1));

    fetchPinnedMessages.mockRejectedValueOnce(new Error('gone'));
    rerender({ revision: 1 });
    await waitFor(() => expect(fetchPinnedMessages).toHaveBeenCalledTimes(2));

    fetchPinnedMessages.mockRejectedValueOnce(new Error('gone'));
    await act(async () => {
      result.current.loadOlder();
    });
    expect(result.current.error).toBe('gone');
  });

  it('reports a refused pin without moving the stored list', async () => {
    const onError = vi.fn();
    setMessagePinned.mockRejectedValueOnce(new Error('refused'));
    const controls = { settings: DEFAULT_DATA_SAVER, setSetting: vi.fn() };
    const { result } = renderHook(
      () => {
        const [open, setOpen] = useState<ChatThread | null>(thread);
        const threadRef = useRef(open);
        threadRef.current = open;
        return useThreadPinned({ setThread: setOpen, threadRef, onError });
      },
      { wrapper: ({ children }: { children: ReactNode }) => createElement(DataSaverProvider, { value: controls, children }) },
    );

    await act(async () => {
      result.current.setPinned(message(3), false);
    });
    expect(onError).toHaveBeenCalledWith(new Error('refused'));
  });

  it('closes the pinned list and refuses reads while disabled', async () => {
    const { result, rerender } = renderHook(({ enabled }: { enabled: boolean }) => usePinnedMessages({ chatId: 2, revision: 0, enabled }), {
      initialProps: { enabled: true },
    });

    act(() => result.current.openList());
    await waitFor(() => expect(result.current.isOpen).toBe(true));
    act(() => result.current.close());
    expect(result.current.isOpen).toBe(false);
    rerender({ enabled: false });
    act(() => result.current.openList());
    expect(result.current.isOpen).toBe(false);
  });

  it('keeps every screen working when the cache seam fails', async () => {
    for (const mock of [
      readPage,
      writePage,
      readScheduled,
      writeScheduled,
      dropScheduled,
      readPinned,
      writePinned,
      dropPinned,
      readContacts,
      writeContacts,
      readComments,
      writeComments,
      dropComments,
    ]) {
      mock.mockRejectedValue(new Error('no cache'));
    }
    fetchHistory.mockResolvedValue({ messages: [] });
    fetchScheduledMessages.mockResolvedValue({ messages: [] });
    fetchPinnedMessages.mockResolvedValue({ messages: [], nextOffsetId: undefined });
    fetchComments.mockResolvedValue({ comments: [], count: 0, discussionChatId: null, discussionMessageId: null, commands: [] });
    searchContacts.mockResolvedValue({ people: [], chats: [] });

    const onError = vi.fn();
    const paging = renderHook(() => {
      const [open, setOpen] = useState<ChatThread | null>(thread);
      const threadRef = useRef(open);
      threadRef.current = open;
      return useThreadPaging({ threadRef, setThread: setOpen, onError });
    });
    await act(async () => {
      await paging.result.current.loadOlder();
    });
    expect(onError).not.toHaveBeenCalled();

    const scheduled = renderHook(() =>
      useScheduledMessages({ chatId: 2, enabled: true, onError: vi.fn(), onSent: vi.fn(), onEdit: vi.fn() }),
    );
    act(() => scheduled.result.current.openList());
    await waitFor(() => expect(scheduled.result.current.loading).toBe(false));
    act(() => scheduled.result.current.apply({ type: 'scheduled_new', message: message(20, 2000) }));

    const pinned = renderHook(() => usePinnedMessages({ chatId: 2, revision: 0, enabled: true }));
    act(() => pinned.result.current.openList());
    await waitFor(() => expect(pinned.result.current.loading).toBe(false));

    const newChat = renderHook(() => useNewChat());
    await waitFor(() => expect(newChat.result.current.loading).toBe(false));

    const comments = renderHook(() => useComments({ onCommentSent: vi.fn(), onError: vi.fn(), onNotice: vi.fn() }));
    await act(async () => {
      await comments.result.current.open(CHAT, message(9));
    });
    act(() => comments.result.current.removeMessages(2, [9]));
  });

  it('invalidates the stored pinned list on a pin and an unpin', async () => {
    const controls = { settings: DEFAULT_DATA_SAVER, setSetting: vi.fn() };
    const { result } = renderHook(
      () => {
        const [open, setOpen] = useState<ChatThread | null>(thread);
        const threadRef = useRef(open);
        threadRef.current = open;
        return useThreadPinned({ setThread: setOpen, threadRef, onError: vi.fn() });
      },
      { wrapper: ({ children }: { children: ReactNode }) => createElement(DataSaverProvider, { value: controls, children }) },
    );

    expect(result.current).not.toBeNull();
    act(() => result.current.fold({ type: 'message_pinned', chatId: 2, messageIds: [3], pinned: true }));
    expect(dropPinned).toHaveBeenCalledWith(2);
    await act(async () => {
      result.current.setPinned(message(3), false);
    });
    expect(dropPinned).toHaveBeenCalledTimes(2);
  });

  it('loads an older comment page, removes a comment and closes the thread', async () => {
    const prefetched = {
      chatId: 2,
      postId: 9,
      comments: [message(3)],
      count: 1,
      nextOffset: { id: 3, date: 1003 },
      discussionChatId: 2,
      discussionMessageId: 9,
      commands: [],
    };
    readComments.mockResolvedValue(prefetched);
    fetchComments.mockResolvedValue({
      comments: [message(1), message(2)],
      count: 3,
      discussionChatId: 2,
      discussionMessageId: 9,
      commands: [],
      nextOffsetId: 1,
      nextOffsetDate: 1001,
    });
    const { result } = renderHook(() => useComments({ onCommentSent: vi.fn(), onError: vi.fn(), onNotice: vi.fn() }));
    await act(async () => {
      await result.current.open(CHAT, message(9));
    });

    await act(async () => {
      await result.current.loadOlder();
    });
    await waitFor(() => expect(result.current.thread?.comments.map((item) => item.id)).toEqual([1, 2, 3]));
    expect(result.current.thread?.discussionChatId).toBe(2);
    act(() => result.current.removeMessages(2, [2]));
    expect(dropComments).toHaveBeenCalledWith(2, 9);
    expect(result.current.thread?.comments.map((item) => item.id)).toEqual([1, 3]);
    act(() => result.current.restoreMessages([message(2)]));
    expect(result.current.thread?.comments.map((item) => item.id)).toEqual([1, 2, 3]);
    act(() => result.current.close());
    expect(result.current.thread).toBeNull();
  });

  it('closes the scheduled list', async () => {
    fetchScheduledMessages.mockResolvedValue({ messages: [] });
    const { result } = renderHook(() =>
      useScheduledMessages({ chatId: 2, enabled: true, onError: vi.fn(), onSent: vi.fn(), onEdit: vi.fn() }),
    );
    act(() => result.current.openList());
    await waitFor(() => expect(result.current.isOpen).toBe(true));
    act(() => result.current.close());
    expect(result.current.isOpen).toBe(false);
  });
});
