import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatDto, DialogDto, MessageDto, TopicDto } from '../../apps/web/src/types';

/**
The forward picker's forum stage: a forum destination swaps the chat list
for its topics, picking one completes the destination onto the ordinary
confirmation, and the forward carries that topic. A plain destination never
sees the stage.
*/

const api = vi.hoisted(() => ({
  fetchTopics: vi.fn(),
  avatarUrl: vi.fn(() => ''),
}));
vi.mock('../../apps/web/src/api', () => api);

const { ForwardPicker } = await import('../../apps/web/src/components/ForwardPicker');

function chat(id: number, title: string, overrides: Partial<ChatDto> = {}): ChatDto {
  return {
    id,
    kind: 'supergroup',
    title,
    username: null,
    photo: null,
    canSendMessages: true,
    canDeleteMessages: false,
    canPinMessages: true,
    canLeave: true,
    canBlock: false,
    canSetAutoDelete: false,
    canEditProfile: false,
    presence: null,
    ...overrides,
  };
}

function dialog(chatDto: ChatDto): DialogDto {
  return {
    chat: chatDto,
    lastMessage: null,
    unread: 0,
    readInboxMaxId: 0,
    readOutboxMaxId: 0,
    pinned: false,
    muted: false,
    archived: false,
    autoDeletePeriodSeconds: null,
  };
}

const FORUM = dialog(chat(-100_123, 'Team Forum', { isForum: true }));
const PLAIN = dialog(chat(3, 'Carol', { kind: 'user' }));
const MESSAGE = { id: 10, chatId: 2 } as unknown as MessageDto;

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

function page(topics: TopicDto[]): unknown {
  return { topics, count: topics.length, nextOffset: null };
}

function forwardMock(): ReturnType<typeof vi.fn<(dialog: DialogDto, toTopicId?: number) => Promise<void>>> {
  return vi.fn<(dialog: DialogDto, toTopicId?: number) => Promise<void>>().mockResolvedValue(undefined);
}

function renderPicker(onForward: ReturnType<typeof forwardMock>): void {
  render(<ForwardPicker messages={[MESSAGE]} dialogs={[FORUM, PLAIN]} onForward={onForward} onClose={() => {}} />);
}

async function openTopicsStage(): Promise<void> {
  fireEvent.click(screen.getByRole('button', { name: /Team Forum/ }));
  expect(await screen.findByText('Pick A Topic')).toBeDefined();
}

beforeEach(() => {
  vi.clearAllMocks();
  api.fetchTopics.mockResolvedValue(page([]));
});

afterEach(cleanup);

describe('ForwardPicker forum topics', () => {
  it('enters the topics stage for a forum destination and forwards into the picked topic', async () => {
    api.fetchTopics.mockResolvedValue(page([topic(1, ''), topic(10, 'News'), topic(11, 'Old Stuff', { isClosed: true })]));
    const onForward = forwardMock();
    renderPicker(onForward);

    await openTopicsStage();
    expect(await screen.findByText('General')).toBeDefined();
    expect(screen.getByText('News')).toBeDefined();
    expect(screen.getByText('Closed')).toBeDefined();
    expect(api.fetchTopics).toHaveBeenCalledWith({ chatId: FORUM.chat.id, limit: 100 });

    fireEvent.click(screen.getByRole('button', { name: /News/ }));
    expect(await screen.findByText('This Message Will Be Forwarded To Team Forum · News.')).toBeDefined();
    expect(onForward).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Forward' }));
    await waitFor(() => expect(onForward).toHaveBeenCalledWith(FORUM, 10));
  });

  it('sends General as topic 1', async () => {
    api.fetchTopics.mockResolvedValue(page([topic(1, ''), topic(10, 'News')]));
    const onForward = forwardMock();
    renderPicker(onForward);

    await openTopicsStage();
    fireEvent.click(await screen.findByRole('button', { name: /General/ }));
    expect(await screen.findByText('This Message Will Be Forwarded To Team Forum · General.')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Forward' }));
    await waitFor(() => expect(onForward).toHaveBeenCalledWith(FORUM, 1));
  });

  it('returns from the topics stage without selecting anything', async () => {
    api.fetchTopics.mockResolvedValue(page([topic(10, 'News')]));
    const onForward = forwardMock();
    renderPicker(onForward);

    await openTopicsStage();
    expect(await screen.findByText('News')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Back to destinations' }));

    expect(await screen.findByRole('searchbox', { name: 'Search chats' })).toBeDefined();
    expect(screen.getByRole('button', { name: /Team Forum/ })).toBeDefined();
    expect(screen.queryByText(/Will Be Forwarded To/)).toBeNull();
    expect(onForward).not.toHaveBeenCalled();
  });

  it('keeps a plain destination unchanged: no stage, no topic', async () => {
    const onForward = forwardMock();
    renderPicker(onForward);

    fireEvent.click(screen.getByRole('button', { name: /Carol/ }));

    expect(await screen.findByText('This Message Will Be Forwarded To Carol.')).toBeDefined();
    expect(api.fetchTopics).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Forward' }));
    await waitFor(() => expect(onForward).toHaveBeenCalledWith(PLAIN, undefined));
  });

  it('shows the topics read failure inline with a retry, back still available', async () => {
    api.fetchTopics.mockRejectedValueOnce(new Error('upstream'));
    const onForward = forwardMock();
    renderPicker(onForward);

    await openTopicsStage();
    expect(await screen.findByText('Topics Could Not Be Loaded.')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Back to destinations' })).toBeDefined();

    api.fetchTopics.mockResolvedValue(page([topic(10, 'News')]));
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('News')).toBeDefined();
    await waitFor(() => expect(api.fetchTopics).toHaveBeenCalledTimes(2));
    expect(onForward).not.toHaveBeenCalled();
  });
});
