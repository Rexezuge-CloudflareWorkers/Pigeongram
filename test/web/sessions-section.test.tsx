import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const bridge = vi.hoisted(() => ({
  getAuthorizations: vi.fn(),
}));
vi.mock('../../apps/web/src/api', () => bridge);

const { SessionsSection } = await import('../../apps/web/src/components/SessionsSection');
import type { AuthorizationDto } from '../../apps/web/src/types';

/**
The active-sessions section: the current session leads, the rest follow
in Telegram's order, each row naming its device, app, place and dates.
Badges appear only where Telegram set the flag, and a failed read names
itself with a retry instead of painting another account-day's disk copy
— there is none: the list is memory-only by design.
*/

function session(overrides: Partial<AuthorizationDto> = {}): AuthorizationDto {
  return {
    hash: '1',
    current: false,
    officialApp: true,
    passwordPending: false,
    unconfirmed: false,
    appName: 'Telegram',
    appVersion: '10.0',
    deviceModel: 'Pixel',
    platform: 'Android',
    systemVersion: '14',
    apiId: 123,
    dateCreated: 1_700_000_000_000,
    dateActive: 1_760_000_000_000,
    ip: '203.0.113.7',
    country: 'Nowhereland',
    region: 'North',
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function rows(): HTMLElement[] {
  return screen.getAllByRole('listitem');
}

describe('SessionsSection', () => {
  it('shows the loading spinner while the read is in flight', () => {
    bridge.getAuthorizations.mockImplementation(() => new Promise(() => {}));
    render(<SessionsSection />);

    expect(screen.getByText('Loading Sessions…')).toBeDefined();
  });

  it('leads with the current session, then the others in Telegram order', async () => {
    bridge.getAuthorizations.mockResolvedValue([
      session({ hash: 'a', deviceModel: 'Phone A' }),
      session({ hash: 'b', current: true, deviceModel: 'This Device' }),
      session({ hash: 'c', deviceModel: 'Tablet B' }),
    ]);
    render(<SessionsSection />);

    await waitFor(() => expect(rows()).toHaveLength(3));
    expect(rows()[0].textContent).toContain('This Device');
    expect(rows()[1].textContent).toContain('Phone A');
    expect(rows()[2].textContent).toContain('Tablet B');

    const headings = screen.getAllByRole('heading');
    expect(headings.map((heading) => heading.textContent)).toEqual(['Current Device', 'Other Sessions']);
  });

  it('notes when there are no other sessions', async () => {
    bridge.getAuthorizations.mockResolvedValue([session({ hash: 'b', current: true, deviceModel: 'This Device' })]);
    render(<SessionsSection />);

    await waitFor(() => expect(screen.getByText('No Other Sessions.')).toBeDefined());
    expect(screen.queryByText('No Sessions Found.')).toBeNull();
  });

  it('notes an empty session list', async () => {
    bridge.getAuthorizations.mockResolvedValue([]);
    render(<SessionsSection />);

    await waitFor(() => expect(screen.getByText('No Sessions Found.')).toBeDefined());
  });

  it('badges only the sessions Telegram flagged', async () => {
    bridge.getAuthorizations.mockResolvedValue([
      session({ hash: 'b', current: true, deviceModel: 'This Device' }),
      session({ hash: 'c', deviceModel: 'Tablet B', passwordPending: true, unconfirmed: true }),
      session({ hash: 'd', deviceModel: 'Phone D' }),
    ]);
    render(<SessionsSection />);

    await waitFor(() => expect(rows()).toHaveLength(3));
    // The current session leads (hook-side partition) and carries its badge.
    expect(rows()[0].textContent).toContain('Current Device');
    expect(rows()[1].textContent).toContain('Password Pending');
    expect(rows()[1].textContent).toContain('Unconfirmed');
    // A plain session carries no badge at all.
    expect(rows()[2].textContent).not.toContain('Current Device');
    expect(rows()[2].textContent).not.toContain('Password Pending');
    expect(rows()[2].textContent).not.toContain('Unconfirmed');
    expect(screen.queryAllByText('Password Pending')).toHaveLength(1);
    expect(screen.queryAllByText('Unconfirmed')).toHaveLength(1);
  });

  it('falls back to the app name when Telegram names no device', async () => {
    bridge.getAuthorizations.mockResolvedValue([
      session({ hash: 'b', current: true, deviceModel: '', appName: 'Telegram Desktop', appVersion: '5.0' }),
    ]);
    render(<SessionsSection />);

    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(screen.getByText('Telegram Desktop')).toBeDefined();
  });

  it('names the app, platform, place and dates under the device', async () => {
    bridge.getAuthorizations.mockResolvedValue([session({ hash: 'b', current: true })]);
    render(<SessionsSection />);

    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(rows()[0].textContent).toContain('Telegram 10.0');
    expect(rows()[0].textContent).toContain('Android');
    expect(rows()[0].textContent).toContain('203.0.113.7');
    expect(rows()[0].textContent).toContain('Nowhereland');
    expect(rows()[0].textContent).toContain('North');
    expect(rows()[0].textContent).toContain('Last Active');
    expect(rows()[0].textContent).toContain('Created');
  });

  it('offers a retry that reads again after a failed read', async () => {
    bridge.getAuthorizations.mockRejectedValueOnce(new Error('The bridge is gone.'));
    bridge.getAuthorizations.mockResolvedValue([session({ hash: 'b', current: true, deviceModel: 'This Device' })]);
    render(<SessionsSection />);

    await waitFor(() => expect(screen.getByText('Sessions Could Not Be Loaded.')).toBeDefined());
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    await waitFor(() => expect(rows()[0].textContent).toContain('This Device'));
    expect(bridge.getAuthorizations).toHaveBeenCalledTimes(2);
  });
});
