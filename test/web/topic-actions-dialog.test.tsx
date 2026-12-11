import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatDto, TopicDto } from '../../apps/web/src/types';

/**
The topic management dialog: create, rename, close, pin, move and delete,
every write answer-first — busy while in flight, a refusal toasting
through `onError` with the dialog staying open, and `onChanged` carrying
the bridge's word.
*/

const api = vi.hoisted(() => ({
  createTopic: vi.fn(),
  editTopic: vi.fn(),
  setTopicClosed: vi.fn(),
  setTopicPinned: vi.fn(),
  reorderPinnedTopics: vi.fn(),
  deleteTopicHistory: vi.fn(),
}));
vi.mock('../../apps/web/src/api', () => api);

const { TopicActionsDialog } = await import('../../apps/web/src/components/TopicActionsDialog');

const CHAT: ChatDto = {
  id: -100_123,
  kind: 'supergroup',
  title: 'Team Forum',
  username: 'teamforum',
  photo: null,
  canSendMessages: true,
  canDeleteMessages: true,
  canPinMessages: true,
  canLeave: true,
  canBlock: false,
  canSetAutoDelete: false,
  canEditProfile: false,
  isForum: true,
  canManageTopics: true,
  presence: null,
};

function topic(id: number, title: string, overrides: Partial<TopicDto> = {}): TopicDto {
  return {
    id,
    title,
    iconColor: null,
    isClosed: false,
    isPinned: false,
    creatorId: null,
    creatorName: null,
    date: 1_700_000_000_000,
    lastMessage: null,
    lastReadInboxId: 0,
    unreadCount: 0,
    unreadMentionsCount: 0,
    draftText: null,
    ...overrides,
  };
}

const NEWS = topic(10, 'News');
const PINNED_A = topic(11, 'Alpha', { isPinned: true });
const PINNED_B = topic(12, 'Beta', { isPinned: true });
const PINNED_C = topic(13, 'Gamma', { isPinned: true });
const TOPICS = [topic(1, ''), NEWS, PINNED_A, PINNED_B, PINNED_C];

interface RenderOptions {
  topic?: TopicDto | null;
  topics?: TopicDto[];
  onClose?: () => void;
  onChanged?: (topic?: TopicDto) => void;
  onError?: (message: string) => void;
}

function renderDialog(options: RenderOptions = {}): Required<RenderOptions> {
  const handlers = {
    topic: options.topic === undefined ? NEWS : options.topic,
    topics: options.topics ?? TOPICS,
    onClose: options.onClose ?? vi.fn(),
    onChanged: options.onChanged ?? vi.fn(),
    onError: options.onError ?? vi.fn(),
  };
  render(
    <TopicActionsDialog
      chat={CHAT}
      topic={handlers.topic}
      topics={handlers.topics}
      onClose={handlers.onClose}
      onChanged={handlers.onChanged}
      onError={handlers.onError}
      returnFocus={() => {}}
    />,
  );
  return handlers;
}

beforeEach(() => {
  vi.clearAllMocks();
  api.createTopic.mockResolvedValue({ topic: topic(99, 'Fresh') });
  api.editTopic.mockResolvedValue({ topic: topic(10, 'Renamed') });
  api.setTopicClosed.mockResolvedValue({ ok: true });
  api.setTopicPinned.mockResolvedValue({ ok: true });
  api.reorderPinnedTopics.mockResolvedValue({ ok: true });
  api.deleteTopicHistory.mockResolvedValue({ ok: true });
});

afterEach(cleanup);

describe('TopicActionsDialog create', () => {
  it('creates with the chosen colour, reports the fresh topic and closes', async () => {
    const handlers = renderDialog({ topic: null });

    fireEvent.change(screen.getByLabelText(/Topic Title/), { target: { value: 'Fresh' } });
    fireEvent.click(screen.getByRole('button', { name: 'Topic colour 16478047' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create Topic' }));

    await waitFor(() => expect(api.createTopic).toHaveBeenCalledWith({ chatId: CHAT.id, title: 'Fresh', iconColor: 16_478_047 }));
    await waitFor(() => expect(handlers.onChanged).toHaveBeenCalledWith(expect.objectContaining({ id: 99 })));
    expect(handlers.onClose).toHaveBeenCalledTimes(1);
  });

  it('disables Create until a title is typed', () => {
    renderDialog({ topic: null });

    expect(screen.getByRole('button', { name: 'Create Topic' })).toHaveProperty('disabled', true);
    fireEvent.change(screen.getByLabelText(/Topic Title/), { target: { value: 'Fresh' } });
    expect(screen.getByRole('button', { name: 'Create Topic' })).toHaveProperty('disabled', false);
  });

  it('keeps the dialog open and toasts when the create is refused', async () => {
    const handlers = renderDialog({ topic: null });
    api.createTopic.mockRejectedValue(new Error('CHAT_ADMIN_REQUIRED'));

    fireEvent.change(screen.getByLabelText(/Topic Title/), { target: { value: 'Fresh' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Topic' }));

    await waitFor(() => expect(handlers.onError).toHaveBeenCalledWith('CHAT_ADMIN_REQUIRED'));
    expect(handlers.onClose).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/Topic Title/)).toHaveProperty('value', 'Fresh');
  });
});

describe('TopicActionsDialog edit', () => {
  it('disables Save Title while the title is unchanged, then saves and stays open', async () => {
    const handlers = renderDialog();

    expect(screen.getByRole('button', { name: 'Save Title' })).toHaveProperty('disabled', true);
    fireEvent.change(screen.getByLabelText(/Topic Title/), { target: { value: 'Renamed' } });
    expect(screen.getByRole('button', { name: 'Save Title' })).toHaveProperty('disabled', false);
    fireEvent.click(screen.getByRole('button', { name: 'Save Title' }));

    await waitFor(() => expect(api.editTopic).toHaveBeenCalledWith({ chatId: CHAT.id, topicId: NEWS.id, title: 'Renamed' }));
    await waitFor(() => expect(handlers.onChanged).toHaveBeenCalledWith(expect.objectContaining({ title: 'Renamed' })));
    expect(handlers.onClose).not.toHaveBeenCalled();
  });

  it('offers no icon colours in edit mode', () => {
    renderDialog();

    expect(document.querySelector('[data-topic-icon-color]')).toBeNull();
  });

  it('closes and reopens a topic by its current state, staying open', async () => {
    const handlers = renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Close Topic' }));

    await waitFor(() => expect(api.setTopicClosed).toHaveBeenCalledWith({ chatId: CHAT.id, topicId: NEWS.id, closed: true }));
    await waitFor(() => expect(handlers.onChanged).toHaveBeenCalledWith());
    expect(handlers.onClose).not.toHaveBeenCalled();

    cleanup();
    renderDialog({ topic: topic(10, 'News', { isClosed: true }) });
    fireEvent.click(screen.getByRole('button', { name: 'Reopen Topic' }));
    await waitFor(() => expect(api.setTopicClosed).toHaveBeenCalledWith({ chatId: CHAT.id, topicId: NEWS.id, closed: false }));
  });

  it('pins and unpins a topic by its current state', async () => {
    renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Pin Topic' }));
    await waitFor(() => expect(api.setTopicPinned).toHaveBeenCalledWith({ chatId: CHAT.id, topicId: NEWS.id, pinned: true }));

    cleanup();
    renderDialog({ topic: topic(10, 'News', { isPinned: true }) });
    fireEvent.click(screen.getByRole('button', { name: 'Unpin Topic' }));
    await waitFor(() => expect(api.setTopicPinned).toHaveBeenCalledWith({ chatId: CHAT.id, topicId: NEWS.id, pinned: false }));
  });

  it('disables every control while a write is in flight', async () => {
    let resolveWrite: (value: { ok: true }) => void = () => {};
    api.setTopicClosed.mockImplementation(
      () =>
        new Promise<{ ok: true }>((resolve) => {
          resolveWrite = resolve;
        }),
    );
    const handlers = renderDialog();

    fireEvent.click(screen.getByRole('button', { name: 'Close Topic' }));

    expect(screen.getByRole('button', { name: 'Pin Topic' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: 'Delete Topic History' })).toHaveProperty('disabled', true);
    expect(handlers.onChanged).not.toHaveBeenCalled();

    resolveWrite({ ok: true });
    await waitFor(() => expect(handlers.onChanged).toHaveBeenCalledWith());
  });

  it('hides the close action for the General topic', () => {
    renderDialog({ topic: topic(1, ''), topics: TOPICS });

    expect(screen.queryByRole('button', { name: 'Close Topic' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reopen Topic' })).toBeNull();
  });
});

describe('TopicActionsDialog move', () => {
  it('moves a pinned topic within the pinned subsequence only', async () => {
    renderDialog({ topic: PINNED_B });
    fireEvent.click(screen.getByRole('button', { name: 'Move Up' }));

    await waitFor(() => expect(api.reorderPinnedTopics).toHaveBeenCalledWith({ chatId: CHAT.id, topicIds: [12, 11, 13] }));

    cleanup();
    renderDialog({ topic: PINNED_B });
    fireEvent.click(screen.getByRole('button', { name: 'Move Down' }));
    await waitFor(() => expect(api.reorderPinnedTopics).toHaveBeenLastCalledWith({ chatId: CHAT.id, topicIds: [11, 13, 12] }));
  });

  it('disables the moves at the ends of the pinned block and hides them when unpinned', () => {
    renderDialog({ topic: PINNED_A });
    expect(screen.getByRole('button', { name: 'Move Up' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: 'Move Down' })).toHaveProperty('disabled', false);

    cleanup();
    renderDialog({ topic: PINNED_C });
    expect(screen.getByRole('button', { name: 'Move Down' })).toHaveProperty('disabled', true);

    cleanup();
    renderDialog({ topic: NEWS });
    expect(screen.queryByRole('button', { name: 'Move Up' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Move Down' })).toBeNull();
  });
});

describe('TopicActionsDialog delete', () => {
  it('confirms inline in two steps before deleting, then closes', async () => {
    const handlers = renderDialog();

    fireEvent.click(screen.getByRole('button', { name: 'Delete Topic History' }));
    expect(screen.getByText('Delete This Topic And Its History?')).toBeDefined();
    expect(api.deleteTopicHistory).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(api.deleteTopicHistory).toHaveBeenCalledWith({ chatId: CHAT.id, topicId: NEWS.id }));
    await waitFor(() => expect(handlers.onChanged).toHaveBeenCalledWith());
    expect(handlers.onClose).toHaveBeenCalledTimes(1);
  });

  it('backs out of the inline confirmation without writing', () => {
    renderDialog();

    fireEvent.click(screen.getByRole('button', { name: 'Delete Topic History' }));
    expect(screen.getByText('Delete This Topic And Its History?')).toBeDefined();
    // The confirmation's own Cancel comes first in the DOM (the footer's
    // Cancel, which would close the dialog, is still there too).
    const cancels = screen.getAllByRole('button', { name: 'Cancel' });
    fireEvent.click(cancels[0]);

    expect(screen.queryByText('Delete This Topic And Its History?')).toBeNull();
    expect(api.deleteTopicHistory).not.toHaveBeenCalled();
  });
});
