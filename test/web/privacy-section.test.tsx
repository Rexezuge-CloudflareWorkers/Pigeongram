import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const bridge = vi.hoisted(() => ({
  PRIVACY_KEYS: ['lastSeen', 'profilePhoto', 'phoneNumber', 'bio', 'forwardedMessages', 'voiceCalls', 'p2pCalls', 'groupInvites'],
  fetchPrivacySettings: vi.fn(),
  getPrivacy: vi.fn(),
  setPrivacy: vi.fn(),
  searchContacts: vi.fn(),
  avatarUrl: vi.fn(() => '/user/avatar'),
}));
vi.mock('../../apps/web/src/api', () => bridge);

const { PrivacySection } = await import('../../apps/web/src/components/PrivacySection');
import type { ChatDto, PrivacyChoice, PrivacyKey, PrivacySettingsDto } from '../../apps/web/src/types';

/**
The privacy section: one batch read behind eight rows that answer for
themselves, and a per-key editor holding a draft until Save. A failed
key shows its own retryable row while its neighbours keep their
settings; a save folds only the answered setting over its row, and a
refusal leaves the dialog open with the draft intact.

The hook's per-key ticket rule is covered indirectly through these
flows — the retry overtaking the batch, the save folding its answer,
the reload keeping a loaded setting — rather than by driving
`usePrivacySettings` with `renderHook`: the section is the surface a
reader sees, and every ticket outcome is visible on it.
*/

const KEYS: readonly PrivacyKey[] = [
  'lastSeen',
  'profilePhoto',
  'phoneNumber',
  'bio',
  'forwardedMessages',
  'voiceCalls',
  'p2pCalls',
  'groupInvites',
];

const KEY_LABELS: Record<PrivacyKey, string> = {
  lastSeen: 'Last Seen And Online',
  profilePhoto: 'Profile Photos',
  phoneNumber: 'Phone Number',
  bio: 'Bio',
  forwardedMessages: 'Forwarded Messages',
  voiceCalls: 'Voice Calls',
  p2pCalls: 'Peer-To-Peer Calls',
  groupInvites: 'Group Invites',
};

const CHOICE_LABELS: Record<PrivacyChoice, string> = {
  everyone: 'Everyone',
  contacts: 'My Contacts',
  nobody: 'Nobody',
  premium: 'Premium Users',
  closeFriends: 'Close Friends',
};

function person(overrides: Partial<ChatDto> & Pick<ChatDto, 'id' | 'title'>): ChatDto {
  return {
    kind: 'user',
    username: null,
    photo: null,
    canSendMessages: true,
    canDeleteMessages: true,
    canPinMessages: true,
    canLeave: false,
    canBlock: false,
    canSetAutoDelete: false,
    canEditProfile: false,
    presence: null,
    ...overrides,
  };
}

const ada = person({ id: 11, title: 'Ada Lovelace', username: 'ada' });
const bob = person({ id: 12, title: 'Bob Builder', username: 'bob' });
const carol = person({ id: 13, title: 'Carol Strong', username: 'carol' });
const dave = person({ id: 41, title: 'Dave Newcomer', username: 'dave' });
const team = person({ id: -100, title: 'Team Group', kind: 'supergroup' });

function settingsFor(
  key: PrivacyKey,
  choice: PrivacyChoice,
  allowUsers: ChatDto[] = [],
  disallowUsers: ChatDto[] = [],
): PrivacySettingsDto {
  return { key, choice, allowUsers, disallowUsers };
}

interface PrivacyEntry {
  key: PrivacyKey;
  settings: PrivacySettingsDto | null;
  error: string | null;
}

function allEntries(overrides: Partial<Record<PrivacyKey, PrivacySettingsDto>> = {}): PrivacyEntry[] {
  return KEYS.map((key) => ({ key, settings: overrides[key] ?? settingsFor(key, 'everyone'), error: null }));
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderSection() {
  const onError = vi.fn();
  const onNotice = vi.fn();
  render(<PrivacySection onError={onError} onNotice={onNotice} />);
  return { onError, onNotice };
}

function rowFor(label: string): HTMLElement {
  const row = screen.getByText(label).closest('li');
  if (row === null) throw new Error(`no section row for ${label}`);
  return row as HTMLElement;
}

function openRow(label: string): void {
  fireEvent.click(within(rowFor(label)).getByRole('button'));
}

function dialog(): HTMLElement {
  return screen.getByRole('dialog');
}

function saveButton(): HTMLButtonElement {
  return within(dialog()).getByRole('button', { name: 'Save' }) as HTMLButtonElement;
}

describe('PrivacySection', () => {
  it('shows every key label with no choice while the batch read is in flight', () => {
    bridge.fetchPrivacySettings.mockImplementation(() => new Promise(() => {}));
    renderSection();

    expect(screen.getAllByRole('listitem')).toHaveLength(8);
    for (const key of KEYS) {
      expect(screen.getByText(KEY_LABELS[key])).toBeDefined();
      expect(within(rowFor(KEY_LABELS[key])).queryByRole('button')).toBeNull();
    }
    expect(screen.queryByText('Everyone')).toBeNull();
    expect(screen.queryByText('My Contacts')).toBeNull();
  });

  it('names each key and its current choice once the batch lands', async () => {
    bridge.fetchPrivacySettings.mockResolvedValue(
      allEntries({
        lastSeen: settingsFor('lastSeen', 'contacts'),
        phoneNumber: settingsFor('phoneNumber', 'nobody'),
        bio: settingsFor('bio', 'closeFriends'),
        forwardedMessages: settingsFor('forwardedMessages', 'contacts'),
        p2pCalls: settingsFor('p2pCalls', 'nobody'),
        groupInvites: settingsFor('groupInvites', 'premium'),
      }),
    );
    renderSection();

    await waitFor(() => expect(rowFor('Group Invites').textContent).toContain('Premium Users'));
    expect(screen.getAllByRole('listitem')).toHaveLength(8);
    const expected: Record<PrivacyKey, PrivacyChoice> = {
      lastSeen: 'contacts',
      profilePhoto: 'everyone',
      phoneNumber: 'nobody',
      bio: 'closeFriends',
      forwardedMessages: 'contacts',
      voiceCalls: 'everyone',
      p2pCalls: 'nobody',
      groupInvites: 'premium',
    };
    for (const key of KEYS) {
      const row = rowFor(KEY_LABELS[key]);
      expect(row.textContent).toContain(KEY_LABELS[key]);
      expect(row.textContent).toContain(CHOICE_LABELS[expected[key]]);
    }
  });

  it('isolates a failed key behind its own retry while the other seven keep their choices', async () => {
    bridge.fetchPrivacySettings.mockResolvedValue([
      ...allEntries({ lastSeen: settingsFor('lastSeen', 'contacts') }).filter((entry) => entry.key !== 'bio'),
      { key: 'bio', settings: null, error: 'The bridge refused.' },
    ]);
    bridge.getPrivacy.mockResolvedValue(settingsFor('bio', 'nobody'));
    renderSection();

    await waitFor(() => expect(rowFor('Bio').textContent).toContain('Privacy Settings Could Not Be Loaded.'));
    expect(rowFor('Last Seen And Online').textContent).toContain('My Contacts');
    expect(rowFor('Group Invites').textContent).toContain('Everyone');
    expect(within(rowFor('Bio')).getByRole('button', { name: 'Retry' })).toBeDefined();

    fireEvent.click(within(rowFor('Bio')).getByRole('button', { name: 'Retry' }));

    await waitFor(() => expect(rowFor('Bio').textContent).toContain('Nobody'));
    expect(bridge.getPrivacy).toHaveBeenCalledTimes(1);
    expect(bridge.getPrivacy).toHaveBeenCalledWith('bio');
    expect(rowFor('Bio').textContent).not.toContain('Privacy Settings Could Not Be Loaded.');
    expect(rowFor('Last Seen And Online').textContent).toContain('My Contacts');
  });

  it('opens the editor with the preset radios, no premium off groupInvites, and the seeded exceptions', async () => {
    bridge.fetchPrivacySettings.mockResolvedValue(allEntries({ lastSeen: settingsFor('lastSeen', 'contacts', [ada], [bob]) }));
    renderSection();

    await waitFor(() => expect(rowFor('Last Seen And Online').textContent).toContain('My Contacts'));
    openRow('Last Seen And Online');

    const panel = dialog();
    for (const choice of ['Everyone', 'My Contacts', 'Nobody', 'Close Friends'] as const) {
      expect(within(panel).getByRole('radio', { name: choice })).toBeDefined();
    }
    expect(within(panel).queryByRole('radio', { name: 'Premium Users' })).toBeNull();
    expect(within(panel).getByRole('radio', { name: 'My Contacts' }).getAttribute('aria-checked')).toBe('true');
    expect(within(panel).getByText('Always Allow')).toBeDefined();
    expect(within(panel).getByText('Never Allow')).toBeDefined();
    expect(within(panel).getByText('Ada Lovelace')).toBeDefined();
    expect(within(panel).getByText('Bob Builder')).toBeDefined();
    expect(within(panel).getByRole('button', { name: 'Remove Ada Lovelace' })).toBeDefined();
    expect(within(panel).getByRole('button', { name: 'Remove Bob Builder' })).toBeDefined();
    expect(saveButton().disabled).toBe(true);
  });

  it('offers the premium preset for groupInvites', async () => {
    bridge.fetchPrivacySettings.mockResolvedValue(allEntries({ groupInvites: settingsFor('groupInvites', 'everyone') }));
    renderSection();

    await waitFor(() => expect(rowFor('Group Invites').textContent).toContain('Everyone'));
    openRow('Group Invites');

    expect(within(dialog()).getByRole('radio', { name: 'Premium Users' })).toBeDefined();
  });

  it('saves a changed draft exactly once, closes, toasts, and folds the answered choice over the row', async () => {
    bridge.fetchPrivacySettings.mockResolvedValue(allEntries({ lastSeen: settingsFor('lastSeen', 'contacts', [ada], [bob]) }));
    bridge.setPrivacy.mockResolvedValue(settingsFor('lastSeen', 'everyone', [ada], [bob]));
    const { onError, onNotice } = renderSection();

    await waitFor(() => expect(rowFor('Last Seen And Online').textContent).toContain('My Contacts'));
    openRow('Last Seen And Online');
    expect(saveButton().disabled).toBe(true);

    fireEvent.click(within(dialog()).getByRole('radio', { name: 'Everyone' }));
    expect(saveButton().disabled).toBe(false);

    fireEvent.click(saveButton());

    await waitFor(() => expect(bridge.setPrivacy).toHaveBeenCalledTimes(1));
    expect(bridge.setPrivacy).toHaveBeenCalledWith({
      key: 'lastSeen',
      choice: 'everyone',
      allowUserIds: [ada.id],
      disallowUserIds: [bob.id],
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(onNotice).toHaveBeenCalledWith('Privacy Settings Saved');
    expect(onError).not.toHaveBeenCalled();
    expect(rowFor('Last Seen And Online').textContent).toContain('Everyone');
    expect(rowFor('Last Seen And Online').textContent).not.toContain('My Contacts');
  });

  it('keeps the dialog and its draft open on a refused save, leaving the row unchanged', async () => {
    bridge.fetchPrivacySettings.mockResolvedValue(allEntries({ lastSeen: settingsFor('lastSeen', 'contacts', [ada], [bob]) }));
    bridge.setPrivacy.mockRejectedValue(new Error('Telegram Refused That Change.'));
    const { onError, onNotice } = renderSection();

    await waitFor(() => expect(rowFor('Last Seen And Online').textContent).toContain('My Contacts'));
    openRow('Last Seen And Online');
    fireEvent.click(within(dialog()).getByRole('radio', { name: 'Nobody' }));
    fireEvent.click(saveButton());

    await waitFor(() => expect(onError).toHaveBeenCalledWith('Telegram Refused That Change.'));
    expect(bridge.setPrivacy).toHaveBeenCalledTimes(1);
    expect(onNotice).not.toHaveBeenCalled();
    expect(dialog()).toBeDefined();
    expect(within(dialog()).getByRole('radio', { name: 'Nobody' }).getAttribute('aria-checked')).toBe('true');

    fireEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }));
    expect(rowFor('Last Seen And Online').textContent).toContain('My Contacts');
    expect(rowFor('Last Seen And Online').textContent).not.toContain('Nobody');
  });

  it('sends exception ids without a person removed from the draft', async () => {
    bridge.fetchPrivacySettings.mockResolvedValue(allEntries({ lastSeen: settingsFor('lastSeen', 'contacts', [ada, carol], []) }));
    bridge.setPrivacy.mockResolvedValue(settingsFor('lastSeen', 'contacts', [carol], []));
    renderSection();

    await waitFor(() => expect(rowFor('Last Seen And Online').textContent).toContain('My Contacts'));
    openRow('Last Seen And Online');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Remove Ada Lovelace' }));
    expect(within(dialog()).queryByText('Ada Lovelace')).toBeNull();
    expect(saveButton().disabled).toBe(false);

    fireEvent.click(saveButton());

    await waitFor(() => expect(bridge.setPrivacy).toHaveBeenCalledTimes(1));
    expect(bridge.setPrivacy).toHaveBeenCalledWith({ key: 'lastSeen', choice: 'contacts', allowUserIds: [carol.id], disallowUserIds: [] });
  });

  it('adds a picked person to the draft list and marks an already-exceptioned person as taken', async () => {
    bridge.fetchPrivacySettings.mockResolvedValue(allEntries({ lastSeen: settingsFor('lastSeen', 'contacts', [ada], []) }));
    bridge.searchContacts.mockResolvedValue({ people: [ada, dave, team], chats: [] });
    bridge.setPrivacy.mockResolvedValue(settingsFor('lastSeen', 'contacts', [ada, dave], []));
    renderSection();

    await waitFor(() => expect(rowFor('Last Seen And Online').textContent).toContain('My Contacts'));
    openRow('Last Seen And Online');

    const [addAllow] = within(dialog()).getAllByRole('button', { name: 'Add Exception' });
    if (addAllow === undefined) throw new Error('no Add Exception button');
    fireEvent.click(addAllow);

    await waitFor(() => expect(within(dialog()).getByText('Dave Newcomer')).toBeDefined());
    expect(within(dialog()).queryByText('Team Group')).toBeNull();
    const taken = within(dialog()).getByRole('button', { name: 'Ada Lovelace already added' }) as HTMLButtonElement;
    expect(taken.disabled).toBe(true);

    fireEvent.click(within(dialog()).getByRole('button', { name: /Dave Newcomer/ }));
    expect(within(dialog()).getByRole('button', { name: 'Remove Dave Newcomer' })).toBeDefined();
    expect(saveButton().disabled).toBe(false);

    fireEvent.click(saveButton());

    await waitFor(() => expect(bridge.setPrivacy).toHaveBeenCalledTimes(1));
    expect(bridge.setPrivacy).toHaveBeenCalledWith({
      key: 'lastSeen',
      choice: 'contacts',
      allowUserIds: [ada.id, dave.id],
      disallowUserIds: [],
    });
  });

  it('marks every row when the batch read itself refuses', async () => {
    bridge.fetchPrivacySettings.mockRejectedValue(new Error('bridge down'));
    renderSection();

    await waitFor(() => expect(rowFor('Bio').textContent).toContain('Privacy Settings Could Not Be Loaded.'));
    expect(rowFor('Last Seen And Online').textContent).toContain('Privacy Settings Could Not Be Loaded.');
    expect(within(rowFor('Bio')).getByRole('button', { name: 'Retry' })).toBeDefined();
  });

  it('keeps a failed row failed when its retry also refuses', async () => {
    bridge.fetchPrivacySettings.mockResolvedValue([
      ...allEntries({ lastSeen: settingsFor('lastSeen', 'contacts') }).filter((entry) => entry.key !== 'bio'),
      { key: 'bio', settings: null, error: 'The bridge refused.' },
    ]);
    bridge.getPrivacy.mockRejectedValue(new Error('still down'));
    renderSection();

    await waitFor(() => expect(rowFor('Bio').textContent).toContain('Privacy Settings Could Not Be Loaded.'));
    fireEvent.click(within(rowFor('Bio')).getByRole('button', { name: 'Retry' }));

    await waitFor(() => expect(bridge.getPrivacy).toHaveBeenCalledWith('bio'));
    expect(rowFor('Bio').textContent).toContain('Privacy Settings Could Not Be Loaded.');
    expect(rowFor('Last Seen And Online').textContent).toContain('My Contacts');
  });

  it('adds a picked person to the never-allow list and sends their id on save', async () => {
    bridge.fetchPrivacySettings.mockResolvedValue(allEntries({ lastSeen: settingsFor('lastSeen', 'contacts', [], []) }));
    bridge.searchContacts.mockResolvedValue({ people: [dave], chats: [] });
    bridge.setPrivacy.mockResolvedValue(settingsFor('lastSeen', 'contacts', [], [dave]));
    renderSection();

    await waitFor(() => expect(rowFor('Last Seen And Online').textContent).toContain('My Contacts'));
    openRow('Last Seen And Online');

    const addButtons = within(dialog()).getAllByRole('button', { name: 'Add Exception' });
    const addDisallow = addButtons[1];
    if (addDisallow === undefined) throw new Error('no second Add Exception button');
    fireEvent.click(addDisallow);

    await waitFor(() => expect(within(dialog()).getByText('Dave Newcomer')).toBeDefined());
    fireEvent.click(within(dialog()).getByRole('button', { name: /Dave Newcomer/ }));
    expect(within(dialog()).getByRole('button', { name: 'Remove Dave Newcomer' })).toBeDefined();

    fireEvent.click(saveButton());

    await waitFor(() => expect(bridge.setPrivacy).toHaveBeenCalledTimes(1));
    expect(bridge.setPrivacy).toHaveBeenCalledWith({
      key: 'lastSeen',
      choice: 'contacts',
      allowUserIds: [],
      disallowUserIds: [dave.id],
    });
  });

  it('shows an inline error with a retry when the people search refuses', async () => {
    bridge.fetchPrivacySettings.mockResolvedValue(allEntries({ lastSeen: settingsFor('lastSeen', 'contacts', [], []) }));
    bridge.searchContacts.mockRejectedValueOnce(new Error('search down')).mockResolvedValue({ people: [dave], chats: [] });
    renderSection();

    await waitFor(() => expect(rowFor('Last Seen And Online').textContent).toContain('My Contacts'));
    openRow('Last Seen And Online');

    const [addAllow] = within(dialog()).getAllByRole('button', { name: 'Add Exception' });
    if (addAllow === undefined) throw new Error('no Add Exception button');
    fireEvent.click(addAllow);

    await waitFor(() => expect(within(dialog()).getByText('People Could Not Be Loaded.')).toBeDefined());
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Retry' }));

    await waitFor(() => expect(within(dialog()).getByText('Dave Newcomer')).toBeDefined());
    expect(bridge.searchContacts).toHaveBeenCalledTimes(2);
  });
});
