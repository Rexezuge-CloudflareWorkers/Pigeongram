import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MessageRow } from '../../apps/web/src/components/MessageRow';
import type { ChatDto, MessageDto, MessageMediaDto, MessagePollDto } from '../../apps/web/src/types';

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
  canBlock: false,
  canSetAutoDelete: false,
  canEditProfile: false,
  presence: null,
};

function media(overrides: Partial<MessageMediaDto> = {}): MessageMediaDto {
  return {
    kind: 'photo',
    fileName: null,
    mime: 'image/jpeg',
    size: 1024,
    width: 320,
    height: 240,
    duration: null,
    ...overrides,
  };
}

function message(overrides: Partial<MessageDto> = {}): MessageDto {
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
    text: '',
    entities: [],
    reactions: [],
    service: false,
    media: media(),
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

function renderRow(group: MessageDto[], overrides: Partial<Parameters<typeof MessageRow>[0]> = {}) {
  return render(<MessageRow group={group} chat={chat} original={null} onOpenMedia={vi.fn()} {...overrides} />);
}

describe('MessageRow newness', () => {
  it('renders without the entrance animation unless the message is marked new', () => {
    const { container } = renderRow([message()]);
    expect((container.querySelector('[data-message-id="10"]') as HTMLElement | null)?.dataset.new).toBe('false');
  });

  it('animates only when the message arrived after the window landed', () => {
    const { container } = renderRow([message()], { isNew: true });
    expect((container.querySelector('[data-message-id="10"]') as HTMLElement | null)?.dataset.new).toBe('true');
  });
});

describe('MessageRow bare media rendering', () => {
  it('renders a plain single photo without bubble chrome and keeps hover meta in the DOM', () => {
    const { container } = renderRow([message()]);
    const row = container.querySelector('[data-message-id="10"]');
    expect(row?.classList.contains('message')).toBe(true);
    expect(row?.classList.contains('bare')).toBe(true);
    expect(row?.querySelector('.photo')).not.toBeNull();
    expect(row?.querySelector('.meta')).not.toBeNull();
    expect(row?.querySelector('.sender')).toBeNull();
    expect(row?.querySelector('.forward-origin')).toBeNull();
    expect(row?.querySelector('.reply-quote')).toBeNull();
    expect(row?.querySelector('.reactions')).toBeNull();
  });

  it.each([
    ['photo', { kind: 'photo', mime: 'image/jpeg', fileName: null }],
    ['video', { kind: 'video', mime: 'video/mp4', fileName: 'clip.mp4', duration: 3 }],
    ['animation', { kind: 'animation', mime: 'video/mp4', fileName: 'loop.mp4', duration: 2 }],
    ['document', { kind: 'document', mime: 'application/pdf', fileName: 'notes.pdf', width: null, height: null }],
    ['sticker', { kind: 'sticker', mime: 'image/webp', fileName: 'sticker.webp' }],
  ] as const)('renders a plain single %s message as bare', (_label, override) => {
    const { container } = renderRow([message({ media: media(override) })]);
    expect(container.querySelector('[data-message-id="10"]')?.classList.contains('bare')).toBe(true);
  });

  it('renders the unsupported card, not an empty row, when a message has no media', () => {
    const { container } = renderRow([message({ media: null })]);
    expect(container.querySelector('[data-unsupported-message]')).not.toBeNull();
    expect(container.querySelector('[data-message-id="10"]')?.classList.contains('bare')).toBe(false);
  });

  it('treats an absent media field as missing instead of rendering only the meta', () => {
    const { container } = renderRow([{ ...message(), media: undefined } as unknown as MessageDto]);
    expect(container.querySelector('[data-unsupported-message]')).not.toBeNull();
  });

  it('keeps the bubble when a single media message has a caption', () => {
    const { container } = renderRow([message({ text: 'Look at this' })]);
    const row = container.querySelector('[data-message-id="10"]');
    expect(row?.classList.contains('bare')).toBe(false);
    expect(screen.getByText('Look at this')).not.toBeNull();
    expect(row?.querySelector('.meta')).not.toBeNull();
  });

  it('keeps the bubble when a single media message is a reply', () => {
    const { container } = renderRow([
      message({
        reply: {
          origin: 'same_chat',
          messageId: 5,
          chatId: null,
          senderName: 'Bob',
          outgoing: false,
          date: null,
          text: 'Earlier',
          entities: [],
          mediaKind: null,
          quote: false,
        },
      }),
    ]);
    expect(container.querySelector('[data-message-id="10"]')?.classList.contains('bare')).toBe(false);
  });

  it('keeps the bubble when a single media message is forwarded', () => {
    const { container } = renderRow([
      message({
        forward: {
          senderId: null,
          senderName: 'News',
          senderUsername: null,
          date: 1_700_000_000_000,
          fromChatId: null,
          fromMessageId: null,
          signature: null,
        },
      }),
    ]);
    expect(container.querySelector('[data-message-id="10"]')?.classList.contains('bare')).toBe(false);
  });

  it('keeps the bubble when a single media message has reactions', () => {
    const { container } = renderRow([message({ reactions: [{ emoji: '👍', customEmojiId: null, count: 1, chosen: false }] })]);
    expect(container.querySelector('[data-message-id="10"]')?.classList.contains('bare')).toBe(false);
  });

  it('keeps the bubble when a sender avatar would render', () => {
    const groupChat: ChatDto = { ...chat, id: 4, kind: 'supergroup', title: 'Team' };
    const { container } = renderRow([message({ senderPhoto: 'p1' })], { chat: groupChat, showAvatar: true });
    expect(container.querySelector('[data-message-id="10"]')?.classList.contains('bare')).toBe(false);
  });

  it('keeps the bubble when the sender name is shown', () => {
    const groupChat: ChatDto = { ...chat, id: 4, kind: 'supergroup', title: 'Team' };
    const { container } = renderRow([message()], { chat: groupChat });
    expect(container.querySelector('[data-message-id="10"]')?.classList.contains('bare')).toBe(false);
  });

  it('keeps albums bubbled', () => {
    const { container } = renderRow([
      message({ id: 10, groupedId: 'g1' }),
      message({ id: 11, groupedId: 'g1', media: media({ kind: 'photo' }) }),
    ]);
    expect(container.querySelector('[data-message-id="10"]')?.classList.contains('bare')).toBe(false);
  });

  it('keeps polls bubbled', () => {
    const poll: MessagePollDto = {
      id: 'p1',
      question: 'Q?',
      answers: [{ text: 'A', voters: 0, chosen: false, correct: null }],
      totalVoters: 0,
      closed: false,
      quiz: false,
      multiple: false,
      revotingDisabled: false,
      hideResultsUntilClose: false,
      solution: null,
    };
    const { container } = renderRow([message({ media: null, poll })]);
    expect(container.querySelector('[data-message-id="10"]')?.classList.contains('bare')).toBe(false);
  });

  it('preserves context menu and double-click reply on a bare message', () => {
    const onReply = vi.fn();
    const { container } = renderRow([message()], { onReply });
    const row = container.querySelector('[data-message-id="10"]') as HTMLElement;
    fireEvent.doubleClick(row);
    expect(onReply).toHaveBeenCalledTimes(1);
    fireEvent.contextMenu(row, { clientX: 10, clientY: 10 });
    expect(screen.getByRole('menu', { name: 'Message actions' })).not.toBeNull();
  });
});

describe('MessageRow audio and voice players', () => {
  it.each([
    ['audio', { kind: 'audio', mime: 'audio/mpeg', fileName: 'song.mp3', duration: 125 }, '2:05'],
    ['voice', { kind: 'voice', mime: 'audio/ogg', fileName: null, duration: 7 }, '0:07'],
  ] as const)('renders a settled %s message as a player with its duration', (_label, override, clock) => {
    const { container } = renderRow([message({ media: media(override) })]);
    const row = container.querySelector('[data-message-id="10"]');
    // The player is the message: it keeps the bubble instead of collapsing
    // into a bare row that showed only the timestamp.
    expect(row?.classList.contains('bare')).toBe(false);
    expect(container.querySelector('[data-audio-player]')).not.toBeNull();
    expect(container.querySelector('audio.audio')?.getAttribute('src')).toBe('/user/file?chatId=2&messageId=10');
    expect(screen.getByText(clock)).not.toBeNull();
  });

  it('labels the toggle as a play control for assistive technology', () => {
    const { container } = renderRow([message({ media: media({ kind: 'voice', mime: 'audio/ogg', duration: 7 }) })]);
    const button = container.querySelector('.audio-toggle') as HTMLButtonElement;
    expect(button.getAttribute('aria-label')).toBe('Play Voice Message');
    expect(button.getAttribute('aria-pressed')).toBe('false');
  });

  it('falls back to a labelled download row when the audio cannot play', () => {
    const { container } = renderRow([message({ media: media({ kind: 'voice', mime: 'audio/ogg', duration: 7 }) })]);
    fireEvent.error(container.querySelector('audio.audio')!);
    const link = container.querySelector('a.document') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('/user/file?chatId=2&messageId=10&quality=max&download=1');
    expect(link.querySelector('.doc-name')?.textContent).toBe('Voice Message');
    expect(link.querySelector('.doc-size')?.textContent).toBe('0:07');
  });
});

describe('MessageRow delete affordance', () => {
  function openMenu(row: HTMLElement): void {
    fireEvent.contextMenu(row, { clientX: 10, clientY: 10 });
  }

  it('offers Delete on the account’s own message and hands over the display group', () => {
    const onDelete = vi.fn();
    const own = message({ id: 10, outgoing: true });
    const { container } = renderRow([own], { onDelete });

    openMenu(container.querySelector('[data-message-id="10"]') as HTMLElement);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));

    expect(onDelete).toHaveBeenCalledWith([own]);
  });

  it('withholds Delete from someone else’s message without the moderation right', () => {
    const { container } = renderRow([message()], { chat: { ...chat, canDeleteMessages: false }, onDelete: vi.fn() });

    openMenu(container.querySelector('[data-message-id="10"]') as HTMLElement);

    expect(screen.queryByRole('menuitem', { name: 'Delete' })).toBeNull();
  });

  it('offers Delete on someone else’s message when the chat allows it', () => {
    const { container } = renderRow([message()], {
      chat: { ...chat, kind: 'supergroup', canDeleteMessages: true },
      onDelete: vi.fn(),
    });

    openMenu(container.querySelector('[data-message-id="10"]') as HTMLElement);

    expect(screen.getByRole('menuitem', { name: 'Delete' })).not.toBeNull();
  });

  it('lets a screen with narrower rights withhold other people’s messages', () => {
    const { container } = renderRow([message()], {
      chat: { ...chat, kind: 'supergroup', canDeleteMessages: true },
      onDelete: vi.fn(),
      canDeleteOthers: false,
    });

    openMenu(container.querySelector('[data-message-id="10"]') as HTMLElement);

    expect(screen.queryByRole('menuitem', { name: 'Delete' })).toBeNull();
  });

  it('never offers Delete for a service message', () => {
    const { container } = renderRow([message({ outgoing: true, service: true, media: null, text: '' })], { onDelete: vi.fn() });

    openMenu(container.querySelector('[data-message-id="10"]') as HTMLElement);

    expect(screen.queryByRole('menuitem', { name: 'Delete' })).toBeNull();
  });
});

describe('MessageRow pin affordance', () => {
  function openMenu(row: HTMLElement): void {
    fireEvent.contextMenu(row, { clientX: 10, clientY: 10 });
  }

  it('offers Pin on a message and hands the flag over', () => {
    const onPin = vi.fn();
    const target = message({ text: 'Pinned soon' });
    const { container } = renderRow([target], { onPin });

    openMenu(container.querySelector('[data-message-id="10"]') as HTMLElement);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Pin' }));

    expect(onPin).toHaveBeenCalledWith(target, true);
  });

  it('labels an already pinned message Unpin', () => {
    const onPin = vi.fn();
    const target = message({ text: 'Already pinned', pinned: true });
    const { container } = renderRow([target], { onPin });

    openMenu(container.querySelector('[data-message-id="10"]') as HTMLElement);
    expect(screen.queryByRole('menuitem', { name: 'Pin' })).toBeNull();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Unpin' }));

    expect(onPin).toHaveBeenCalledWith(target, false);
  });

  it('withholds Pin where the chat does not allow it, on an album or a service message', () => {
    const denied = renderRow([message({ text: 'No pin here' })], {
      onPin: vi.fn(),
      chat: { ...chat, canPinMessages: false, canLeave: false },
    });
    openMenu(denied.container.querySelector('[data-message-id="10"]') as HTMLElement);
    expect(screen.queryByRole('menuitem', { name: 'Pin' })).toBeNull();
    cleanup();

    const album = renderRow([message({ id: 10, text: 'One' }), message({ id: 11, text: 'Two' })], { onPin: vi.fn() });
    openMenu(album.container.querySelector('[data-message-id="10"]') as HTMLElement);
    expect(screen.queryByRole('menuitem', { name: 'Pin' })).toBeNull();
    cleanup();

    const service = renderRow([message({ service: true, text: '' })], { onPin: vi.fn() });
    openMenu(service.container.querySelector('[data-message-id="10"]') as HTMLElement);
    expect(screen.queryByRole('menuitem', { name: 'Pin' })).toBeNull();
  });
});

describe('MessageRow unsupported payloads', () => {
  const unsupported = media({
    kind: 'unsupported',
    fileName: null,
    mime: null,
    size: null,
    width: null,
    height: null,
  });

  it('names the gap and links the post in Telegram instead of rendering a hole', () => {
    const link = 'https://t.me/dmhyshare/132281';
    const { container } = renderRow([message({ media: unsupported, text: '' })], { link });

    const row = container.querySelector('[data-message-id="10"]');
    expect(row?.querySelector('[data-unsupported-message]')).not.toBeNull();
    expect(row?.classList.contains('bare')).toBe(false);
    expect(row?.textContent).toContain("This Message Isn't Supported Yet");
    expect(row?.querySelector('a')?.getAttribute('href')).toBe(link);
    expect(row?.querySelector('.meta')).not.toBeNull();
  });

  it('renders the same card for a message with nothing else to show', () => {
    const { container } = renderRow([message({ media: null, text: '' })]);

    expect(container.querySelector('[data-unsupported-message]')).not.toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('never offers a download for a payload with no bytes', () => {
    const { container } = renderRow([message({ media: unsupported, text: '' })], { onForward: vi.fn() });

    fireEvent.contextMenu(container.querySelector('[data-message-id="10"]') as HTMLElement, { clientX: 10, clientY: 10 });

    expect(screen.queryByRole('menuitem', { name: /Download/ })).toBeNull();
  });
});

describe('MessageRow edit affordance', () => {
  function openMenu(row: HTMLElement): void {
    fireEvent.contextMenu(row, { clientX: 10, clientY: 10 });
  }

  it('offers Edit on the account’s own text and hands the message over', () => {
    const onEdit = vi.fn();
    const own = message({ id: 10, outgoing: true, media: null, text: 'First draft' });
    const { container } = renderRow([own], { onEdit });

    openMenu(container.querySelector('[data-message-id="10"]') as HTMLElement);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));

    expect(onEdit).toHaveBeenCalledWith(own);
  });

  it('withholds Edit from someone else’s message', () => {
    const { container } = renderRow([message({ outgoing: false })], { onEdit: vi.fn() });

    openMenu(container.querySelector('[data-message-id="10"]') as HTMLElement);

    expect(screen.queryByRole('menuitem', { name: 'Edit' })).toBeNull();
  });

  it('offers Edit on a media caption and withholds it from an album, a sticker and a service message', () => {
    const onEdit = vi.fn();
    const mediaRow = renderRow([message({ outgoing: true, media: media(), text: 'First caption' })], { onEdit });
    openMenu(mediaRow.container.querySelector('[data-message-id="10"]') as HTMLElement);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    expect(onEdit).toHaveBeenCalledOnce();
    cleanup();

    const stickerRow = renderRow(
      [message({ outgoing: true, media: media({ kind: 'sticker', fileName: 'sticker.webp', mime: 'image/webp' }) })],
      { onEdit: vi.fn() },
    );
    openMenu(stickerRow.container.querySelector('[data-message-id="10"]') as HTMLElement);
    expect(screen.queryByRole('menuitem', { name: 'Edit' })).toBeNull();
    cleanup();

    const albumRow = renderRow(
      [message({ id: 10, outgoing: true, media: null, text: 'First' }), message({ id: 11, outgoing: true, media: null, text: 'Second' })],
      { onEdit: vi.fn() },
    );
    openMenu(albumRow.container.querySelector('[data-message-id="10"]') as HTMLElement);
    expect(screen.queryByRole('menuitem', { name: 'Edit' })).toBeNull();
    cleanup();

    const serviceRow = renderRow([message({ outgoing: true, service: true, text: '' })], { onEdit: vi.fn() });
    openMenu(serviceRow.container.querySelector('[data-message-id="10"]') as HTMLElement);
    expect(screen.queryByRole('menuitem', { name: 'Edit' })).toBeNull();
  });

  it('marks an edited message and leaves an unedited one unmarked', () => {
    const edited = renderRow([message({ editDate: 1_700_000_100_000 })]);
    expect(edited.container.querySelector('.edited')?.textContent).toBe('Edited');
    cleanup();

    const fresh = renderRow([message()]);
    expect(fresh.container.querySelector('.edited')).toBeNull();
  });
});
