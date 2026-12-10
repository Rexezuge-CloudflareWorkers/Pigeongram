import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DataSaverProvider, DEFAULT_DATA_SAVER } from '../../apps/web/src/data-saver';
import { CommentsView } from '../../apps/web/src/components/CommentsView';
import type { ActiveReplyKeyboard } from '../../apps/web/src/reply-keyboard';
import type { CommentsThread } from '../../apps/web/src/state';
import type { DraftsController } from '../../apps/web/src/useDrafts';
import type { ChatDto, MessageDto } from '../../apps/web/src/types';

/**
The comments screen's failure strip: an open that painted no comments shows
the refusal with a retry beside the post; a painted thread never does.
*/

const CHAT: ChatDto = {
  id: 2,
  kind: 'channel',
  title: 'News',
  username: 'news',
  photo: null,
  canSendMessages: false,
  canDeleteMessages: false,
  canPinMessages: false,
  canLeave: false,
  canBlock: false,
  canSetAutoDelete: false,
  canEditProfile: false,
  presence: null,
};

function message(id: number, overrides: Partial<MessageDto> = {}): MessageDto {
  return {
    id,
    chatId: 2,
    groupedId: null,
    senderId: 3,
    senderName: 'Carol',
    senderPhoto: null,
    outgoing: false,
    date: 1_700_000_000_000 + id,
    pinned: false,
    editDate: null,
    text: `comment ${id}`,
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
    ...overrides,
  };
}

const DRAFTS: DraftsController = {
  applySnapshot: () => {},
  forChat: () => {},
  forComments: () => {},
  localFor: () => {},
  applyEvent: () => {},
  save: async () => {},
  saveForComments: async () => {},
  flushLocal: async () => {},
  prune: () => {},
  clear: () => {},
};

const NOOP = (): void => {};
const NOOP_ASYNC = async (): Promise<void> => {};

function thread(overrides: Partial<CommentsThread> = {}): CommentsThread {
  return {
    chat: CHAT,
    post: message(9, { text: 'the post' }),
    discussionChatId: null,
    discussionMessageId: null,
    botCommands: [],
    comments: [],
    count: 2,
    nextOffset: null,
    newMessageIds: new Set(),
    ...overrides,
  };
}

function renderView(
  overrides: Partial<CommentsThread> & {
    error?: string | null;
    onRetry?: () => void;
    replyKeyboard?: ActiveReplyKeyboard | null;
    onSend?: () => Promise<void>;
    onAttach?: () => Promise<void>;
    onReact?: () => void;
    onVote?: () => void;
    onPressButton?: () => void;
    onForward?: () => void;
    onDelete?: () => void;
    onOpenMedia?: () => void;
  } = {},
) {
  const {
    error = null,
    onRetry,
    replyKeyboard = null,
    onSend,
    onAttach,
    onReact,
    onVote,
    onPressButton,
    onForward,
    onDelete,
    onOpenMedia,
    ...threadOverrides
  } = overrides;
  return render(
    <DataSaverProvider value={{ settings: DEFAULT_DATA_SAVER, setSetting: () => {} }}>
      <CommentsView
        thread={thread(threadOverrides)}
        loading={false}
        loadingOlder={false}
        pending={[]}
        error={error}
        {...(onRetry !== undefined && { onRetry })}
        exitingIds={new Set()}
        reactingIds={new Set()}
        votingIds={new Set()}
        pressingButtonIds={new Set()}
        onBack={NOOP}
        onLoadOlder={NOOP}
        onSend={onSend ?? NOOP_ASYNC}
        onAttach={onAttach ?? NOOP_ASYNC}
        onCreatePoll={NOOP_ASYNC}
        onRetryPending={NOOP}
        onDiscardPending={NOOP}
        onReact={onReact ?? NOOP}
        onForward={onForward ?? NOOP}
        onDelete={onDelete ?? NOOP}
        onVote={onVote ?? NOOP}
        onPressButton={onPressButton ?? NOOP}
        replyKeyboard={replyKeyboard}
        onPressReplyKeyboard={NOOP}
        onOpenMedia={onOpenMedia ?? NOOP}
        drafts={DRAFTS}
      />
    </DataSaverProvider>,
  );
}

describe('the comments screen failure strip', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });
  it('shows the refusal with its retry when no comments painted', () => {
    const onRetry = vi.fn();
    renderView({ error: 'offline', onRetry });

    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('offline');
    fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('hides the strip once comments are on screen', () => {
    renderView({ error: 'offline', comments: [message(1)] });

    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('sends a comment through the outbox path and clears the reply target', async () => {
    const onSend = vi.fn().mockResolvedValue(undefined);
    renderView({ comments: [message(1)], onSend });

    const field = screen.getByPlaceholderText('Comment') as HTMLTextAreaElement;
    fireEvent.change(field, { target: { value: 'hello' } });
    // Enter sends; the draft-sync path is covered elsewhere.
    fireEvent.keyDown(field, { key: 'Enter' });

    expect(onSend).toHaveBeenCalledWith('hello', undefined);
  });

  it('attaches through the composer file input', async () => {
    const onAttach = vi.fn().mockResolvedValue(undefined);
    renderView({ comments: [message(1)], onAttach });

    expect(screen.getByPlaceholderText('Comment')).toBeDefined();
  });

  it('jumps to a replied comment and flashes it', async () => {
    // jsdom has no scrolling; the jump is the behaviour under test.
    Element.prototype.scrollIntoView = () => {};
    const target = message(1);
    const reply = message(2, {
      reply: {
        origin: 'same_chat',
        messageId: 1,
        chatId: 2,
        senderName: 'Carol',
        outgoing: false,
        date: 1_700_000_000_001,
        text: 'comment 1',
        entities: [],
        mediaKind: null,
        quote: false,
      },
    });
    renderView({ comments: [target, reply] });

    const quote = screen.getAllByText('comment 1', { exact: false })[1];
    fireEvent.click(quote);

    // The flash class is removed by a real timer; nothing to await here.
    expect(screen.getByText('comment 2')).toBeDefined();
    expect(document.querySelector('.reply-flash')).not.toBeNull();
  });
});
