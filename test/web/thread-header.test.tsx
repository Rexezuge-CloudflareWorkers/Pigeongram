import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ThreadHeader } from '../../apps/web/src/components/ThreadHeader';
import type { TypingIndicator } from '../../apps/web/src/state/typing';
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
  canBlock: false,
  canSetAutoDelete: false,
  canEditProfile: false,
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
  autoDeletePeriodSeconds: null,
};

/**
The profiles the mocked bridge knows: one per peer.
*/
const PEERS: Record<number, ProfileDto> = {
  2: profile,
  3: {
    id: 3,
    kind: 'user',
    title: 'Carol',
    username: 'carol',
    about: null,
    photo: null,
    membersCount: null,
    autoDeletePeriodSeconds: null,
  },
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
    onRequestMute?: () => void;
    autoDeletePeriodSeconds?: number | null;
    canSetAutoDelete?: boolean;
    onSetAutoDelete?: (periodSeconds: number) => Promise<void>;
    blocked?: boolean;
    canBlock?: boolean;
    onRequestBlock?: () => void;
    onSearch?: () => void;
    onCall?: () => void;
    callActive?: boolean;
    onOpenScheduled?: () => void;
    onOpenChat?: (chat: ChatDto) => void;
    typing?: TypingIndicator | null;
    topicTitle?: string | null;
    onBackToTopics?: () => void;
  } = {},
): void {
  render(
    <ThreadHeader
      chat={peer}
      presence={peer.presence}
      typing={options.typing ?? null}
      topicTitle={options.topicTitle ?? null}
      onBackToTopics={options.onBackToTopics}
      archived={options.archived ?? false}
      onBack={() => {}}
      onSetArchived={options.onSetArchived ?? (async () => {})}
      canArchive={options.canArchive ?? true}
      muted={options.muted ?? false}
      canMute={options.canMute ?? true}
      onRequestMute={options.onRequestMute ?? (() => {})}
      autoDeletePeriodSeconds={options.autoDeletePeriodSeconds ?? null}
      canSetAutoDelete={options.canSetAutoDelete ?? false}
      onSetAutoDelete={options.onSetAutoDelete ?? (async () => {})}
      onError={() => {}}
      blocked={options.blocked ?? false}
      canBlock={options.canBlock ?? false}
      onRequestBlock={options.onRequestBlock ?? (() => {})}
      canLeave={options.canLeave ?? peer.canLeave}
      onLeaveChat={options.onLeaveChat ?? (() => {})}
      onSearch={options.onSearch ?? (() => {})}
      onCall={options.onCall ?? (() => {})}
      callActive={options.callActive ?? false}
      onOpenScheduled={options.onOpenScheduled ?? (() => {})}
      onOpenChat={options.onOpenChat ?? (() => {})}
      selfId={null}
      memberChange={null}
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

  it('opens the member list from the profile and opens a member chat', async () => {
    const onOpenChat = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as { method?: string };
        if (body.method === 'getChatMembers') {
          return Response.json({
            members: [
              { peer: { ...chat, id: 7, title: 'Bob' }, role: 'member', rank: null, joinedAt: null, adminRights: null, permissions: null },
            ],
            total: 1,
          });
        }
        return Response.json({
          profile: { ...profile, id: -10_020, kind: 'supergroup', title: 'Team', membersCount: 1 },
        });
      }),
    );
    const group: ChatDto = { ...chat, id: -10_020, kind: 'supergroup', title: 'Team', username: null, presence: null };
    renderHeader(group, { onOpenChat });

    fireEvent.click(screen.getByRole('button', { name: 'Team' }));
    const popup = await screen.findByRole('dialog');
    fireEvent.click(await within(popup).findByRole('button', { name: /Members/ }));

    const dialogs = await screen.findAllByRole('dialog');
    const members = dialogs.at(-1);
    if (!members) throw new Error('no members dialog');
    fireEvent.click(await within(members).findByRole('button', { name: /Bob/ }));

    expect(onOpenChat).toHaveBeenCalledWith(expect.objectContaining({ id: 7, title: 'Bob' }));
  });

  it('opens the invite links from the profile for a chat the account administers', async () => {
    let created = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as { method?: string };
        const inviteLink = (link: string, isPrimary: boolean) => ({
          link,
          isPrimary,
          name: null,
          isMine: true,
          creatorId: 99,
          createdAt: 1_700_000_000_000,
          expiresAt: null,
          usageLimit: null,
          usage: 0,
          approvalNeeded: false,
          pendingApprovals: 0,
          revoked: false,
        });
        if (body.method === 'getChatInviteLinks') {
          const links = [inviteLink('https://t.me/+HeaderLink1', true), inviteLink('https://t.me/+HeaderLink2', false)];
          if (created) links.push(inviteLink('https://t.me/+HeaderLink3', false));
          return Response.json({ links });
        }
        if (body.method === 'createChatInviteLink') {
          created = true;
          return Response.json({ chatId: -10_020, link: inviteLink('https://t.me/+HeaderLink3', false) });
        }
        if (body.method === 'revokeChatInviteLink') {
          return Response.json({
            chatId: -10_020,
            link: { ...inviteLink('https://t.me/+HeaderLink2', false), revoked: true },
            primaryReplaced: false,
          });
        }
        if (body.method === 'regenerateChatInviteLink') {
          return Response.json({ chatId: -10_020, link: inviteLink('https://t.me/+HeaderLink9', true) });
        }
        return Response.json({
          profile: { ...profile, id: -10_020, kind: 'supergroup', title: 'Team', membersCount: 1 },
        });
      }),
    );
    const group: ChatDto = {
      ...chat,
      id: -10_020,
      kind: 'supergroup',
      title: 'Team',
      username: null,
      presence: null,
      canManageInviteLinks: true,
    };
    renderHeader(group);

    fireEvent.click(screen.getByRole('button', { name: 'Team' }));
    const popup = await screen.findByRole('dialog');
    fireEvent.click(await within(popup).findByRole('button', { name: 'Invite Link' }));

    const dialogs = await screen.findAllByRole('dialog');
    const links = dialogs.at(-1);
    if (!links) throw new Error('no invite links dialog');
    expect(await within(links).findByText('https://t.me/+HeaderLink1')).toBeDefined();

    // The dialog's writes ride the real bridge client from here: creating
    // re-reads, and both confirmations settle through their dialogs.
    fireEvent.click(within(links).getByRole('button', { name: 'Create Link' }));
    expect(await within(links).findByText('https://t.me/+HeaderLink3')).toBeDefined();
    fireEvent.click(within(links).getByRole('button', { name: 'Regenerate Link' }));
    fireEvent.click(within(screen.getAllByRole('dialog').at(-1)!).getByRole('button', { name: 'Regenerate Link' }));
    await waitFor(() => expect(screen.getAllByRole('dialog')).toHaveLength(1));
    fireEvent.click(within(links).getAllByRole('button', { name: 'Revoke Link' }).at(0)!);
    fireEvent.click(within(screen.getAllByRole('dialog').at(-1)!).getByRole('button', { name: 'Revoke Link' }));
    await waitFor(() => expect(screen.getAllByRole('dialog')).toHaveLength(1));
  });

  it('opens the profile editor for an editable chat and saves through it', async () => {
    installProfileFetch();
    const editable: ChatDto = {
      ...chat,
      id: -10_020,
      kind: 'channel',
      title: 'Announcements',
      username: 'announce',
      presence: null,
      canEditProfile: true,
    };
    renderHeader(editable);

    fireEvent.click(screen.getByRole('button', { name: 'Announcements' }));
    const popup = await screen.findByRole('dialog');
    fireEvent.click(within(popup).getByRole('button', { name: 'Edit Profile' }));

    const editor = await screen.findByRole('dialog');
    expect((within(editor).getByLabelText(/Title/) as HTMLInputElement).value).toBe('Announcements');
    fireEvent.change(within(editor).getByLabelText(/Title/), { target: { value: 'News' } });
    fireEvent.click(within(editor).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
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

  it('shows a composing peer in place of the presence', () => {
    renderHeader(chat, { typing: { action: 'typing', userTitle: 'Bob' } });

    expect(screen.getByText('Typing…')).toBeDefined();
    expect(screen.queryByText('Online')).toBeNull();
  });

  it('shows the topic title under the chat name, until someone composes', () => {
    renderHeader(chat, { topicTitle: 'News' });
    expect(screen.getByText('News')).toBeDefined();
    expect(screen.queryByText('Online')).toBeNull();

    cleanup();
    renderHeader(chat, { topicTitle: 'News', typing: { action: 'typing', userTitle: 'Bob' } });
    expect(screen.getByText('Typing…')).toBeDefined();
    expect(screen.queryByText('News')).toBeNull();
  });

  it('steps back to the topics list from the header while in a topic', () => {
    const onBackToTopics = vi.fn();
    renderHeader(chat, { topicTitle: 'News', onBackToTopics });

    fireEvent.click(screen.getByRole('button', { name: 'Back To Topics' }));

    expect(onBackToTopics).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Back To Chat List' })).toBeNull();
  });

  it('names a composing member in a group, and a recording voice note by its action', () => {
    const group: ChatDto = { ...chat, id: -5, kind: 'group', title: 'Team', presence: null };

    renderHeader(group, { typing: { action: 'recording', userTitle: 'Ada Lovelace' } });

    expect(screen.getByText('Ada Lovelace Is Recording…')).toBeDefined();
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
    // Focus returns on unmount, which the exit beat delays by a tick; poll
    // for it rather than reading the element the frame after the dialog went.
    await waitFor(() => expect(document.activeElement).toBe(name));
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
        typing={null}
        archived={false}
        onBack={() => {}}
        onSetArchived={async () => {}}
        canArchive
        muted={false}
        canMute
        onRequestMute={() => {}}
        autoDeletePeriodSeconds={null}
        canSetAutoDelete={false}
        onSetAutoDelete={async () => {}}
        onError={() => {}}
        blocked={false}
        canBlock={false}
        onRequestBlock={() => {}}
        canLeave={false}
        onLeaveChat={async () => {}}
        onSearch={() => {}}
        onCall={() => {}}
        callActive={false}
        onOpenScheduled={() => {}}
        onOpenChat={() => {}}
        selfId={null}
        memberChange={null}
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
        typing={null}
        archived={false}
        onBack={() => {}}
        onSetArchived={async () => {}}
        canArchive
        muted={false}
        canMute
        onRequestMute={() => {}}
        autoDeletePeriodSeconds={null}
        canSetAutoDelete={false}
        onSetAutoDelete={async () => {}}
        onError={() => {}}
        blocked={false}
        canBlock={false}
        onRequestBlock={() => {}}
        canLeave={false}
        onLeaveChat={async () => {}}
        onSearch={() => {}}
        onCall={() => {}}
        callActive={false}
        onOpenScheduled={() => {}}
        onOpenChat={() => {}}
        selfId={null}
        memberChange={null}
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

  it('asks the shell to mute the open chat from the menu, in the direction it is not in', async () => {
    installProfileFetch();
    const onRequestMute = vi.fn();
    renderHeader(chat, { onRequestMute });

    const menu = openMenu();
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Mute' }));

    await waitFor(() => expect(onRequestMute).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.queryByRole('menu', { name: 'Menu For Bob' })).toBeNull());
  });

  it('asks the shell to unmute a muted chat', async () => {
    installProfileFetch();
    const onRequestMute = vi.fn();
    renderHeader(chat, { onRequestMute, muted: true });

    const menu = openMenu();
    expect(within(menu).queryByRole('menuitem', { name: 'Mute' })).toBeNull();
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Unmute' }));

    await waitFor(() => expect(onRequestMute).toHaveBeenCalledOnce());
  });

  it('withholds the mute action from a chat outside the loaded list', async () => {
    installProfileFetch();
    renderHeader(chat, { canMute: false });

    const menu = openMenu();
    expect(within(menu).queryByRole('menuitem', { name: 'Mute' })).toBeNull();
  });

  it('asks the shell to block the open chat peer, which owns the confirmation', async () => {
    installProfileFetch();
    const onRequestBlock = vi.fn();
    renderHeader(chat, { onRequestBlock, canBlock: true });

    const menu = openMenu();
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Block User' }));

    await waitFor(() => expect(onRequestBlock).toHaveBeenCalledOnce());
  });

  it('offers Unblock User for a blocked peer and withholds Block without the capability', async () => {
    installProfileFetch();
    const onRequestBlock = vi.fn();
    renderHeader(chat, { onRequestBlock, canBlock: true, blocked: true });

    const menu = openMenu();
    expect(within(menu).queryByRole('menuitem', { name: 'Block User' })).toBeNull();
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Unblock User' }));
    await waitFor(() => expect(onRequestBlock).toHaveBeenCalledOnce());

    cleanup();
    renderHeader(chat, { onRequestBlock, canBlock: false });
    const bare = openMenu();
    expect(within(bare).queryByRole('menuitem', { name: /Block User/ })).toBeNull();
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

  it('withholds the auto-delete action where the timer may not be set', async () => {
    installProfileFetch();
    renderHeader();

    const menu = openMenu();
    expect(within(menu).queryByRole('menuitem', { name: 'Auto-Delete Messages' })).toBeNull();
  });

  it('opens the auto-delete picker from the menu and saves the chosen preset', async () => {
    installProfileFetch();
    const onSetAutoDelete = vi.fn(async () => {});
    renderHeader(chat, { canSetAutoDelete: true, autoDeletePeriodSeconds: 604_800, onSetAutoDelete });

    const menu = openMenu();
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Auto-Delete Messages' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Auto-Delete Messages')).toBeDefined();
    const current = within(dialog).getByRole('radio', { name: '1 Week' }) as HTMLInputElement;
    expect(current.checked).toBe(true);
    // The current value is already applied: nothing to save yet.
    expect((within(dialog).getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(within(dialog).getByRole('radio', { name: '1 Day' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onSetAutoDelete).toHaveBeenCalledWith(86_400));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('saves Off as a zero period', async () => {
    installProfileFetch();
    const onSetAutoDelete = vi.fn(async () => {});
    renderHeader(chat, { canSetAutoDelete: true, autoDeletePeriodSeconds: 86_400, onSetAutoDelete });

    fireEvent.click(within(openMenu()).getByRole('menuitem', { name: 'Auto-Delete Messages' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Off' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onSetAutoDelete).toHaveBeenCalledWith(0));
  });

  it('shows a non-preset current period as its own checked row', async () => {
    installProfileFetch();
    renderHeader(chat, { canSetAutoDelete: true, autoDeletePeriodSeconds: 3600 });

    fireEvent.click(within(openMenu()).getByRole('menuitem', { name: 'Auto-Delete Messages' }));
    const dialog = await screen.findByRole('dialog');

    const current = within(dialog).getByRole('radio', { name: 'Current: 1 Hour' }) as HTMLInputElement;
    expect(current.checked).toBe(true);
    expect((within(dialog).getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('withholds Save while the current period is unknown and nothing is picked', async () => {
    installProfileFetch();
    renderHeader(chat, { canSetAutoDelete: true, autoDeletePeriodSeconds: null });

    fireEvent.click(within(openMenu()).getByRole('menuitem', { name: 'Auto-Delete Messages' }));
    const dialog = await screen.findByRole('dialog');

    expect((within(dialog).getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(dialog).queryByRole('radio', { checked: true })).toBeNull();
  });

  it('shows the current auto-delete period in the profile and opens the picker from it', async () => {
    installProfileFetch();
    renderHeader(chat, { canSetAutoDelete: true, autoDeletePeriodSeconds: 604_800 });

    fireEvent.click(screen.getByRole('button', { name: 'Bob' }));
    const popup = await screen.findByRole('dialog');
    const row = within(popup).getByRole('button', { name: /Auto-Delete Messages/ });
    expect(within(row).getByText('1 Week')).toBeDefined();

    fireEvent.click(row);
    const picker = await screen.findByRole('dialog');
    expect(within(picker).getByText('New Messages In This Chat Will Be Automatically Deleted After The Selected Period.')).toBeDefined();
    expect(screen.queryByText('Ships things.')).toBeNull();
  });

  it('hides the profile auto-delete row where the timer may not be set', async () => {
    installProfileFetch();
    renderHeader();

    fireEvent.click(screen.getByRole('button', { name: 'Bob' }));
    const popup = await screen.findByRole('dialog');
    await waitFor(() => expect(within(popup).getByText('Ships things.')).toBeDefined());
    expect(within(popup).queryByRole('button', { name: /Auto-Delete Messages/ })).toBeNull();
  });
});
