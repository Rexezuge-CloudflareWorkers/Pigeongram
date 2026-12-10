import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatInviteLinkDto } from '../../apps/web/src/types';

/**
The invite links dialog.

The list reads fresh on open, copy is offered only for the account's own
full links, and every write is answer-first: the dialog re-reads on the
bridge's word, and a refusal toasts instead of repainting.
*/

const api = vi.hoisted(() => ({
  fetchChatInviteLinks: vi.fn(),
  createChatInviteLink: vi.fn(),
  revokeChatInviteLink: vi.fn(),
  regenerateChatInviteLink: vi.fn(),
}));
vi.mock('../../apps/web/src/api', () => api);

const { InviteLinksDialog } = await import('../../apps/web/src/components/InviteLinksDialog');

const CHAT_ID = -100_123;
const PRIMARY = 'https://t.me/+PrimaryLink1';
const EXTRA = 'https://t.me/+ExtraLink22';
const CENSORED = 'https://t.me/+CensoredLin...';

function inviteLink(link: string, overrides: Partial<ChatInviteLinkDto> = {}): ChatInviteLinkDto {
  return {
    link,
    isPrimary: false,
    isMine: true,
    creatorId: 99,
    createdAt: 1_700_000_000_000,
    expiresAt: null,
    usageLimit: null,
    usage: 0,
    approvalNeeded: false,
    pendingApprovals: 0,
    revoked: false,
    ...overrides,
  };
}

function topDialog(): HTMLElement {
  const dialogs = screen.getAllByRole('dialog');
  const dialog = dialogs.at(-1);
  if (!dialog) throw new Error('no dialog');
  return dialog;
}

interface RenderOptions {
  onClose?: () => void;
  onError?: (message: string) => void;
}

function renderDialog(options: RenderOptions = {}): void {
  render(
    <InviteLinksDialog
      chatId={CHAT_ID}
      chatTitle="Team"
      onClose={options.onClose ?? (() => {})}
      onError={options.onError ?? (() => {})}
      returnFocus={() => {}}
    />,
  );
}

function stubClipboard(writeText: ReturnType<typeof vi.fn>): void {
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
}

beforeEach(() => {
  vi.clearAllMocks();
  api.fetchChatInviteLinks.mockResolvedValue({ links: [inviteLink(PRIMARY, { isPrimary: true }), inviteLink(EXTRA)] });
  api.createChatInviteLink.mockResolvedValue({ chatId: CHAT_ID, link: inviteLink('https://t.me/+MadeLink33') });
  api.revokeChatInviteLink.mockResolvedValue({ chatId: CHAT_ID, link: inviteLink(EXTRA, { revoked: true }), primaryReplaced: false });
  api.regenerateChatInviteLink.mockResolvedValue({
    chatId: CHAT_ID,
    link: inviteLink('https://t.me/+NewPrimary44', { isPrimary: true }),
  });
});

afterEach(() => {
  cleanup();
  delete (navigator as { clipboard?: unknown }).clipboard;
});

describe('InviteLinksDialog', () => {
  it('renders the primary and created links with their usage', async () => {
    api.fetchChatInviteLinks.mockResolvedValue({
      links: [inviteLink(PRIMARY, { isPrimary: true, usage: 2 }), inviteLink(EXTRA, { approvalNeeded: true, pendingApprovals: 1 })],
    });
    renderDialog();

    expect(await screen.findByText(PRIMARY)).toBeDefined();
    expect(screen.getByText(EXTRA)).toBeDefined();
    expect(screen.getByText('Primary Link')).toBeDefined();
    expect(screen.getByText('Your Link')).toBeDefined();
    // The primary link's meta line and the create form's no-term choice.
    expect(screen.getAllByText(/Never Expires/)).toHaveLength(2);
    expect(screen.getByText(/Joins: 2/)).toBeDefined();
    expect(screen.getByText(/Approval Needed/)).toBeDefined();
    expect(screen.getByText(/Pending Approvals: 1/)).toBeDefined();
  });

  it('offers no copy or revoke for a censored link, and regeneration for the primary', async () => {
    api.fetchChatInviteLinks.mockResolvedValue({
      links: [inviteLink(PRIMARY, { isPrimary: true }), inviteLink(CENSORED, { isMine: false })],
    });
    renderDialog();

    expect(await screen.findByText(CENSORED)).toBeDefined();
    expect(screen.getAllByRole('button', { name: /Copy Link/ })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Regenerate Link' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Revoke Link' })).toBeNull();
  });

  it('copies a full link and says so', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubClipboard(writeText);
    renderDialog();
    expect(await screen.findByText(EXTRA)).toBeDefined();

    fireEvent.click(screen.getAllByRole('button', { name: /Copy Link/ }).at(-1)!);

    await waitFor(() => expect(writeText).toHaveBeenCalledWith(EXTRA));
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeDefined();
  });

  it('reports a failed copy instead of claiming success', async () => {
    stubClipboard(vi.fn().mockRejectedValue(new Error('denied')));
    const onError = vi.fn();
    renderDialog({ onError });
    expect(await screen.findByText(EXTRA)).toBeDefined();

    fireEvent.click(screen.getAllByRole('button', { name: /Copy Link/ }).at(-1)!);

    await waitFor(() => expect(onError).toHaveBeenCalledWith('The Link Could Not Be Copied.'));
  });

  it('creates a permanent link by default, then re-reads the list', async () => {
    renderDialog();
    expect(await screen.findByText(EXTRA)).toBeDefined();
    const readsBefore = api.fetchChatInviteLinks.mock.calls.length;

    fireEvent.click(screen.getByRole('button', { name: 'Create Link' }));

    await waitFor(() =>
      expect(api.createChatInviteLink).toHaveBeenCalledWith({
        chatId: CHAT_ID,
        expiresAt: null,
        usageLimit: undefined,
        approvalNeeded: false,
      }),
    );
    await waitFor(() => expect(api.fetchChatInviteLinks.mock.calls.length).toBeGreaterThan(readsBefore));
  });

  it('creates a termed, capped, approval-gated link from the form', async () => {
    renderDialog();
    expect(await screen.findByText(EXTRA)).toBeDefined();
    const before = Date.now();

    fireEvent.click(screen.getAllByRole('radio').at(1)!);
    fireEvent.change(screen.getByPlaceholderText('Maximum Uses (Optional)'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Create Link' }));

    await waitFor(() => expect(api.createChatInviteLink).toHaveBeenCalled());
    const params = api.createChatInviteLink.mock.calls.at(0)?.[0] as {
      chatId: number;
      expiresAt: number;
      usageLimit: number;
      approvalNeeded: boolean;
    };
    expect(params.chatId).toBe(CHAT_ID);
    expect(params.usageLimit).toBe(5);
    expect(params.approvalNeeded).toBe(true);
    expect(params.expiresAt).toBeGreaterThanOrEqual(before + 604_800_000 - 1000);
    expect(params.expiresAt).toBeLessThanOrEqual(Date.now() + 604_800_000 + 1000);
  });

  it('refuses an out-of-range use cap in the form, without a bridge call', async () => {
    renderDialog();
    expect(await screen.findByText(EXTRA)).toBeDefined();

    fireEvent.change(screen.getByPlaceholderText('Maximum Uses (Optional)'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Link' }));

    expect(await screen.findByRole('alert')).toBeDefined();
    expect(api.createChatInviteLink).not.toHaveBeenCalled();
  });

  it('revokes an additional link only after confirming, then re-reads', async () => {
    renderDialog();
    expect(await screen.findByText(EXTRA)).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Revoke Link' }));
    const confirm = topDialog();
    expect(within(confirm).getByText('Revoke This Link?')).toBeDefined();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Revoke Link' }));

    await waitFor(() => expect(api.revokeChatInviteLink).toHaveBeenCalledWith({ chatId: CHAT_ID, link: EXTRA }));
    await waitFor(() => expect(api.fetchChatInviteLinks.mock.calls.length).toBeGreaterThan(1));
  });

  it('regenerates the primary link only after confirming', async () => {
    renderDialog();
    expect(await screen.findByText(PRIMARY)).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Regenerate Link' }));
    const confirm = topDialog();
    expect(within(confirm).getByText('Regenerate The Primary Link?')).toBeDefined();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Regenerate Link' }));

    await waitFor(() => expect(api.regenerateChatInviteLink).toHaveBeenCalledWith(CHAT_ID));
    await waitFor(() => expect(api.fetchChatInviteLinks.mock.calls.length).toBeGreaterThan(1));
  });

  it('toasts a refused write and keeps the list', async () => {
    api.createChatInviteLink.mockRejectedValue(new Error('Telegram said no'));
    const onError = vi.fn();
    renderDialog({ onError });
    expect(await screen.findByText(EXTRA)).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Create Link' }));

    await waitFor(() => expect(onError).toHaveBeenCalled());
    expect(screen.getByText(EXTRA)).toBeDefined();
  });

  it('shows the empty state when there are no links', async () => {
    api.fetchChatInviteLinks.mockResolvedValue({ links: [] });
    renderDialog();

    expect(await screen.findByText('No Invite Links Yet.')).toBeDefined();
  });

  it('shows the load failure and retries', async () => {
    api.fetchChatInviteLinks.mockRejectedValueOnce(new Error('boom')).mockResolvedValue({ links: [inviteLink(EXTRA)] });
    renderDialog();

    expect(await screen.findByText('Invite Links Could Not Be Loaded.')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText(EXTRA)).toBeDefined();
  });
});
