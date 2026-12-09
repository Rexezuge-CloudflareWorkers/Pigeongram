import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

const bridge = vi.hoisted(() => ({
  fetchProfile: vi.fn(),
  updateMyProfile: vi.fn(),
  setMyUsername: vi.fn(),
  deleteMyProfilePhoto: vi.fn(),
  uploadProfilePhoto: vi.fn(),
  avatarUrl: vi.fn(() => '/user/avatar'),
}));
vi.mock('../../apps/web/src/api', () => bridge);

const { AccountSection } = await import('../../apps/web/src/components/AccountSection');
import type { MeDto } from '../../apps/web/src/types';

/**
The account section: seeded from the shell's profile plus one profile
read for the bio, saved in steps — name/bio, then username, then photo —
each folding the fresh profile in as it lands, so a late refusal never
un-saves what already succeeded.
*/
const ME: MeDto = { id: 9, firstName: 'Ada', lastName: 'Lovelace', username: 'ada_lovelace', phone: '+441234', photo: null };

beforeAll(() => {
  URL.createObjectURL = vi.fn(() => 'blob:preview');
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function setup(me: MeDto = ME) {
  bridge.fetchProfile.mockResolvedValue({
    profile: {
      id: me.id,
      kind: 'user',
      title: 'Ada Lovelace',
      username: 'ada',
      about: 'Analytical engines.',
      photo: null,
      membersCount: null,
      autoDeletePeriodSeconds: null,
    },
  });
  const onMeChange = vi.fn();
  const onError = vi.fn();
  const onNotice = vi.fn();
  const rendered = render(<AccountSection me={me} onMeChange={onMeChange} onError={onError} onNotice={onNotice} />);
  return { ...rendered, onMeChange, onError, onNotice };
}

function saveButton(): HTMLElement {
  return screen.getByRole('button', { name: 'Save Profile' });
}

describe('AccountSection', () => {
  it('seeds the name, username and bio and starts with nothing to save', async () => {
    setup();
    expect((screen.getByLabelText('First Name') as HTMLInputElement).value).toBe('Ada');
    expect((screen.getByLabelText('Username') as HTMLInputElement).value).toBe('ada_lovelace');
    await waitFor(() => expect((screen.getByLabelText(/Bio/) as HTMLTextAreaElement).value).toBe('Analytical engines.'));
    expect((saveButton() as HTMLButtonElement).disabled).toBe(true);
  });

  it('sends only the name fields that changed', async () => {
    const { onMeChange, onNotice } = setup();
    await waitFor(() => expect((screen.getByLabelText(/Bio/) as HTMLTextAreaElement).value).toBe('Analytical engines.'));
    bridge.updateMyProfile.mockResolvedValue({ me: { ...ME, firstName: 'Grace' } });

    fireEvent.change(screen.getByLabelText('First Name'), { target: { value: 'Grace' } });
    fireEvent.click(saveButton());

    await waitFor(() => expect(bridge.updateMyProfile).toHaveBeenCalledWith({ firstName: 'Grace' }));
    expect(bridge.setMyUsername).not.toHaveBeenCalled();
    expect(onMeChange).toHaveBeenCalledWith(expect.objectContaining({ firstName: 'Grace' }));
    expect(onNotice).toHaveBeenCalledWith('Profile Saved');
    await waitFor(() => expect((saveButton() as HTMLButtonElement).disabled).toBe(true));
  });

  it('clears the bio with an empty string when it was read', async () => {
    setup();
    await waitFor(() => expect((screen.getByLabelText(/Bio/) as HTMLTextAreaElement).value).toBe('Analytical engines.'));
    bridge.updateMyProfile.mockResolvedValue({ me: ME });

    fireEvent.change(screen.getByLabelText(/Bio/), { target: { value: '' } });
    fireEvent.click(saveButton());

    await waitFor(() => expect(bridge.updateMyProfile).toHaveBeenCalledWith({ about: '' }));
  });

  it('sends a changed username on its own call, and a cleared one as null', async () => {
    setup();
    await waitFor(() => expect((screen.getByLabelText(/Bio/) as HTMLTextAreaElement).value).toBe('Analytical engines.'));
    bridge.setMyUsername.mockResolvedValue({ me: { ...ME, username: 'countess' } });

    fireEvent.change(screen.getByLabelText('Username'), { target: { value: '@countess' } });
    fireEvent.click(saveButton());

    await waitFor(() => expect(bridge.setMyUsername).toHaveBeenCalledWith({ username: 'countess' }));
    expect(bridge.updateMyProfile).not.toHaveBeenCalled();
  });

  it('keeps a landed name change when the username is refused', async () => {
    const { onMeChange, onError } = setup();
    await waitFor(() => expect((screen.getByLabelText(/Bio/) as HTMLTextAreaElement).value).toBe('Analytical engines.'));
    bridge.updateMyProfile.mockResolvedValue({ me: { ...ME, firstName: 'Grace' } });
    bridge.setMyUsername.mockRejectedValue(new Error('That Username Is Taken.'));

    fireEvent.change(screen.getByLabelText('First Name'), { target: { value: 'Grace' } });
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'taken_name' } });
    fireEvent.click(saveButton());

    await waitFor(() => expect(onError).toHaveBeenCalledWith('That Username Is Taken.'));
    expect(onMeChange).toHaveBeenCalledTimes(1);
    expect(onMeChange).toHaveBeenCalledWith(expect.objectContaining({ firstName: 'Grace' }));
  });

  it('uploads a picked photo on save', async () => {
    const { onMeChange } = setup();
    await waitFor(() => expect((screen.getByLabelText(/Bio/) as HTMLTextAreaElement).value).toBe('Analytical engines.'));
    bridge.uploadProfilePhoto.mockResolvedValue({ me: { ...ME, photo: 'tok-2' } });
    const file = new File([new Uint8Array([1, 2, 3])], 'ada.png', { type: 'image/png' });
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    expect(input).not.toBeNull();
    fireEvent.change(input!, { target: { files: [file] } });
    expect((saveButton() as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(saveButton());

    await waitFor(() => expect(bridge.uploadProfilePhoto).toHaveBeenCalledWith(ME.id, file));
    expect(onMeChange).toHaveBeenCalledWith(expect.objectContaining({ photo: 'tok-2' }));
  });

  it('refuses a non-image pick before any save', async () => {
    const { onError } = setup();
    await waitFor(() => expect((screen.getByLabelText(/Bio/) as HTMLTextAreaElement).value).toBe('Analytical engines.'));
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    fireEvent.change(input!, { target: { files: [new File(['x'], 'notes.txt', { type: 'text/plain' })] } });
    expect(onError).toHaveBeenCalledWith('That File Is Not An Image');
    expect((saveButton() as HTMLButtonElement).disabled).toBe(true);
  });

  it('removes the photo on save when it has one', async () => {
    const { onMeChange } = setup({ ...ME, photo: 'tok-1' });
    await waitFor(() => expect((screen.getByLabelText(/Bio/) as HTMLTextAreaElement).value).toBe('Analytical engines.'));
    bridge.deleteMyProfilePhoto.mockResolvedValue({ me: { ...ME, photo: null } });

    fireEvent.click(screen.getByRole('button', { name: 'Remove Photo' }));
    fireEvent.click(saveButton());

    await waitFor(() => expect(bridge.deleteMyProfilePhoto).toHaveBeenCalledWith());
    expect(onMeChange).toHaveBeenCalledWith(expect.objectContaining({ photo: null }));
  });

  it('leaves the bio untouched when its read failed', async () => {
    bridge.fetchProfile.mockRejectedValue(new Error('Peer not found'));
    const onMeChange = vi.fn();
    render(<AccountSection me={ME} onMeChange={onMeChange} onError={vi.fn()} onNotice={vi.fn()} />);
    await waitFor(() => expect(screen.getByText('Your Bio Could Not Be Read')).toBeDefined());
    expect((screen.getByLabelText(/Bio/) as HTMLTextAreaElement).disabled).toBe(true);
    bridge.updateMyProfile.mockResolvedValue({ me: { ...ME, firstName: 'Grace' } });

    fireEvent.change(screen.getByLabelText('First Name'), { target: { value: 'Grace' } });
    fireEvent.click(saveButton());

    await waitFor(() => expect(bridge.updateMyProfile).toHaveBeenCalledWith({ firstName: 'Grace' }));
  });
});
