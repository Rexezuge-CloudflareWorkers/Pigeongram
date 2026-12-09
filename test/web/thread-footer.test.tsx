import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ThreadFooter } from '../../apps/web/src/components/ThreadFooter';
import type { ChatDto } from '../../apps/web/src/types';

/**
The blocked branch of the thread footer: the composer is replaced by the
notice, because a send to a blocked peer would go nowhere.
*/

afterEach(cleanup);

const chat: ChatDto = {
  id: 2,
  kind: 'user',
  title: 'Bob',
  username: 'bob',
  photo: null,
  canSendMessages: true,
  canDeleteMessages: true,
  canPinMessages: true,
  canLeave: false,
  canEditProfile: false,
  canBlock: true,
  blocked: true,
  canSetAutoDelete: false,
  presence: null,
};

function renderFooter(options: { blocked?: boolean; canBlock?: boolean; onRequestBlock?: () => void } = {}): void {
  render(
    <ThreadFooter
      chat={{ ...chat, blocked: options.blocked ?? true }}
      preview={null}
      blocked={options.blocked ?? true}
      canBlock={options.canBlock ?? true}
      onRequestBlock={options.onRequestBlock ?? (() => {})}
      onJoin={() => {}}
      editTarget={null}
      onCancelEdit={() => {}}
      onSaveEdit={async () => {}}
      replyTarget={null}
      botCommands={[]}
      replyKeyboard={null}
      onCancelReply={() => {}}
      onSend={async () => {}}
      onSchedule={async () => {}}
      onAttach={async () => {}}
      onSendSticker={async () => {}}
      onPressReplyKeyboard={() => {}}
    />,
  );
}

describe('ThreadFooter blocked notice', () => {
  it('replaces the composer with the notice and unblocks on ask', () => {
    const onRequestBlock = vi.fn();
    renderFooter({ onRequestBlock });

    expect(screen.getByText('You Blocked This User. Unblock Them To Resume The Conversation.')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Unblock User' }));
    expect(onRequestBlock).toHaveBeenCalledOnce();
  });

  it('hides the unblock action without the capability', () => {
    renderFooter({ canBlock: false });

    expect(screen.getByText(/You Blocked This User/)).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Unblock User' })).toBeNull();
  });
});
