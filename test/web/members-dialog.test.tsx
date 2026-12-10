import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatMemberDto } from '../../apps/web/src/types';

/**
The participant list and its writes.

The list reads Telegram's page on open, searches and pages through the
hook, and opens a member's 1:1 the way the new-chat picker does. The
writes behind the row actions are answer-first: a dialog closes on the
bridge's word and the list re-reads, and a refusal toasts instead.
*/

const api = vi.hoisted(() => ({
  fetchChatMembers: vi.fn(),
  setChatMemberRole: vi.fn(),
  setChatMemberRestricted: vi.fn(),
  setChatMemberBanned: vi.fn(),
  kickChatMember: vi.fn(),
}));
vi.mock('../../apps/web/src/api', () => api);

const { MembersDialog } = await import('../../apps/web/src/components/MembersDialog');

const CHAT_ID = -100_123;
const SELF_ID = 99;

function member(id: number, title: string, overrides: Partial<ChatMemberDto> = {}): ChatMemberDto {
  return {
    peer: {
      id,
      kind: 'user',
      title,
      username: `user${String(id)}`,
      photo: null,
      canSendMessages: true,
      canDeleteMessages: false,
      canPinMessages: true,
      canLeave: false,
      canBlock: true,
      canSetAutoDelete: true,
      canEditProfile: false,
      presence: { status: 'online', lastSeenAt: null },
    },
    role: 'member',
    rank: null,
    joinedAt: null,
    adminRights: null,
    permissions: null,
    ...overrides,
  };
}

function page(members: ChatMemberDto[], total: number, nextOffset?: number): unknown {
  return { members, total, ...(nextOffset !== undefined && { nextOffset }) };
}

interface RenderOptions {
  canManage?: boolean;
  refreshSeq?: number;
  onOpenChat?: (chat: ChatMemberDto['peer']) => void;
  onClose?: () => void;
  onError?: (message: string) => void;
  rerenderWith?: (seq: number) => void;
}

function renderDialog(options: RenderOptions = {}): { rerenderSeq: (seq: number) => void } {
  const element = (seq: number) => (
    <MembersDialog
      chatId={CHAT_ID}
      chatTitle="Team"
      selfId={SELF_ID}
      canManage={options.canManage ?? true}
      refreshSeq={seq}
      onClose={options.onClose ?? (() => {})}
      onOpenChat={options.onOpenChat ?? (() => {})}
      onError={options.onError ?? (() => {})}
      returnFocus={() => {}}
    />
  );
  const view = render(element(options.refreshSeq ?? 0));
  return { rerenderSeq: (seq: number) => view.rerender(element(seq)) };
}

function topDialog(): HTMLElement {
  const dialogs = screen.getAllByRole('dialog');
  const dialog = dialogs.at(-1);
  if (!dialog) throw new Error('no dialog');
  return dialog;
}

beforeEach(() => {
  vi.clearAllMocks();
  api.fetchChatMembers.mockResolvedValue(page([], 0));
  api.setChatMemberRole.mockResolvedValue({ chatId: CHAT_ID, userId: 7, member: null, chatMember: true });
  api.setChatMemberRestricted.mockResolvedValue({ chatId: CHAT_ID, userId: 7, member: null, chatMember: true });
  api.setChatMemberBanned.mockResolvedValue({ chatId: CHAT_ID, userId: 7, member: null, chatMember: true });
  api.kickChatMember.mockResolvedValue({ chatId: CHAT_ID, userId: 7, member: null, chatMember: true });
});

afterEach(cleanup);

describe('MembersDialog', () => {
  it('renders the first page with roles, rank and the self row', async () => {
    api.fetchChatMembers.mockResolvedValue(
      page(
        [member(SELF_ID, 'Ada Lovelace', { role: 'admin' }), member(7, 'Bob', { rank: 'Boss' }), member(8, 'Cid', { role: 'restricted' })],
        3,
      ),
    );
    renderDialog();

    expect(await screen.findByText('Bob')).toBeDefined();
    expect(screen.getByText('@user7 · Boss')).toBeDefined();
    expect(screen.getByText('@user99 · You')).toBeDefined();
    expect(screen.getByText('Admin')).toBeDefined();
    expect(screen.getByText('Restricted')).toBeDefined();
  });

  it('opens the member 1:1 and closes on a row press', async () => {
    api.fetchChatMembers.mockResolvedValue(page([member(7, 'Bob')], 1));
    const onOpenChat = vi.fn();
    const onClose = vi.fn();
    renderDialog({ onOpenChat, onClose });
    expect(await screen.findByText('Bob')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /Bob/ }));

    expect(onOpenChat).toHaveBeenCalledWith(expect.objectContaining({ id: 7, title: 'Bob' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('offers no row actions without the capability, on the self row, or on the creator', async () => {
    api.fetchChatMembers.mockResolvedValue(
      page([member(SELF_ID, 'Ada Lovelace', { role: 'admin' }), member(5, 'Maker', { role: 'creator' }), member(7, 'Bob')], 3),
    );
    renderDialog({ canManage: false });
    expect(await screen.findByText('Bob')).toBeDefined();
    expect(screen.queryAllByRole('button', { name: 'Member actions' })).toHaveLength(0);
  });

  it('hides actions on an administrator row unless the account is the creator', async () => {
    api.fetchChatMembers.mockResolvedValue(
      page([member(SELF_ID, 'Ada Lovelace', { role: 'admin' }), member(7, 'Bob'), member(8, 'Cid', { role: 'admin' })], 3),
    );
    renderDialog();
    expect(await screen.findByText('Bob')).toBeDefined();

    // Bob (a plain member) is actionable; Cid (an admin) and Ada (self) are not.
    expect(screen.getAllByRole('button', { name: 'Member actions' })).toHaveLength(1);
  });

  it('shows actions on an administrator row when the account is the creator', async () => {
    api.fetchChatMembers.mockResolvedValue(
      page([member(SELF_ID, 'Ada Lovelace', { role: 'creator' }), member(8, 'Cid', { role: 'admin' })], 2),
    );
    renderDialog();
    expect(await screen.findByText('Cid')).toBeDefined();

    expect(screen.getAllByRole('button', { name: 'Member actions' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Member actions' }));
    expect(within(topDialog()).getByRole('button', { name: /Edit Admin Rights/ })).toBeDefined();
    expect(within(topDialog()).getByRole('button', { name: /Demote To Member/ })).toBeDefined();
  });

  it('promotes with the chosen rights and rank, then re-reads the list', async () => {
    api.fetchChatMembers.mockResolvedValue(page([member(7, 'Bob')], 1));
    renderDialog();
    expect(await screen.findByText('Bob')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Member actions' }));
    fireEvent.click(within(topDialog()).getByRole('button', { name: /Promote To Admin/ }));

    const promote = topDialog();
    fireEvent.click(within(promote).getByLabelText('Pin Messages'));
    fireEvent.change(within(promote).getByLabelText(/Custom Title/), { target: { value: 'Boss' } });
    fireEvent.click(within(promote).getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(api.setChatMemberRole).toHaveBeenCalledWith({
        chatId: CHAT_ID,
        userId: 7,
        admin: true,
        rights: { changeInfo: false, deleteMessages: true, pinMessages: false, banUsers: false, addAdmins: false, anonymous: false },
        rank: 'Boss',
      }),
    );
    await waitFor(() => expect(api.fetchChatMembers).toHaveBeenCalledTimes(2));
  });

  it('toasts a refused promotion and keeps the dialog open', async () => {
    api.fetchChatMembers.mockResolvedValue(page([member(7, 'Bob')], 1));
    api.setChatMemberRole.mockRejectedValue(new Error('CHAT_ADMIN_REQUIRED'));
    const onError = vi.fn();
    renderDialog({ onError });
    expect(await screen.findByText('Bob')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Member actions' }));
    fireEvent.click(within(topDialog()).getByRole('button', { name: /Promote To Admin/ }));
    fireEvent.click(within(topDialog()).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onError).toHaveBeenCalledWith('CHAT_ADMIN_REQUIRED'));
    expect(within(topDialog()).getByRole('button', { name: 'Save' })).toBeDefined();
  });

  it('demotes an administrator straight from the actions list', async () => {
    api.fetchChatMembers.mockResolvedValue(
      page([member(SELF_ID, 'Ada Lovelace', { role: 'creator' }), member(8, 'Cid', { role: 'admin' })], 2),
    );
    renderDialog();
    expect(await screen.findByText('Cid')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Member actions' }));
    fireEvent.click(within(topDialog()).getByRole('button', { name: /Demote To Member/ }));

    await waitFor(() => expect(api.setChatMemberRole).toHaveBeenCalledWith({ chatId: CHAT_ID, userId: 8, admin: false }));
  });

  it('restricts with the chosen permissions and lifts restrictions from the list', async () => {
    api.fetchChatMembers.mockResolvedValue(page([member(7, 'Bob')], 1));
    renderDialog();
    expect(await screen.findByText('Bob')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Member actions' }));
    fireEvent.click(within(topDialog()).getByRole('button', { name: /Restrict Member/ }));

    const restrict = topDialog();
    fireEvent.click(within(restrict).getByLabelText('Send Messages'));
    fireEvent.click(within(restrict).getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(api.setChatMemberRestricted).toHaveBeenCalledWith({
        chatId: CHAT_ID,
        userId: 7,
        restricted: true,
        permissions: {
          sendMessages: true,
          sendMedia: true,
          sendStickers: true,
          sendPolls: true,
          embedLinks: true,
          changeInfo: true,
          inviteUsers: true,
          pinMessages: true,
          sendReactions: true,
        },
      }),
    );
  });

  it('lifts restrictions without a dialog', async () => {
    api.fetchChatMembers.mockResolvedValue(page([member(7, 'Bob', { role: 'restricted' })], 1));
    renderDialog();
    expect(await screen.findByText('Bob')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Member actions' }));
    fireEvent.click(within(topDialog()).getByRole('button', { name: /Remove Restrictions/ }));

    await waitFor(() => expect(api.setChatMemberRestricted).toHaveBeenCalledWith({ chatId: CHAT_ID, userId: 7, restricted: false }));
  });

  it('confirms a ban, an unban and a removal before writing', async () => {
    api.fetchChatMembers.mockResolvedValue(page([member(7, 'Bob')], 1));
    renderDialog();
    expect(await screen.findByText('Bob')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Member actions' }));
    fireEvent.click(within(topDialog()).getByRole('button', { name: /Ban Member/ }));

    const confirm = topDialog();
    expect(within(confirm).getByText(/Will Not Be Able To Rejoin/)).toBeDefined();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Ban Member' }));

    await waitFor(() => expect(api.setChatMemberBanned).toHaveBeenCalledWith({ chatId: CHAT_ID, userId: 7, banned: true }));
  });

  it('unbans a banned member from the actions list', async () => {
    api.fetchChatMembers.mockResolvedValue(page([member(7, 'Bob', { role: 'banned' })], 1));
    renderDialog();
    expect(await screen.findByText('Bob')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Member actions' }));
    expect(within(topDialog()).getByRole('button', { name: /Unban Member/ })).toBeDefined();
    fireEvent.click(within(topDialog()).getByRole('button', { name: /Unban Member/ }));
    fireEvent.click(within(topDialog()).getByRole('button', { name: 'Unban Member' }));

    await waitFor(() => expect(api.setChatMemberBanned).toHaveBeenCalledWith({ chatId: CHAT_ID, userId: 7, banned: false }));
  });

  it('removes a member through the kick confirmation', async () => {
    api.fetchChatMembers.mockResolvedValue(page([member(7, 'Bob')], 1));
    renderDialog();
    expect(await screen.findByText('Bob')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Member actions' }));
    fireEvent.click(within(topDialog()).getByRole('button', { name: /Remove From Group/ }));
    fireEvent.click(within(topDialog()).getByRole('button', { name: 'Remove From Group' }));

    await waitFor(() => expect(api.kickChatMember).toHaveBeenCalledWith({ chatId: CHAT_ID, userId: 7 }));
  });

  it('searches Telegram-side after a debounce', async () => {
    api.fetchChatMembers.mockResolvedValue(page([member(7, 'Bob')], 1));
    renderDialog();
    expect(await screen.findByText('Bob')).toBeDefined();
    api.fetchChatMembers.mockClear();
    api.fetchChatMembers.mockResolvedValue(page([], 0));

    fireEvent.change(screen.getByLabelText('Search members'), { target: { value: 'bo' } });

    await waitFor(() => expect(api.fetchChatMembers).toHaveBeenCalledWith(CHAT_ID, { query: 'bo' }));
    expect(await screen.findByText('No Members Found.')).toBeDefined();
  });

  it('pages with Load More until the list is exhausted', async () => {
    api.fetchChatMembers.mockResolvedValueOnce(page([member(7, 'Bob')], 2, 1)).mockResolvedValue(page([member(8, 'Cid')], 2));
    renderDialog();
    expect(await screen.findByText('Bob')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Load More' }));

    expect(await screen.findByText('Cid')).toBeDefined();
    expect(api.fetchChatMembers).toHaveBeenLastCalledWith(CHAT_ID, { offset: 1 });
    expect(screen.queryByRole('button', { name: 'Load More' })).toBeNull();
  });

  it('shows the empty state and retries after a failed first read', async () => {
    api.fetchChatMembers.mockRejectedValueOnce(new Error('upstream'));
    renderDialog();

    expect(await screen.findByText('Members Could Not Be Loaded.')).toBeDefined();
    api.fetchChatMembers.mockResolvedValue(page([], 0));
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('No Members Yet.')).toBeDefined();
  });

  it('keeps the next page after a failed Load More and reads it on retry', async () => {
    api.fetchChatMembers
      .mockResolvedValueOnce(page([member(7, 'Bob')], 2, 1))
      .mockRejectedValueOnce(new Error('upstream'))
      .mockResolvedValue(page([member(8, 'Cid')], 2));
    renderDialog();
    expect(await screen.findByText('Bob')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Load More' }));
    await waitFor(() => expect(api.fetchChatMembers).toHaveBeenCalledTimes(2));
    expect(screen.getByRole('button', { name: 'Load More' })).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Load More' }));
    expect(await screen.findByText('Cid')).toBeDefined();
  });

  it('toasts a refused ban and keeps the confirmation open', async () => {
    api.fetchChatMembers.mockResolvedValue(page([member(7, 'Bob')], 1));
    api.setChatMemberBanned.mockRejectedValue(new Error('CHAT_ADMIN_REQUIRED'));
    const onError = vi.fn();
    renderDialog({ onError });
    expect(await screen.findByText('Bob')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Member actions' }));
    fireEvent.click(within(topDialog()).getByRole('button', { name: /Ban Member/ }));
    fireEvent.click(within(topDialog()).getByRole('button', { name: 'Ban Member' }));

    await waitFor(() => expect(onError).toHaveBeenCalledWith('CHAT_ADMIN_REQUIRED'));
    expect(within(topDialog()).getByRole('button', { name: 'Ban Member' })).toBeDefined();
  });

  it('toasts a refused restriction and keeps the dialog open', async () => {
    api.fetchChatMembers.mockResolvedValue(page([member(7, 'Bob')], 1));
    api.setChatMemberRestricted.mockRejectedValue(new Error('USER_ADMIN_REQUIRED'));
    const onError = vi.fn();
    renderDialog({ onError });
    expect(await screen.findByText('Bob')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Member actions' }));
    fireEvent.click(within(topDialog()).getByRole('button', { name: /Restrict Member/ }));
    fireEvent.click(within(topDialog()).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onError).toHaveBeenCalledWith('USER_ADMIN_REQUIRED'));
    expect(within(topDialog()).getByRole('button', { name: 'Save' })).toBeDefined();
  });

  it('edits a sitting administrator rights from the creator account', async () => {
    const rights = {
      changeInfo: false,
      deleteMessages: true,
      pinMessages: true,
      banUsers: false,
      addAdmins: false,
      anonymous: false,
    };
    api.fetchChatMembers.mockResolvedValue(
      page([member(SELF_ID, 'Ada Lovelace', { role: 'creator' }), member(8, 'Cid', { role: 'admin', adminRights: rights })], 2),
    );
    renderDialog();
    expect(await screen.findByText('Cid')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Member actions' }));
    fireEvent.click(within(topDialog()).getByRole('button', { name: /Edit Admin Rights/ }));

    const edit = topDialog();
    fireEvent.click(within(edit).getByLabelText('Delete Messages'));
    fireEvent.click(within(edit).getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(api.setChatMemberRole).toHaveBeenCalledWith({
        chatId: CHAT_ID,
        userId: 8,
        admin: true,
        rights: { ...rights, deleteMessages: false },
        rank: '',
      }),
    );
  });

  it('cancels out of the actions list and a ban confirmation without writing', async () => {
    api.fetchChatMembers.mockResolvedValue(page([member(7, 'Bob')], 1));
    renderDialog();
    expect(await screen.findByText('Bob')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Member actions' }));
    fireEvent.click(within(topDialog()).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('button', { name: /Promote To Admin/ })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Member actions' }));
    fireEvent.click(within(topDialog()).getByRole('button', { name: /Ban Member/ }));
    fireEvent.click(within(topDialog()).getByRole('button', { name: 'Cancel' }));

    expect(api.setChatMemberBanned).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Ban Member' })).toBeNull();
  });

  it('re-reads its first page when a live member change lands', async () => {
    api.fetchChatMembers.mockResolvedValue(page([member(7, 'Bob')], 1));
    const { rerenderSeq } = renderDialog();
    expect(await screen.findByText('Bob')).toBeDefined();
    api.fetchChatMembers.mockClear();

    rerenderSeq(1);

    await waitFor(() => expect(api.fetchChatMembers).toHaveBeenCalledWith(CHAT_ID, {}));
  });
});
