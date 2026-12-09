import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ThreadHeader } from '../../apps/web/src/components/ThreadHeader';
import type { ChatDto, ProfileDto } from '../../apps/web/src/types';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'clipboard');
});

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
  presence: { status: 'online', lastSeenAt: null },
};

const profile: ProfileDto = {
  id: 2,
  kind: 'user',
  title: 'Bob',
  username: 'bob',
  about: 'Ships things.',
  photo: null,
  membersCount: null,
};

/**
The profiles the mocked bridge knows: one per peer.
*/
const PEERS: Record<number, ProfileDto> = {
  2: profile,
  3: { id: 3, kind: 'user', title: 'Carol', username: 'carol', about: null, photo: null, membersCount: null },
};

/**
Answers the profile read. Without a body the answer is the profile of the
peer that was asked for.
*/
function installProfileFetch(body?: unknown, status = 200): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const reply = (payload: unknown): Response => Response.json(payload, { status, headers: { 'content-type': 'application/json' } });
      if (body !== undefined) return reply(body);
      const params = (JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as { params?: { chatId?: number } }).params ?? {};
      const chatId = params.chatId ?? 0;
      return reply({ profile: PEERS[chatId] ?? { ...profile, id: chatId, about: null } });
    }),
  );
}

function renderHeader(
  peer: ChatDto = chat,
  options: {
    archived?: boolean;
    canArchive?: boolean;
    canLeave?: boolean;
    onLeaveChat?: () => void;
    onSetArchived?: (archived: boolean) => Promise<void>;
    muted?: boolean;
    canMute?: boolean;
    onSetMuted?: (muted: boolean) => Promise<void>;
    onSearch?: () => void;
    onCall?: () => void;
    callActive?: boolean;
    onOpenScheduled?: () => void;
  } = {},
): void {
  render(
    <ThreadHeader
      chat={peer}
      presence={peer.presence}
      archived={options.archived ?? false}
      onBack={() => {}}
      onSetArchived={options.onSetArchived ?? (async () => {})}
      canArchive={options.canArchive ?? true}
      muted={options.muted ?? false}
      canMute={options.canMute ?? true}
      onSetMuted={options.onSetMuted ?? (async () => {})}
      canLeave={options.canLeave ?? peer.canLeave}
      onLeaveChat={options.onLeaveChat ?? (() => {})}
      onSearch={options.onSearch ?? (() => {})}
      onCall={options.onCall ?? (() => {})}
      callActive={options.callActive ?? false}
      onOpenScheduled={options.onOpenScheduled ?? (() => {})}
    />,
  );
}

function openMenu(title: string = chat.title): HTMLElement {
  fireEvent.click(screen.getByRole('button', { name: `Menu For ${title}` }));
  return screen.getByRole('menu', { name: `Menu For ${title}` });
}

describe('ThreadHeader', () => {
  it('opens the profile from the name and reads it', async () => {
    installProfileFetch();
    renderHeader();

    fireEvent.click(screen.getByRole('button', { name: 'Bob' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Ships things.')).toBeDefined();
    expect(within(dialog).getByText('@bob')).toBeDefined();
    expect(within(dialog).getByText('Online')).toBeDefined();
  });

  it('opens the profile from the picture', async () => {
    installProfileFetch();
    renderHeader();

    fireEvent.click(screen.getByRole('button', { name: 'View The Profile Of Bob' }));

    expect(await screen.findByRole('dialog')).toBeDefined();
  });

  it('reads the profile only when it is asked for', () => {
    const fetchMock = vi.fn(async () => Response.json({ profile }));
    vi.stubGlobal('fetch', fetchMock);
    renderHeader();

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('opens the profile from the menu', async () => {
    installProfileFetch();
    renderHeader();

    const menu = openMenu();
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'View Profile' }));

    expect(await screen.findByRole('dialog')).toBeDefined();
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  });

  it('offers the handle actions only for a chat with a handle', () => {
    installProfileFetch();
    renderHeader();

    const menu = openMenu();
    expect(within(menu).getByRole('menuitem', { name: 'Copy @bob' })).toBeDefined();
    expect(within(menu).getByRole('menuitem', { name: 'Open In Telegram' })).toBeDefined();

    cleanup();
    renderHeader({ ...chat, username: null });
    const plain = openMenu();
    expect(within(plain).getByRole('menuitem', { name: 'View Profile' })).toBeDefined();
    expect(within(plain).queryByRole('menuitem', { name: 'Copy @bob' })).toBeNull();
    expect(within(plain).queryByRole('menuitem', { name: 'Open In Telegram' })).toBeNull();
  });

  it('copies the handle and says so on the item', async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    installProfileFetch();
    renderHeader();

    const menu = openMenu();
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Copy @bob' }));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith('@bob'));
    expect(await within(menu).findByText('Copied')).toBeDefined();
  });

  it('closes the profile with Escape and gives the focus back', async () => {
    installProfileFetch();
    renderHeader();

    const name = screen.getByRole('button', { name: 'Bob' });
    fireEvent.click(name);
    const dialog = await screen.findByRole('dialog');

    fireEvent.keyDown(dialog, { key: 'Escape' });

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(name);
  });

  it('reports a profile that could not be read', async () => {
    installProfileFetch({ error: 'Peer not found' }, 404);
    renderHeader();

    fireEvent.click(screen.getByRole('button', { name: 'Bob' }));

    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(within(dialog).getByText('Peer not found')).toBeDefined());
  });

  it('never describes another peer with the profile it read', async () => {
    installProfileFetch();
    const { rerender } = render(
      <ThreadHeader
        chat={chat}
        presence={chat.presence}
        archived={false}
        onBack={() => {}}
        onSetArchived={async () => {}}
        canArchive
        muted={false}
        canMute
        onSetMuted={async () => {}}
        canLeave={false}
        onLeaveChat={async () => {}}
        onSearch={() => {}}
        onCall={() => {}}
        callActive={false}
        onOpenScheduled={() => {}}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Bob' }));
    expect(await screen.findByText('Ships things.')).toBeDefined();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    const other: ChatDto = { ...chat, id: 3, title: 'Carol', username: 'carol' };
    rerender(
      <ThreadHeader
        chat={other}
        presence={other.presence}
        archived={false}
        onBack={() => {}}
        onSetArchived={async () => {}}
        canArchive
        muted={false}
        canMute
        onSetMuted={async () => {}}
        canLeave={false}
        onLeaveChat={async () => {}}
        onSearch={() => {}}
        onCall={() => {}}
        callActive={false}
        onOpenScheduled={() => {}}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Carol' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByText('Ships things.')).toBeNull();
    expect(within(dialog).getByText('Carol')).toBeDefined();
    expect(within(dialog).getByText('@carol')).toBeDefined();
  });

  it('offers a voice call for a person and not for a group', () => {
    const onCall = vi.fn();
    renderHeader(chat, { onCall });

    fireEvent.click(screen.getByRole('button', { name: 'Call Bob' }));
    expect(onCall).toHaveBeenCalledTimes(1);

    cleanup();
    const group: ChatDto = { ...chat, id: 5, kind: 'group', title: 'The Team' };
    renderHeader(group, { onCall });
    expect(screen.queryByRole('button', { name: 'Call The Team' })).toBeNull();
  });

  it('disables the call button while a call is up', () => {
    const onCall = vi.fn();
    renderHeader(chat, { onCall, callActive: true });

    const button = screen.getByRole('button', { name: 'Call Bob' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(onCall).not.toHaveBeenCalled();
  });

  it('keeps the archive action in the menu and asks before it moves the chat', async () => {
    installProfileFetch();
    const onSetArchived = vi.fn(async () => {});
    renderHeader(chat, { onSetArchived });

    // The header itself carries no archive button any more.
    expect(screen.queryByRole('button', { name: 'Archive Chat' })).toBeNull();

    const menu = openMenu();
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Archive Chat' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Archive This Chat?')).toBeDefined();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(onSetArchived).not.toHaveBeenCalled();

    // The move runs once the reader confirms it.
    const again = openMenu();
    fireEvent.click(within(again).getByRole('menuitem', { name: 'Archive Chat' }));

    const confirmed = await screen.findByRole('dialog');
    fireEvent.click(within(confirmed).getByRole('button', { name: 'Archive' }));

    await waitFor(() => expect(onSetArchived).toHaveBeenCalledWith(true));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('offers to bring an archived chat back', async () => {
    installProfileFetch();
    const onSetArchived = vi.fn(async () => {});
    renderHeader(chat, { archived: true, onSetArchived });

    const menu = openMenu();
    expect(within(menu).queryByRole('menuitem', { name: 'Archive Chat' })).toBeNull();
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Unarchive Chat' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Bring The Chat Back?')).toBeDefined();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Unarchive' }));

    await waitFor(() => expect(onSetArchived).toHaveBeenCalledWith(false));
  });

  it('mutes the open chat from the menu, in the direction it is not in', async () => {
    installProfileFetch();
    const onSetMuted = vi.fn(async () => {});
    renderHeader(chat, { onSetMuted });

    const menu = openMenu();
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Mute' }));

    await waitFor(() => expect(onSetMuted).toHaveBeenCalledWith(true));
    await waitFor(() => expect(screen.queryByRole('menu', { name: 'Menu For Bob' })).toBeNull());
  });

  it('offers Unmute for a muted chat', async () => {
    installProfileFetch();
    const onSetMuted = vi.fn(async () => {});
    renderHeader(chat, { onSetMuted, muted: true });

    const menu = openMenu();
    expect(within(menu).queryByRole('menuitem', { name: 'Mute' })).toBeNull();
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Unmute' }));

    await waitFor(() => expect(onSetMuted).toHaveBeenCalledWith(false));
  });

  it('withholds the mute action from a chat outside the loaded list', async () => {
    installProfileFetch();
    renderHeader(chat, { canMute: false });

    const menu = openMenu();
    expect(within(menu).queryByRole('menuitem', { name: 'Mute' })).toBeNull();
  });

  it('asks the shell to leave a channel, which owns the confirmation', async () => {
    installProfileFetch();
    const onLeaveChat = vi.fn();
    const channel: ChatDto = { ...chat, id: 3, kind: 'channel', title: 'News', username: null, canLeave: true };
    renderHeader(channel, { onLeaveChat });

    const menu = openMenu('News');
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Leave Channel' }));

    expect(onLeaveChat).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(screen.queryByRole('menu', { name: 'Menu For News' })).toBeNull());
  });

  it('offers Leave Group for a supergroup and withholds leave where it is not allowed', () => {
    installProfileFetch();
    const supergroup: ChatDto = { ...chat, id: 3, kind: 'supergroup', title: 'Team', username: null, canLeave: true };
    renderHeader(supergroup);
    expect(within(openMenu('Team')).getByRole('menuitem', { name: 'Leave Group' })).toBeDefined();
    cleanup();

    installProfileFetch();
    renderHeader({ ...supergroup, canLeave: false });
    expect(within(openMenu('Team')).queryByRole('menuitem', { name: 'Leave Group' })).toBeNull();
    cleanup();

    installProfileFetch();
    renderHeader(chat);
    expect(within(openMenu()).queryByRole('menuitem', { name: /^Leave/ })).toBeNull();
  });

  it('opens the chat search from the header', () => {
    installProfileFetch();
    const onSearch = vi.fn();
    renderHeader(chat, { onSearch });

    fireEvent.click(screen.getByRole('button', { name: 'Search In Bob' }));

    expect(onSearch).toHaveBeenCalledTimes(1);
  });

  it('hides the archive move for a chat that is not in the list', () => {
    installProfileFetch();
    renderHeader(chat, { canArchive: false, canMute: false });

    const menu = openMenu();
    expect(within(menu).queryByRole('menuitem', { name: 'Archive Chat' })).toBeNull();
    expect(within(menu).queryByRole('separator')).toBeNull();
  });
});
