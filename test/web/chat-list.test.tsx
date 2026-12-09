import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChatList } from '../../apps/web/src/components/ChatList';
import type { ChatDto, DialogDto, DialogMessageDto, MessageDto, MessageMediaDto, PresenceDto } from '../../apps/web/src/types';

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

function chat(id: number, overrides: Partial<ChatDto> = {}): ChatDto {
  return {
    id,
    kind: 'user',
    title: `Chat ${id}`,
    username: null,
    photo: null,
    canSendMessages: true,
    canDeleteMessages: true,
    canPinMessages: true,
    canLeave: false,
    canBlock: false,
    canSetAutoDelete: false,
    canEditProfile: false,
    presence: null,
    ...overrides,
  };
}

function dialog(chatDto: ChatDto, overrides: Partial<DialogDto> = {}): DialogDto {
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
    ...overrides,
  };
}

function message(text: string): MessageDto {
  return {
    id: 10,
    chatId: 2,
    groupedId: null,
    senderId: 2,
    senderName: 'Bob',
    senderPhoto: null,
    outgoing: false,
    date: 1_700_000_000_000,
    pinned: false,
    editDate: null,
    text,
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

/**
The chat list's view of a message: the list renders a preview, not a thread.
*/
function dialogMessage(source: MessageDto): DialogMessageDto {
  return {
    id: source.id,
    date: source.date,
    text: source.text,
    media: source.media,
    poll: source.poll,
    outgoing: source.outgoing,
    service: source.service,
    serviceAction: source.serviceAction ?? null,
    groupedId: source.groupedId,
  };
}

function renderList(dialogs: DialogDto[]): void {
  render(<ChatList dialogs={dialogs} activeChatId={null} loading={false} onSelect={() => {}} />);
}

function renderEmpty(emptyLabel?: string): void {
  render(<ChatList dialogs={[]} activeChatId={null} loading={false} onSelect={() => {}} emptyLabel={emptyLabel} />);
}

/**
The row a chat's title belongs to.
*/
function rowIn(name: string): HTMLElement {
  const row = screen.getByText(name).closest('button');
  if (!row) throw new Error(`no row for ${name}`);
  return row as HTMLElement;
}

function badgeIn(name: string): Element | null {
  const row = screen.getByText(name).closest('button');
  return row?.querySelector('[data-status="online"]') ?? null;
}

describe('ChatList empty state', () => {
  it('says that the account has no chats', () => {
    renderEmpty();
    expect(screen.getByText('No Chats Yet.')).toBeDefined();
  });

  it('says so in the wording of the archive', () => {
    // An empty archive is not an account without chats.
    renderEmpty('No archived chats.');
    expect(screen.getByText('No archived chats.')).toBeDefined();
  });
});

describe('ChatList presence', () => {
  it('marks an online peer with a green badge on the avatar', () => {
    const presence: PresenceDto = { status: 'online', lastSeenAt: null };
    renderList([dialog(chat(1, { title: 'Bob', presence }))]);

    const badge = badgeIn('Bob');
    expect(badge).not.toBeNull();
    expect(badge?.className).toContain('bg-tertiary');
    // The badge is decorative: the peer's name carries the meaning.
    expect(badge?.getAttribute('aria-hidden')).toBe('true');
  });

  it('leaves an offline peer unmarked', () => {
    renderList([dialog(chat(1, { title: 'Bob', presence: { status: 'offline', lastSeenAt: 1_700_000_000_000 } }))]);

    expect(badgeIn('Bob')).toBeNull();
  });

  it('leaves a peer with no presence unmarked', () => {
    renderList([dialog(chat(1, { title: 'Bob' }))]);

    expect(badgeIn('Bob')).toBeNull();
  });

  it('marks every online peer in the list', () => {
    renderList([
      dialog(chat(1, { title: 'Bob', presence: { status: 'online', lastSeenAt: null } })),
      dialog(chat(2, { title: 'Carol' })),
      dialog(chat(3, { title: 'Dave', presence: { status: 'online', lastSeenAt: null } })),
    ]);

    expect(badgeIn('Bob')).not.toBeNull();
    expect(badgeIn('Carol')).toBeNull();
    expect(badgeIn('Dave')).not.toBeNull();
  });

  it('never marks a group or a bot, which the bridge never gives a presence', () => {
    // The bridge sends no presence for a group or a bot, so their rows carry
    // none and stay unmarked.
    renderList([dialog(chat(-10, { title: 'Team', kind: 'supergroup' })), dialog(chat(5, { title: 'Helper', kind: 'bot' }))]);

    expect(badgeIn('Team')).toBeNull();
    expect(badgeIn('Helper')).toBeNull();
  });
});

describe('ChatList pin marker', () => {
  function pinIn(): Element | null {
    return rowIn('Bob').querySelector('[data-pin]');
  }

  function countIn(): Element | null {
    return rowIn('Bob').querySelector('[data-badge]');
  }

  it('puts the pin in the count slot of a chat with nothing unread', () => {
    renderList([dialog(chat(1, { title: 'Bob' }), { pinned: true })]);

    expect(pinIn()).not.toBeNull();
    expect(pinIn()?.querySelector('svg[data-icon="pin"]')).not.toBeNull();
    expect(countIn()).toBeNull();
  });

  it('drops the pin when a message arrives: the count has priority', () => {
    renderList([dialog(chat(1, { title: 'Bob' }), { pinned: true, unread: 3 })]);

    expect(countIn()?.textContent).toBe('3');
    expect(pinIn()).toBeNull();
  });

  it('leaves an unpinned chat with neither the pin nor a count', () => {
    renderList([dialog(chat(1, { title: 'Bob' }))]);

    expect(pinIn()).toBeNull();
    expect(countIn()).toBeNull();
  });

  it('keeps the pin out of the preview text', () => {
    renderList([dialog(chat(1, { title: 'Bob' }), { pinned: true, lastMessage: dialogMessage(message('see you')) })]);

    const preview = rowIn('Bob').querySelector('.chat-preview');
    expect(preview?.textContent).toBe('see you');
  });

  it("shows a sticker's emoji in the preview", () => {
    const sticker = message('');
    sticker.media = {
      kind: 'sticker',
      fileName: null,
      mime: 'image/webp',
      size: 2048,
      width: 512,
      height: 512,
      duration: null,
      emoji: '🙂',
    };
    renderList([dialog(chat(1, { title: 'Bob' }), { lastMessage: dialogMessage(sticker) })]);

    expect(rowIn('Bob').querySelector('.chat-preview')?.textContent).toBe('🙂 Sticker');
  });

  it('marks the pin as decorative, so the preview carries no stray glyph', () => {
    renderList([dialog(chat(1, { title: 'Bob' }), { pinned: true })]);

    expect(pinIn()?.getAttribute('aria-hidden')).toBe('true');
  });
});

describe('ChatList media preview glyph', () => {
  function media(overrides: Partial<MessageMediaDto>): MessageMediaDto {
    return {
      kind: 'document',
      fileName: null,
      mime: null,
      size: null,
      width: null,
      height: null,
      duration: null,
      ...overrides,
    };
  }

  function previewIn(name: string): Element | null {
    return rowIn(name).querySelector('.chat-preview');
  }

  it('leads a document preview with its glyph and names the file', () => {
    const doc = message('');
    doc.media = media({ fileName: 'report.pdf' });
    renderList([dialog(chat(1, { title: 'Bob' }), { lastMessage: dialogMessage(doc) })]);

    expect(previewIn('Bob')?.querySelector('svg[data-icon="document"]')).not.toBeNull();
    expect(previewIn('Bob')?.textContent).toBe('report.pdf');
  });

  it('keeps the glyph beside a caption, which outranks the file name', () => {
    const doc = message('the numbers');
    doc.media = media({ fileName: 'report.pdf' });
    renderList([dialog(chat(1, { title: 'Bob' }), { lastMessage: dialogMessage(doc) })]);

    expect(previewIn('Bob')?.querySelector('svg[data-icon="document"]')).not.toBeNull();
    expect(previewIn('Bob')?.textContent).toBe('the numbers');
  });

  it('falls back to the label for a document Telegram sent without a name', () => {
    const doc = message('');
    doc.media = media({ fileName: null });
    renderList([dialog(chat(1, { title: 'Bob' }), { lastMessage: dialogMessage(doc) })]);

    expect(previewIn('Bob')?.textContent).toBe('Document');
  });

  it('draws the glyph of a photo', () => {
    const photo = message('');
    photo.media = media({ kind: 'photo' });
    renderList([dialog(chat(1, { title: 'Bob' }), { lastMessage: dialogMessage(photo) })]);

    expect(previewIn('Bob')?.querySelector('svg[data-icon="image"]')).not.toBeNull();
    expect(previewIn('Bob')?.textContent).toBe('Photo');
  });

  it('leaves the emoji-led sticker and a plain text message without a glyph', () => {
    const sticker = message('');
    sticker.media = media({ kind: 'sticker', emoji: '🙂' });
    renderList([
      dialog(chat(1, { title: 'Bob' }), { lastMessage: dialogMessage(sticker) }),
      dialog(chat(2, { title: 'Carol' }), { lastMessage: dialogMessage(message('see you')) }),
    ]);

    expect(previewIn('Bob')?.querySelector('svg')).toBeNull();
    expect(previewIn('Carol')?.querySelector('svg')).toBeNull();
  });
});

describe('ChatList context menu', () => {
  function renderWithHandlers(
    dialogs: DialogDto[],
    handlers: {
      onSelect?: () => void;
      onMarkRead?: () => void;
      onSetUnreadMarked?: (chatId: number, marked: boolean) => void;
      onSetPinned?: (chatId: number, pinned: boolean) => void;
      onRequestMute?: (chatId: number) => void;
      onLeaveChat?: (chatId: number) => void;
      onDeleteChat?: (chatId: number) => void;
    } = {},
  ): void {
    render(
      <ChatList
        dialogs={dialogs}
        activeChatId={null}
        loading={false}
        onSelect={handlers.onSelect ?? (() => {})}
        onMarkRead={handlers.onMarkRead}
        onSetUnreadMarked={handlers.onSetUnreadMarked}
        onSetPinned={handlers.onSetPinned}
        onRequestMute={handlers.onRequestMute}
        onLeaveChat={handlers.onLeaveChat}
        onDeleteChat={handlers.onDeleteChat}
      />,
    );
  }

  it('offers Pin and reports the chat from the menu', async () => {
    const onSetPinned = vi.fn();
    renderWithHandlers([dialog(chat(1, { title: 'Bob' }))], { onSetPinned });

    fireEvent.contextMenu(rowIn('Bob'), { clientX: 20, clientY: 30 });
    fireEvent.click(within(screen.getByRole('menu', { name: 'Chat actions' })).getByRole('menuitem', { name: 'Pin' }));

    expect(onSetPinned).toHaveBeenCalledWith(1, true);
    await waitFor(() => expect(screen.queryByRole('menu', { name: 'Chat actions' })).toBeNull());
  });

  it('offers Mute and reports the chat from the menu', async () => {
    const onRequestMute = vi.fn();
    renderWithHandlers([dialog(chat(1, { title: 'Bob' }))], { onRequestMute });

    fireEvent.contextMenu(rowIn('Bob'), { clientX: 20, clientY: 30 });
    fireEvent.click(within(screen.getByRole('menu', { name: 'Chat actions' })).getByRole('menuitem', { name: 'Mute' }));

    expect(onRequestMute).toHaveBeenCalledWith(1);
    await waitFor(() => expect(screen.queryByRole('menu', { name: 'Chat actions' })).toBeNull());
  });

  it('renders a muted chat’s unread count in the muted badge', () => {
    renderWithHandlers([dialog(chat(1, { title: 'Bob' }), { unread: 3, muted: true })], {});

    const badge = rowIn('Bob')?.querySelector<HTMLElement>('[data-badge="unread"]');
    expect(badge?.dataset.muted).toBe('true');

    cleanup();
    renderWithHandlers([dialog(chat(1, { title: 'Bob' }), { unread: 3 })], {});
    expect(rowIn('Bob')?.querySelector<HTMLElement>('[data-badge="unread"]')?.dataset.muted).toBeUndefined();
  });

  it('badges a manually marked read chat as one unread message', () => {
    renderWithHandlers([dialog(chat(1, { title: 'Bob' }), { unread: 0, unreadMarked: true })], {});

    const badge = rowIn('Bob')?.querySelector<HTMLElement>('[data-badge="unread"]');
    expect(badge?.textContent).toBe('1');
    expect(rowIn('Bob').dataset.unread).toBe('true');
  });

  it('offers Mark As Unread from the row menu and reports its id', async () => {
    const onSetUnreadMarked = vi.fn();
    renderWithHandlers([dialog(chat(1, { title: 'Bob' }), { unread: 0 })], { onSetUnreadMarked });

    fireEvent.contextMenu(rowIn('Bob'), { clientX: 20, clientY: 30 });
    fireEvent.click(within(screen.getByRole('menu', { name: 'Chat actions' })).getByRole('menuitem', { name: 'Mark As Unread' }));

    expect(onSetUnreadMarked).toHaveBeenCalledWith(1, true);
    await waitFor(() => expect(screen.queryByRole('menu', { name: 'Chat actions' })).toBeNull());
  });

  it('shows an unsent draft as the row preview instead of the last message', () => {
    renderWithHandlers(
      [
        dialog(chat(1, { title: 'Bob' }), {
          draft: { chatId: 1, text: 'half typed', replyToMsgId: null, date: 1_700_000_000_000 },
        }),
      ],
      {},
    );

    expect(rowIn('Bob')?.textContent).toContain('Draft: half typed');
    expect(rowIn('Bob')?.querySelector('.chat-preview-draft')).not.toBeNull();
  });

  it('shows a composing peer as the row preview, above the draft and the last message', () => {
    render(
      <ChatList
        dialogs={[
          dialog(chat(1, { title: 'Bob' }), {
            draft: { chatId: 1, text: 'half typed', replyToMsgId: null, date: 1_700_000_000_000 },
            lastMessage: dialogMessage(message('see you')),
          }),
        ]}
        activeChatId={null}
        loading={false}
        typingFor={(chatId) => (chatId === 1 ? { action: 'recording', userTitle: 'Bob' } : null)}
        onSelect={() => {}}
      />,
    );

    expect(rowIn('Bob')?.textContent).toContain('Recording…');
    expect(rowIn('Bob')?.textContent).not.toContain('half typed');
  });

  it('offers Unpin for a pinned chat', () => {
    const onSetPinned = vi.fn();
    renderWithHandlers([dialog(chat(1, { title: 'Bob' }), { pinned: true })], { onSetPinned });

    fireEvent.contextMenu(rowIn('Bob'), { clientX: 20, clientY: 30 });
    fireEvent.click(within(screen.getByRole('menu', { name: 'Chat actions' })).getByRole('menuitem', { name: 'Unpin' }));

    expect(onSetPinned).toHaveBeenCalledWith(1, false);
  });

  it('opens Chat actions on a right-click and marks the chat read', async () => {
    const onMarkRead = vi.fn();
    renderWithHandlers([dialog(chat(1, { title: 'Bob' }), { unread: 3 })], { onMarkRead });

    fireEvent.contextMenu(rowIn('Bob'), { clientX: 20, clientY: 30 });
    const menu = screen.getByRole('menu', { name: 'Chat actions' });
    const item = within(menu).getByRole('menuitem', { name: 'Mark As Read' });
    expect((item as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(item);

    expect(onMarkRead).toHaveBeenCalledWith(1);
    await waitFor(() => expect(screen.queryByRole('menu', { name: 'Chat actions' })).toBeNull());
  });

  it('offers Mark As Read disabled for a chat with nothing unread', () => {
    const onMarkRead = vi.fn();
    renderWithHandlers([dialog(chat(1, { title: 'Bob' }), { unread: 0 })], { onMarkRead });

    fireEvent.contextMenu(rowIn('Bob'), { clientX: 20, clientY: 30 });
    const item = within(screen.getByRole('menu', { name: 'Chat actions' })).getByRole('menuitem', { name: 'Mark As Read' });
    expect((item as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(item);

    expect(onMarkRead).not.toHaveBeenCalled();
  });

  it('offers Leave Channel from a channel row and reports its id', async () => {
    const onLeaveChat = vi.fn();
    const channel = chat(3, { kind: 'channel', title: 'News', canSendMessages: false, canLeave: true });
    renderWithHandlers([dialog(channel)], { onLeaveChat });

    fireEvent.contextMenu(rowIn('News'), { clientX: 20, clientY: 30 });
    fireEvent.click(within(screen.getByRole('menu', { name: 'Chat actions' })).getByRole('menuitem', { name: 'Leave Channel' }));

    expect(onLeaveChat).toHaveBeenCalledWith(3);
    await waitFor(() => expect(screen.queryByRole('menu', { name: 'Chat actions' })).toBeNull());
  });

  it('withholds Leave from a private chat', () => {
    renderWithHandlers([dialog(chat(1, { title: 'Bob' }))]);
    fireEvent.contextMenu(rowIn('Bob'), { clientX: 20, clientY: 30 });

    expect(within(screen.getByRole('menu', { name: 'Chat actions' })).queryByRole('menuitem', { name: /^Leave/ })).toBeNull();
  });

  it('withholds Leave from a channel the account cannot leave', () => {
    renderWithHandlers([dialog(chat(3, { kind: 'channel', title: 'News' }))]);
    fireEvent.contextMenu(rowIn('News'), { clientX: 20, clientY: 30 });

    expect(within(screen.getByRole('menu', { name: 'Chat actions' })).queryByRole('menuitem', { name: /^Leave/ })).toBeNull();
  });

  it('opens the same menu with a 500 ms touch long press', () => {
    vi.useFakeTimers();
    renderWithHandlers([dialog(chat(1, { title: 'Bob' }), { unread: 3 })]);

    fireEvent.pointerDown(rowIn('Bob'), { pointerType: 'touch', clientX: 20, clientY: 30 });
    act(() => {
      vi.advanceTimersByTime(500);
    });

    expect(screen.getByRole('menu', { name: 'Chat actions' })).toBeDefined();
  });

  it('cancels a long press that drifts past the slop', () => {
    vi.useFakeTimers();
    const onSelect = vi.fn();
    renderWithHandlers([dialog(chat(1, { title: 'Bob' }), { unread: 3 })], { onSelect });

    fireEvent.pointerDown(rowIn('Bob'), { pointerType: 'touch', clientX: 20, clientY: 30 });
    fireEvent.pointerMove(rowIn('Bob'), { pointerType: 'touch', clientX: 31, clientY: 30 });
    act(() => {
      vi.advanceTimersByTime(500);
    });

    expect(screen.queryByRole('menu', { name: 'Chat actions' })).toBeNull();

    // The press turned into a scroll, so the tap still opens the chat.
    fireEvent.pointerUp(rowIn('Bob'));
    fireEvent.click(rowIn('Bob'));
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('does not open the chat when the finger lifts after a long press', () => {
    vi.useFakeTimers();
    const onSelect = vi.fn();
    renderWithHandlers([dialog(chat(1, { title: 'Bob' }), { unread: 3 })], { onSelect });

    fireEvent.pointerDown(rowIn('Bob'), { pointerType: 'touch', clientX: 20, clientY: 30 });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    fireEvent.pointerUp(rowIn('Bob'));
    fireEvent.click(rowIn('Bob'));

    expect(screen.getByRole('menu', { name: 'Chat actions' })).toBeDefined();
    expect(onSelect).not.toHaveBeenCalled();
  });
});
