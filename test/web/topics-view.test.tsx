import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatDto, DialogMessageDto, TopicDto } from '../../apps/web/src/types';

/**
The forum topics pane: Telegram's page on open, the older page on demand,
and a row press handed to the shell's navigation.
*/

const api = vi.hoisted(() => ({
  fetchTopics: vi.fn(),
}));
vi.mock('../../apps/web/src/api', () => api);

const { TopicsView } = await import('../../apps/web/src/components/TopicsView');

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
  presence: null,
};

function lastMessage(text: string): DialogMessageDto {
  return {
    id: 9,
    date: 1_700_000_000_000,
    text,
    media: null,
    poll: null,
    outgoing: false,
    service: false,
    groupedId: null,
  };
}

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

function page(topics: TopicDto[], nextOffset: { date: number; id: number; topic: number } | null = null): unknown {
  return { topics, count: topics.length, nextOffset };
}

beforeEach(() => {
  vi.clearAllMocks();
  api.fetchTopics.mockResolvedValue(page([]));
});

afterEach(cleanup);

describe('TopicsView', () => {
  it('renders the first page: General, preview, badge, closed, draft and colour', async () => {
    const general = topic(1, '');
    const news = topic(10, 'News', { iconColor: 6, lastMessage: lastMessage('Hello there'), unreadCount: 3 });
    const old = topic(11, 'Old Stuff', { isClosed: true, lastMessage: lastMessage('archived') });
    const drafts = topic(12, 'Drafts', { draftText: 'half written' });
    api.fetchTopics.mockResolvedValue(page([general, news, old, drafts]));
    render(<TopicsView chat={CHAT} onBack={() => {}} onOpenTopic={() => {}} />);

    expect(await screen.findByText('General')).toBeDefined();
    expect(screen.getByText('News')).toBeDefined();
    expect(screen.getByText(/Hello there/)).toBeDefined();
    expect(screen.getByText('3')).toBeDefined();
    expect(screen.getByText('Closed')).toBeDefined();
    expect(screen.getByText(/Draft: half written/)).toBeDefined();

    const dot = document.querySelector('[data-topic-color="6"]');
    expect(dot).not.toBeNull();
    expect((dot as HTMLElement).style.backgroundColor).toContain('111');
  });

  it('hands a picked topic to the shell with its chat', async () => {
    const news = topic(10, 'News');
    api.fetchTopics.mockResolvedValue(page([news]));
    const onOpenTopic = vi.fn();
    render(<TopicsView chat={CHAT} onBack={() => {}} onOpenTopic={onOpenTopic} />);
    expect(await screen.findByText('News')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /News/ }));

    expect(onOpenTopic).toHaveBeenCalledWith(CHAT.id, news);
    expect(api.fetchTopics).toHaveBeenCalledWith({ chatId: CHAT.id, limit: 100 });
  });

  it('pages older topics by the offset triple until exhausted', async () => {
    api.fetchTopics
      .mockResolvedValueOnce(page([topic(10, 'News')], { date: 100, id: 10, topic: 10 }))
      .mockResolvedValue(page([topic(11, 'Older')]));
    render(<TopicsView chat={CHAT} onBack={() => {}} onOpenTopic={() => {}} />);
    expect(await screen.findByText('News')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Load Older Topics' }));

    expect(await screen.findByText('Older')).toBeDefined();
    expect(api.fetchTopics).toHaveBeenLastCalledWith({ chatId: CHAT.id, limit: 100, offsetDate: 100, offsetId: 10, offsetTopic: 10 });
    expect(screen.queryByRole('button', { name: 'Load Older Topics' })).toBeNull();
  });

  it('shows the empty state and retries after a failed first read', async () => {
    api.fetchTopics.mockRejectedValueOnce(new Error('upstream'));
    render(<TopicsView chat={CHAT} onBack={() => {}} onOpenTopic={() => {}} />);

    expect(await screen.findByText('Topics Could Not Be Loaded.')).toBeDefined();
    api.fetchTopics.mockResolvedValue(page([]));
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('No Topics Yet.')).toBeDefined();
    await waitFor(() => expect(api.fetchTopics).toHaveBeenCalledTimes(2));
  });
});
