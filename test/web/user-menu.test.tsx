import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UserMenu } from '../../apps/web/src/components/UserMenu';
import type { MeDto } from '../../apps/web/src/types';

afterEach(cleanup);

const me: MeDto = { id: 1, firstName: 'Ada', lastName: 'Lovelace', username: 'ada', phone: null, photo: null };

const pwa = { canInstall: false, install: () => {} };

function renderMenu(onSignOut: () => Promise<void> | void = async () => {}, onOpenSettings: () => void = () => {}): HTMLButtonElement {
  render(<UserMenu me={me} connected pwa={pwa} onSignOut={onSignOut} onOpenArchive={() => {}} onOpenSettings={onOpenSettings} />);
  return screen.getByRole('button', { name: 'Account menu for Ada Lovelace' });
}

function renderStatus(connected: boolean): HTMLButtonElement {
  render(
    <UserMenu me={me} connected={connected} pwa={pwa} onSignOut={async () => {}} onOpenArchive={() => {}} onOpenSettings={() => {}} />,
  );
  return screen.getByRole('button', { name: 'Account menu for Ada Lovelace' });
}

function openMenu(trigger: HTMLButtonElement): HTMLElement {
  fireEvent.click(trigger);
  return screen.getByRole('menu', { name: 'Account menu' });
}

function requestSignOut(trigger: HTMLButtonElement): HTMLElement {
  const menu = openMenu(trigger);
  fireEvent.click(within(menu).getByRole('menuitem', { name: 'Sign Out' }));
  return screen.getByRole('dialog', { name: 'Sign Out Of Telegram?' });
}

describe('UserMenu', () => {
  it('shows the connected state as Online with a green badge on the avatar', () => {
    const trigger = renderStatus(true);

    expect(screen.getByText('Online')).toBeDefined();
    const badge = trigger.querySelector('[data-status="online"]');
    expect(badge).not.toBeNull();
    expect(badge?.className).toContain('bg-online');
    expect(badge?.getAttribute('aria-hidden')).toBe('true');
  });

  it('shows the disconnected state as Connecting with an amber badge', () => {
    const trigger = renderStatus(false);

    expect(screen.getByText('Connecting…')).toBeDefined();
    const badge = trigger.querySelector('[data-status="pending"]');
    expect(badge).not.toBeNull();
    expect(badge?.className).toContain('bg-warn');
  });

  it('opens the account menu from the profile control and keeps sign out inside', () => {
    const onSignOut = vi.fn();
    const trigger = renderMenu(onSignOut);

    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('menu', { name: 'Account menu' })).toBeNull();

    const menu = openMenu(trigger);
    // Archived Chats is the first item now that appearance moved to Settings.
    const archiveItem = within(menu).getByRole('menuitem', { name: 'Archived Chats' }) as HTMLButtonElement;

    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(within(menu).getByText('@ada')).toBeDefined();
    expect(document.activeElement).toBe(archiveItem);
    expect(within(menu).queryByRole('menuitem', { name: 'Light Mode' })).toBeNull();
    expect(within(menu).queryByRole('radio', { name: 'Telegram Blue' })).toBeNull();
    expect(onSignOut).not.toHaveBeenCalled();
  });

  it('opens the settings screen from the account menu and closes the menu', async () => {
    const onOpenSettings = vi.fn();
    const trigger = renderMenu(async () => {}, onOpenSettings);

    const menu = openMenu(trigger);
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Settings' }));

    expect(onOpenSettings).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  });

  it('shows the phone handle with a plus when the account has no username', () => {
    render(
      <UserMenu
        me={{ ...me, username: null, phone: '15551234567' }}
        connected
        pwa={pwa}
        onSignOut={async () => {}}
        onOpenArchive={() => {}}
        onOpenSettings={() => {}}
      />,
    );
    const trigger = screen.getByRole('button', { name: 'Account menu for Ada Lovelace' }) as HTMLButtonElement;

    const menu = openMenu(trigger);

    expect(within(menu).getByText('+15551234567')).toBeDefined();
  });

  it('opens the archive from the profile menu and closes the menu', async () => {
    const onOpenArchive = vi.fn();
    render(<UserMenu me={me} connected pwa={pwa} onSignOut={async () => {}} onOpenArchive={onOpenArchive} onOpenSettings={() => {}} />);
    const trigger = screen.getByRole('button', { name: 'Account menu for Ada Lovelace' }) as HTMLButtonElement;

    const menu = openMenu(trigger);
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Archived Chats' }));

    expect(onOpenArchive).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  });

  it('offers the install only while the browser raised the prompt', async () => {
    const install = vi.fn();
    render(
      <UserMenu
        me={me}
        connected
        pwa={{ canInstall: true, install }}
        onSignOut={async () => {}}
        onOpenArchive={() => {}}
        onOpenSettings={() => {}}
      />,
    );
    const trigger = screen.getByRole('button', { name: 'Account menu for Ada Lovelace' }) as HTMLButtonElement;

    const menu = openMenu(trigger);
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Install App' }));

    expect(install).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  });

  it('keeps the install out of the menu when there is no offer', () => {
    const trigger = renderStatus(true);

    const menu = openMenu(trigger);
    expect(within(menu).queryByRole('menuitem', { name: 'Install App' })).toBeNull();
  });

  it('asks for confirmation and cancels without signing out', async () => {
    const onSignOut = vi.fn(async () => {});
    const trigger = renderMenu(onSignOut);

    const dialog = requestSignOut(trigger);

    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(within(dialog).getByText(/ends the session on this client/i)).toBeDefined();
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(onSignOut).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    expect(onSignOut).not.toHaveBeenCalled();
  });

  it('confirms once and disables both actions while signing out', async () => {
    let finish: () => void = () => {};
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const onSignOut = vi.fn(() => pending);
    const trigger = renderMenu(onSignOut);

    const dialog = requestSignOut(trigger);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sign Out' }));

    expect(onSignOut).toHaveBeenCalledTimes(1);
    expect((within(dialog).getByRole('button', { name: 'Cancel' }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(dialog).getByRole('button', { name: 'Signing Out…' }) as HTMLButtonElement).disabled).toBe(true);

    await act(async () => {
      finish();
      await pending;
    });

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('dismisses the menu and the confirmation with Escape', async () => {
    const onSignOut = vi.fn();
    const trigger = renderMenu(onSignOut);

    fireEvent.keyDown(openMenu(trigger), { key: 'Escape' });

    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(document.activeElement).toBe(trigger);

    const dialog = requestSignOut(trigger);
    fireEvent.keyDown(dialog, { key: 'Escape' });

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(onSignOut).not.toHaveBeenCalled();
  });
});
