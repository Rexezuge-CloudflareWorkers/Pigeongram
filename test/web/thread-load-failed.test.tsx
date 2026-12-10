import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DataSaverProvider, DEFAULT_DATA_SAVER } from '../../apps/web/src/data-saver';
import { ThreadView } from '../../apps/web/src/components/ThreadView';
import type { ThreadPositionMemory } from '../../apps/web/src/thread-position';
import type { ThreadViewProps } from '../../apps/web/src/thread-view-props';
import type { ChatDto } from '../../apps/web/src/types';

/**
The load-failed card: an open that painted nothing shows the refusal with a
retry instead of an empty greeting over a composer whose sends would fail.
*/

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

const NOOP = (): void => {};
const NOOP_ASYNC = async (): Promise<void> => {};

function props(overrides: Partial<ThreadViewProps> = {}): ThreadViewProps {
  const positions: ThreadPositionMemory = { remember: NOOP, resume: () => null, forget: NOOP };
  return {
    chat: CHAT,
    presence: null,
    typing: null,
    archived: false,
    preview: null,
    onJoin: NOOP,
    canArchive: false,
    muted: false,
    canMute: false,
    onRequestMute: NOOP,
    autoDeletePeriodSeconds: null,
    canSetAutoDelete: false,
    onSetAutoDelete: NOOP_ASYNC,
    onError: NOOP,
    blocked: false,
    canBlock: false,
    onRequestBlock: NOOP,
    canLeave: false,
    onOpenChat: NOOP,
    selfId: null,
    memberChange: null,
    onSearch: NOOP,
    messages: [],
    loading: false,
    loadingOlder: false,
    loadingNewer: false,
    hasMoreOlder: false,
    newMessageIds: new Set(),
    exitingIds: new Set(),
    pending: [],
    error: 'offline',
    onRetryOpen: NOOP,
    unavailable: false,
    botCommands: [],
    description: null,
    replyKeyboard: null,
    reactingIds: new Set(),
    votingIds: new Set(),
    pressingButtonIds: new Set(),
    readOutboxMaxId: 0,
    unreadDividerId: null,
    focusMessageId: null,
    pinnedMessage: null,
    atLatest: true,
    positions,
    onBack: NOOP,
    onLeaveChat: NOOP,
    onSetArchived: NOOP_ASYNC,
    onCall: NOOP,
    callActive: false,
    onLoadOlder: NOOP,
    onLoadNewer: NOOP,
    onJumpToLatest: NOOP_ASYNC,
    onSend: NOOP_ASYNC,
    onSchedule: NOOP_ASYNC,
    onOpenScheduled: NOOP,
    editing: null,
    onEdit: NOOP,
    onPin: NOOP,
    onCancelEdit: NOOP,
    onSaveEdit: NOOP_ASYNC,
    onAttach: NOOP_ASYNC,
    onSendSticker: NOOP_ASYNC,
    onRetryPending: NOOP,
    onDiscardPending: NOOP,
    onReact: NOOP,
    onForward: NOOP,
    onDelete: NOOP,
    onVote: NOOP,
    onPressButton: NOOP,
    onPressReplyKeyboard: NOOP,
    draft: null,
    onDraftSync: NOOP,
    onOpenComments: NOOP,
    onOpenPinned: NOOP,
    onOpenMedia: NOOP,
    onReadThrough: NOOP,
    ...overrides,
  };
}

describe('the thread load failure', () => {
  afterEach(cleanup);

  it('names the refusal and offers the retry and the way back', () => {
    const onRetryOpen = vi.fn();
    const onBack = vi.fn();
    render(
      <DataSaverProvider value={{ settings: DEFAULT_DATA_SAVER, setSetting: () => {} }}>
        <ThreadView {...props({ onRetryOpen, onBack })} />
      </DataSaverProvider>,
    );

    expect(screen.getByText('Messages Could Not Be Loaded')).toBeDefined();
    expect(screen.getByRole('alert').textContent).toContain('offline');
    expect(screen.queryByText('No Messages Yet — Say Hello.')).toBeNull();
    expect(screen.queryByPlaceholderText('Message')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    expect(onRetryOpen).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Back To Chats' }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});
