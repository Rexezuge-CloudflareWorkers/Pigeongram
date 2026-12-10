import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

const bridge = vi.hoisted(() => ({
  fetchProfile: vi.fn(),
  updateChatProfile: vi.fn(),
  setChatUsername: vi.fn(),
  uploadProfilePhoto: vi.fn(),
  deleteChatProfilePhoto: vi.fn(),
  avatarUrl: vi.fn(() => '/user/avatar'),
}));
vi.mock('../../apps/web/src/api', () => bridge);

const { EditChatProfileDialog } = await import('../../apps/web/src/components/EditChatProfileDialog');
import type { ChatDto } from '../../apps/web/src/types';

/**
The chat profile editor: seeded from the header chat plus one profile
read for the description, saved in steps (text, then the staged photo),
each applied step folded back through `onSaved`. A refusal keeps the
dialog open, re-seeded from a fresh read.
*/
const CHAT: ChatDto = {
  id: -10_020,
  kind: 'channel',
  title: 'Announcements',
  username: 'announce',
  photo: null,
  canSendMessages: false,
  canDeleteMessages: false,
  canPinMessages: true,
  canLeave: true,
  canSetAutoDelete: false,
  canEditProfile: true,
  canEditUsername: true,
  canBlock: false,
  presence: null,
};

beforeAll(() => {
  URL.createObjectURL = vi.fn(() => 'blob:preview');
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function setup(chat: ChatDto = CHAT) {
  bridge.fetchProfile.mockResolvedValue({
    profile: {
      id: chat.id,
      kind: 'channel',
      title: chat.title,
      username: 'announce',
      about: 'Old description.',
      photo: null,
      membersCount: 12,
      autoDeletePeriodSeconds: null,
    },
  });
  const onSaved = vi.fn();
  const onError = vi.fn();
  const onClose = vi.fn();
  const rendered = render(
    <EditChatProfileDialog chat={chat} onClose={onClose} onSaved={onSaved} onError={onError} returnFocus={() => {}} />,
  );
  return { ...rendered, onSaved, onError, onClose };
}

function saveButton(): HTMLElement {
  return screen.getByRole('button', { name: 'Save' });
}

async function seeded(): Promise<void> {
  await waitFor(() => expect((screen.getByLabelText(/Description/) as HTMLTextAreaElement).value).toBe('Old description.'));
}

describe('EditChatProfileDialog', () => {
  it('seeds the title from the chat and the description from the read', async () => {
    setup();
    expect((screen.getByLabelText(/Title/) as HTMLInputElement).value).toBe('Announcements');
    await seeded();
    expect((saveButton() as HTMLButtonElement).disabled).toBe(true);
  });

  it('sends only the title when only the title changed', async () => {
    const { onSaved, onClose } = setup();
    await seeded();
    bridge.updateChatProfile.mockResolvedValue({ chatId: CHAT.id, title: 'News', chatProfile: true });

    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'News' } });
    fireEvent.click(saveButton());

    await waitFor(() => expect(bridge.updateChatProfile).toHaveBeenCalledWith({ chatId: CHAT.id, title: 'News' }));
    expect(onSaved).toHaveBeenCalledWith({ title: 'News' });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('reports a cleared description as null to the fold', async () => {
    const { onSaved } = setup();
    await seeded();
    bridge.updateChatProfile.mockResolvedValue({ chatId: CHAT.id, about: null, chatProfile: true });

    fireEvent.change(screen.getByLabelText(/Description/), { target: { value: '' } });
    fireEvent.click(saveButton());

    await waitFor(() => expect(bridge.updateChatProfile).toHaveBeenCalledWith({ chatId: CHAT.id, about: '' }));
    expect(onSaved).toHaveBeenCalledWith({ about: null });
  });

  it('seeds the username from the chat and sends only it when only it changed', async () => {
    const { onSaved, onClose } = setup();
    expect((screen.getByLabelText(/Username/) as HTMLInputElement).value).toBe('announce');
    await seeded();
    bridge.setChatUsername.mockResolvedValue({ chatId: CHAT.id, username: 'news_bot', chatProfile: true });

    fireEvent.change(screen.getByLabelText(/Username/), { target: { value: '@news_bot' } });
    fireEvent.click(saveButton());

    await waitFor(() => expect(bridge.setChatUsername).toHaveBeenCalledWith({ chatId: CHAT.id, username: 'news_bot' }));
    expect(bridge.updateChatProfile).not.toHaveBeenCalled();
    expect(onSaved).toHaveBeenCalledWith({ username: 'news_bot' });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('reports a cleared username as null to the fold', async () => {
    const { onSaved } = setup();
    await seeded();
    bridge.setChatUsername.mockResolvedValue({ chatId: CHAT.id, username: null, chatProfile: true });

    fireEvent.change(screen.getByLabelText(/Username/), { target: { value: '' } });
    fireEvent.click(saveButton());

    await waitFor(() => expect(bridge.setChatUsername).toHaveBeenCalledWith({ chatId: CHAT.id, username: null }));
    expect(onSaved).toHaveBeenCalledWith({ username: null });
  });

  it('keeps Save disabled for a malformed username', async () => {
    setup();
    await seeded();

    fireEvent.change(screen.getByLabelText(/Username/), { target: { value: 'ab' } });

    expect((saveButton() as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByLabelText(/Username/).getAttribute('aria-invalid')).toBe('true');
  });

  it('offers no username field where a username cannot be edited', async () => {
    setup({ ...CHAT, canEditUsername: false });
    await seeded();
    expect(screen.queryByLabelText(/Username/)).toBeNull();
  });

  it('re-seeds the username when its own call is refused', async () => {
    const { onError, onClose } = setup();
    await seeded();
    bridge.setChatUsername.mockRejectedValue(new Error('USERNAME_OCCUPIED'));
    bridge.fetchProfile.mockResolvedValue({
      profile: {
        id: CHAT.id,
        kind: 'channel',
        title: 'Announcements',
        username: 'server_name',
        about: 'Old description.',
        photo: null,
        membersCount: 12,
        autoDeletePeriodSeconds: null,
      },
    });

    fireEvent.change(screen.getByLabelText(/Username/), { target: { value: 'taken_name' } });
    fireEvent.click(saveButton());

    await waitFor(() => expect(onError).toHaveBeenCalledWith('USERNAME_OCCUPIED'));
    await waitFor(() => expect((screen.getByLabelText(/Username/) as HTMLInputElement).value).toBe('server_name'));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('keeps the dialog open on a refusal and re-seeds from the fresh read', async () => {
    const { onError, onClose } = setup();
    await seeded();
    bridge.updateChatProfile.mockRejectedValue(new Error('CHAT_ADMIN_REQUIRED'));
    bridge.fetchProfile.mockResolvedValue({
      profile: {
        id: CHAT.id,
        kind: 'channel',
        title: 'Server Title',
        username: 'announce',
        about: 'Server description.',
        photo: null,
        membersCount: 12,
        autoDeletePeriodSeconds: null,
      },
    });

    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Mine' } });
    fireEvent.click(saveButton());

    await waitFor(() => expect(onError).toHaveBeenCalledWith('CHAT_ADMIN_REQUIRED'));
    await waitFor(() => expect((screen.getByLabelText(/Title/) as HTMLInputElement).value).toBe('Server Title'));
    expect((screen.getByLabelText(/Description/) as HTMLTextAreaElement).value).toBe('Server description.');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('uploads a staged photo after the text save', async () => {
    const { onSaved } = setup();
    await seeded();
    bridge.uploadProfilePhoto.mockResolvedValue({ chatId: CHAT.id, title: 'Announcements', photo: 'tok-9', chatProfile: true });
    const file = new File([new Uint8Array([1])], 'channel.png', { type: 'image/png' });
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    fireEvent.change(input!, { target: { files: [file] } });
    expect((saveButton() as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(saveButton());

    await waitFor(() => expect(bridge.uploadProfilePhoto).toHaveBeenCalledWith(CHAT.id, file));
    expect(onSaved).toHaveBeenCalledWith({ title: 'Announcements', photo: 'tok-9' });
    expect(bridge.updateChatProfile).not.toHaveBeenCalled();
  });

  it('refuses an oversize or vector pick before anything is staged', async () => {
    const { onError } = setup();
    await seeded();
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    const big = new File([new Uint8Array([1])], 'huge.png', { type: 'image/png' });
    Object.defineProperty(big, 'size', { value: 21 * 1024 * 1024 });
    fireEvent.change(input!, { target: { files: [big] } });
    expect(onError).toHaveBeenCalledWith('That Photo Is Too Large');
    fireEvent.change(input!, { target: { files: [new File(['<svg/>'], 'mark.svg', { type: 'image/svg+xml' })] } });
    expect(onError).toHaveBeenCalledWith('That File Is Not An Image');
    expect((saveButton() as HTMLButtonElement).disabled).toBe(true);
  });

  it('unstages a picked photo when the change is cancelled', async () => {
    const { onSaved } = setup();
    await seeded();
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    fireEvent.change(input!, { target: { files: [new File([new Uint8Array([1])], 'a.png', { type: 'image/png' })] } });
    expect((saveButton() as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Cancel Photo Change' }));

    expect((saveButton() as HTMLButtonElement).disabled).toBe(true);
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('keeps the typed values when the re-read after a refusal also fails', async () => {
    const { onError } = setup();
    await seeded();
    bridge.updateChatProfile.mockRejectedValue(new Error('CHAT_ADMIN_REQUIRED'));
    bridge.fetchProfile.mockRejectedValue(new Error('Peer not found'));

    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Mine' } });
    fireEvent.click(saveButton());

    await waitFor(() => expect(onError).toHaveBeenCalledWith('CHAT_ADMIN_REQUIRED'));
    expect((screen.getByLabelText(/Title/) as HTMLInputElement).value).toBe('Mine');
  });

  it('removes the photo through the delete call on save', async () => {
    const { onSaved } = setup({ ...CHAT, photo: 'tok-1' });
    await seeded();
    bridge.deleteChatProfilePhoto.mockResolvedValue({ chatId: CHAT.id, photo: null, chatProfile: true });

    fireEvent.click(screen.getByRole('button', { name: 'Remove Photo' }));
    fireEvent.click(saveButton());

    await waitFor(() => expect(bridge.deleteChatProfilePhoto).toHaveBeenCalledWith({ chatId: CHAT.id }));
    expect(onSaved).toHaveBeenCalledWith({ photo: null });
  });
});
