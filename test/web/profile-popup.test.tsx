import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProfilePopup } from '../../apps/web/src/components/ProfilePopup';
import type { ChatDto, ProfileDto } from '../../apps/web/src/types';

/**
The peer's profile card.

The card owns the modal behaviours the rest of the SPA expects: focus moves
into it, Tab stays inside, Escape and the scrim close it, and the opener
gets focus back.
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
  canBlock: false,
  canSetAutoDelete: false,
  canEditProfile: false,
  presence: { status: 'online', lastSeenAt: null },
};

const profile: ProfileDto = {
  id: 2,
  kind: 'user',
  title: 'Bob Smith',
  username: 'bobsmith',
  about: 'Ships things.',
  photo: 'v2',
  membersCount: null,
  autoDeletePeriodSeconds: null,
};

function renderPopup(
  options: {
    chat?: ChatDto;
    profile?: ProfileDto | null;
    loading?: boolean;
    error?: string | null;
    onClose?: () => void;
    returnFocus?: () => void;
    autoDeletePeriodSeconds?: number | null;
    onOpenAutoDelete?: () => void;
    onEditProfile?: () => void;
    blocked?: boolean;
    onRequestBlock?: () => void;
    onOpenMembers?: () => void;
    onOpenInviteLinks?: () => void;
  } = {},
): void {
  render(
    <ProfilePopup
      chat={options.chat ?? chat}
      profile={options.profile ?? null}
      loading={options.loading ?? false}
      error={options.error ?? null}
      onClose={options.onClose ?? (() => {})}
      returnFocus={options.returnFocus}
      autoDeletePeriodSeconds={options.autoDeletePeriodSeconds}
      onOpenAutoDelete={options.onOpenAutoDelete}
      onEditProfile={options.onEditProfile}
      blocked={options.blocked}
      onRequestBlock={options.onRequestBlock}
      onOpenMembers={options.onOpenMembers}
      onOpenInviteLinks={options.onOpenInviteLinks}
    />,
  );
}

describe('ProfilePopup', () => {
  it('paints the chat it already knows before the profile read lands', () => {
    renderPopup();

    expect(screen.getByRole('dialog', { name: 'Bob' })).toBeDefined();
    expect(screen.getByText('@bob')).toBeDefined();
    expect(screen.getByText('Online')).toBeDefined();
    expect(screen.queryByText('Ships things.')).toBeNull();
  });

  it('offers Edit Profile only where the editor is offered, and asks to open it', () => {
    renderPopup();
    expect(screen.queryByRole('button', { name: 'Edit Profile' })).toBeNull();
  });

  it('asks to open the editor from the Edit Profile row', () => {
    const onEditProfile = vi.fn();
    renderPopup({
      profile,
      chat: { ...chat, kind: 'channel', canEditProfile: true },
      onEditProfile,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Edit Profile' }));
    expect(onEditProfile).toHaveBeenCalledTimes(1);
  });

  it('fills in the bio, the handle and the member count from the profile', () => {
    const onOpenMembers = vi.fn();
    renderPopup({
      profile: { ...profile, membersCount: 1234 },
      chat: { ...chat, kind: 'supergroup', title: 'Team', username: null, presence: null },
      onOpenMembers,
    });

    expect(screen.getByText('Bob Smith')).toBeDefined();
    expect(screen.getByText('@bobsmith')).toBeDefined();
    expect(screen.getByText('Ships things.')).toBeDefined();
    expect(screen.getByText('1,234 Members')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: /Members/ }));
    expect(onOpenMembers).toHaveBeenCalledTimes(1);
  });

  it('offers no members row where the list cannot be opened', () => {
    renderPopup({
      profile: { ...profile, membersCount: 1234 },
      chat: { ...chat, kind: 'supergroup', title: 'Team', username: null, presence: null },
    });

    expect(screen.queryByRole('button', { name: /Members/ })).toBeNull();
  });

  it('asks to open the invite links from the Invite Link row', () => {
    const onOpenInviteLinks = vi.fn();
    renderPopup({
      profile,
      chat: { ...chat, kind: 'supergroup', title: 'Team' },
      onOpenInviteLinks,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Invite Link' }));
    expect(onOpenInviteLinks).toHaveBeenCalledTimes(1);
  });

  it('offers no invite link row where the links cannot be opened', () => {
    renderPopup({ profile });

    expect(screen.queryByRole('button', { name: 'Invite Link' })).toBeNull();
  });

  it('shows the auto-delete row with the profile period and asks to open the picker', () => {
    const onOpenAutoDelete = vi.fn();
    renderPopup({
      profile: { ...profile, autoDeletePeriodSeconds: 2_678_400 },
      autoDeletePeriodSeconds: null,
      onOpenAutoDelete,
    });

    const row = screen.getByRole('button', { name: /Auto-Delete Messages/ });
    expect(row.textContent).toContain('1 Month');

    fireEvent.click(row);
    expect(onOpenAutoDelete).toHaveBeenCalledOnce();
  });

  it('shows Off for a cleared timer and hides the row without a picker callback', () => {
    const onOpenAutoDelete = vi.fn();
    renderPopup({ autoDeletePeriodSeconds: 0, onOpenAutoDelete });
    expect(screen.getByRole('button', { name: /Auto-Delete Messages/ }).textContent).toContain('Off');

    cleanup();
    renderPopup({ autoDeletePeriodSeconds: 604_800 });
    expect(screen.queryByRole('button', { name: /Auto-Delete Messages/ })).toBeNull();
  });

  it('shows the block row and asks to block the peer', () => {
    const onRequestBlock = vi.fn();
    renderPopup({ onRequestBlock });

    fireEvent.click(screen.getByRole('button', { name: 'Block User' }));
    expect(onRequestBlock).toHaveBeenCalledOnce();
  });

  it('offers Unblock User for a blocked peer and hides the row without a callback', () => {
    const onRequestBlock = vi.fn();
    renderPopup({ blocked: true, onRequestBlock });
    expect(screen.queryByRole('button', { name: 'Block User' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Unblock User' }));
    expect(onRequestBlock).toHaveBeenCalledOnce();

    cleanup();
    renderPopup({});
    expect(screen.queryByRole('button', { name: /block user/i })).toBeNull();
  });

  it('shows the read in flight and then its failure', () => {
    const { rerender } = render(<ProfilePopup chat={chat} profile={null} loading error={null} onClose={() => {}} />);
    expect(screen.getByText('Loading The Profile…')).toBeDefined();

    rerender(<ProfilePopup chat={chat} profile={null} loading={false} error="Could not load" onClose={() => {}} />);
    expect(screen.getByText('Could not load')).toBeDefined();
    expect(screen.queryByText('Ships things.')).toBeNull();
  });

  it('closes on Escape from anywhere', () => {
    const onClose = vi.fn();
    renderPopup({ onClose });

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(onClose).toHaveBeenCalledOnce();
  });

  it('closes on the scrim but not on the card', () => {
    const onClose = vi.fn();
    renderPopup({ onClose });
    const dialog = screen.getByRole('dialog');

    fireEvent.click(dialog);
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.click(dialog.parentElement as HTMLElement);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('keeps Tab inside the card', () => {
    renderPopup();
    const close = screen.getByRole('button', { name: 'Close The Profile' });
    const outside = document.createElement('button');
    // eslint-disable-next-line unicorn/prefer-dom-node-append -- the Workers `Element.append` overload the test project's types merge in accepts no nodes, so `appendChild` is the form both projects type-check.
    document.body.appendChild(outside);

    outside.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(close);

    close.focus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(close);

    fireEvent.keyDown(document, { key: 'ArrowDown' });
    outside.remove();
  });

  it('returns focus to the opener when it unmounts', () => {
    const opener = document.createElement('button');
    // eslint-disable-next-line unicorn/prefer-dom-node-append -- the Workers `Element.append` overload the test project's types merge in accepts no nodes, so `appendChild` is the form both projects type-check.
    document.body.appendChild(opener);
    opener.focus();

    const { unmount } = render(<ProfilePopup chat={chat} profile={null} loading={false} error={null} onClose={() => {}} />);
    unmount();

    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it('uses the caller’s return-focus callback when it supplies one', () => {
    const returnFocus = vi.fn();
    const { unmount } = render(
      <ProfilePopup chat={chat} profile={null} loading={false} error={null} onClose={() => {}} returnFocus={returnFocus} />,
    );

    unmount();

    expect(returnFocus).toHaveBeenCalledOnce();
  });
});
