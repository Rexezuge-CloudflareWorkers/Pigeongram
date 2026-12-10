import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChatMenu } from '../../apps/web/src/components/ChatMenu';
import type { ChatDto, DialogDto } from '../../apps/web/src/types';

/**
The chat list's context menu. Mark As Read clears an unread badge; an
already-read chat greys it out. A right-click inside the open menu must not
reopen it through the row's own handler.
*/

afterEach(cleanup);

function dialog(unread: number, overrides: Partial<DialogDto> = {}): DialogDto {
  return {
    chat: {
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
    },
    lastMessage: null,
    unread,
    readInboxMaxId: 0,
    readOutboxMaxId: 0,
    pinned: false,
    muted: false,
    archived: false,
    autoDeletePeriodSeconds: null,
    ...overrides,
  };
}

function renderMenu(
  unread: number,
  handlers: {
    onMarkRead?: (chatId: number) => void;
    onSetUnreadMarked?: (chatId: number, marked: boolean) => void;
    unreadMarked?: boolean;
    onSetPinned?: (chatId: number, pinned: boolean) => void;
    onRequestMute?: (chatId: number) => void;
    onLeaveChat?: (chatId: number) => void;
    onDeleteChat?: (chatId: number) => void;
    onRequestBlock?: (chatId: number) => void;
    onClose?: () => void;
    pinned?: boolean;
    muted?: boolean;
    chat?: Partial<ChatDto>;
  } = {},
) {
  const onMarkRead = handlers.onMarkRead ?? vi.fn();
  const onSetPinned = handlers.onSetPinned ?? vi.fn();
  const onRequestMute = handlers.onRequestMute ?? vi.fn();
  const onLeaveChat = handlers.onLeaveChat ?? vi.fn();
  const onDeleteChat = handlers.onDeleteChat ?? vi.fn();
  const onRequestBlock = handlers.onRequestBlock ?? vi.fn();
  const onClose = handlers.onClose ?? vi.fn();
  render(
    <ChatMenu
      dialog={dialog(unread, {
        pinned: handlers.pinned ?? false,
        muted: handlers.muted ?? false,
        unreadMarked: handlers.unreadMarked ?? false,
        chat: { ...dialog(unread).chat, ...handlers.chat },
      })}
      x={20}
      y={30}
      onMarkRead={onMarkRead}
      onSetUnreadMarked={handlers.onSetUnreadMarked}
      onSetPinned={onSetPinned}
      onRequestMute={onRequestMute}
      onLeaveChat={onLeaveChat}
      onDeleteChat={onDeleteChat}
      onRequestBlock={onRequestBlock}
      onClose={onClose}
    />,
  );
  return { onMarkRead, onSetPinned, onRequestMute, onLeaveChat, onDeleteChat, onRequestBlock, onClose };
}

describe('ChatMenu', () => {
  it('offers Pin beside Mark As Read', () => {
    renderMenu(3);

    expect(screen.getByRole('menu', { name: 'Chat actions' })).toBeDefined();
    expect(screen.getByRole('menuitem', { name: 'Mark As Read' })).toBeDefined();
    expect(screen.getByRole('menuitem', { name: 'Pin' })).toBeDefined();
  });

  it('pins a chat and closes the menu', () => {
    const { onSetPinned, onClose } = renderMenu(3);

    fireEvent.click(screen.getByRole('menuitem', { name: 'Pin' }));

    expect(onSetPinned).toHaveBeenCalledWith(2, true);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('asks to mute a chat and closes the menu', () => {
    const { onRequestMute, onClose } = renderMenu(3);

    fireEvent.click(screen.getByRole('menuitem', { name: 'Mute' }));

    expect(onRequestMute).toHaveBeenCalledWith(2);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('asks to unmute a chat that is already muted', () => {
    const { onRequestMute, onClose } = renderMenu(0, { muted: true });

    fireEvent.click(screen.getByRole('menuitem', { name: 'Unmute' }));

    expect(onRequestMute).toHaveBeenCalledWith(2);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('offers Unpin for a chat that is already pinned', () => {
    const { onSetPinned, onClose } = renderMenu(0, { pinned: true });

    fireEvent.click(screen.getByRole('menuitem', { name: 'Unpin' }));

    expect(onSetPinned).toHaveBeenCalledWith(2, false);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('marks a chat read and closes the menu', () => {
    const { onMarkRead, onClose } = renderMenu(3);

    fireEvent.click(screen.getByRole('menuitem', { name: 'Mark As Read' }));

    expect(onMarkRead).toHaveBeenCalledWith(2);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('disables the action on an already-read chat', () => {
    renderMenu(0);

    expect((screen.getByRole('menuitem', { name: 'Mark As Read' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('offers Mark As Unread for a read chat, and asks with the mark set', () => {
    const onSetUnreadMarked = vi.fn();
    const { onClose } = renderMenu(0, { onSetUnreadMarked });

    fireEvent.click(screen.getByRole('menuitem', { name: 'Mark As Unread' }));

    expect(onSetUnreadMarked).toHaveBeenCalledWith(2, true);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('offers Mark As Read for a marked chat, dropping the mark rather than reading', () => {
    const onSetUnreadMarked = vi.fn();
    const { onMarkRead } = renderMenu(0, { onSetUnreadMarked, unreadMarked: true });

    fireEvent.click(screen.getByRole('menuitem', { name: 'Mark As Read' }));

    expect(onSetUnreadMarked).toHaveBeenCalledWith(2, false);
    expect(onMarkRead).not.toHaveBeenCalled();
  });

  it('still reads a genuinely unread chat through Mark As Read, mark or no mark', () => {
    const onSetUnreadMarked = vi.fn();
    const { onMarkRead } = renderMenu(3, { onSetUnreadMarked, unreadMarked: true });

    fireEvent.click(screen.getByRole('menuitem', { name: 'Mark As Read' }));

    expect(onMarkRead).toHaveBeenCalledWith(2);
    expect(onSetUnreadMarked).not.toHaveBeenCalled();
  });

  it('swallows a right-click inside the menu so the row does not reopen it', () => {
    renderMenu(1);

    const menu = screen.getByRole('menu', { name: 'Chat actions' });
    expect(fireEvent.contextMenu(menu)).toBe(false);
  });

  it('offers Leave Channel for a joined channel and closes the menu', () => {
    const { onLeaveChat, onClose } = renderMenu(0, {
      chat: { kind: 'channel', title: 'News', canSendMessages: false, canLeave: true },
    });

    fireEvent.click(screen.getByRole('menuitem', { name: 'Leave Channel' }));

    expect(onLeaveChat).toHaveBeenCalledWith(2);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('offers Leave Group for a supergroup', () => {
    renderMenu(0, { chat: { kind: 'supergroup', title: 'Team', canLeave: true } });

    expect(screen.getByRole('menuitem', { name: 'Leave Group' })).toBeDefined();
  });

  it('offers Delete Channel for a channel the account created, and asks', () => {
    const { onDeleteChat, onClose } = renderMenu(0, {
      chat: { kind: 'channel', title: 'News', canDeleteChat: true },
    });

    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete Channel' }));

    expect(onDeleteChat).toHaveBeenCalledWith(2);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('offers Delete Group for a group the account created', () => {
    renderMenu(0, { chat: { kind: 'supergroup', title: 'Team', canDeleteChat: true } });

    expect(screen.getByRole('menuitem', { name: 'Delete Group' })).toBeDefined();
  });

  it('withholds Delete from a group or channel the account did not create', () => {
    renderMenu(0, { chat: { kind: 'channel', title: 'News', canDeleteChat: false } });

    expect(screen.queryByRole('menuitem', { name: /^Delete/ })).toBeNull();
  });

  it('asks to block a peer the account can block', () => {
    const { onRequestBlock, onClose } = renderMenu(0, { chat: { canBlock: true } });

    fireEvent.click(screen.getByRole('menuitem', { name: 'Block User' }));

    expect(onRequestBlock).toHaveBeenCalledWith(2);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('offers Unblock User for a blocked peer', () => {
    const { onRequestBlock } = renderMenu(0, { chat: { canBlock: true, blocked: true } });

    expect(screen.queryByRole('menuitem', { name: 'Block User' })).toBeNull();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Unblock User' }));
    expect(onRequestBlock).toHaveBeenCalledWith(2);
  });

  it('withholds Block from a peer that cannot be blocked', () => {
    renderMenu(0, { chat: { canBlock: false } });
    expect(screen.queryByRole('menuitem', { name: /Block User/ })).toBeNull();

    cleanup();
    renderMenu(0, { chat: { kind: 'group', canBlock: true } });
    expect(screen.queryByRole('menuitem', { name: /Block User/ })).toBeNull();
  });

  it('withholds Leave from a private chat, a creator and a min peer', () => {
    renderMenu(0);
    expect(screen.queryByRole('menuitem', { name: /^Leave/ })).toBeNull();
    cleanup();

    renderMenu(0, { chat: { kind: 'channel', canLeave: false } });
    expect(screen.queryByRole('menuitem', { name: /^Leave/ })).toBeNull();
  });
});
