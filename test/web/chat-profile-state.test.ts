import { describe, expect, it } from 'vitest';
import {
  applyChatProfileDialog,
  applyChatProfileToChat,
  applyChatProfileToProfile,
  applyMeDialog,
  applyMeToChat,
  meDisplayName,
} from '../../apps/web/src/state/chat-profile';
import type { ChatDto, DialogDto, MeDto, ProfileDto } from '../../apps/web/src/types';

/**
The profile folds: a rename lands on the dialog row, the open thread's
chat and the kept profile alike, absent fields mean untouched, and the
account's own edit renames only its own row.
*/
const CHAT: ChatDto = {
  id: -10_020,
  kind: 'channel',
  title: 'Announcements',
  username: 'announce',
  photo: 'tok-1',
  canSendMessages: false,
  canDeleteMessages: false,
  canPinMessages: true,
  canLeave: true,
  canSetAutoDelete: false,
  canEditProfile: true,
  canBlock: false,
  presence: null,
};

const DIALOG: DialogDto = {
  chat: CHAT,
  lastMessage: null,
  unread: 0,
  readInboxMaxId: 0,
  readOutboxMaxId: 0,
  pinned: false,
  muted: false,
  archived: false,
  autoDeletePeriodSeconds: null,
};

const PROFILE: ProfileDto = {
  id: CHAT.id,
  kind: 'channel',
  title: 'Announcements',
  username: 'announce',
  about: 'Old description.',
  photo: 'tok-1',
  membersCount: 12,
  autoDeletePeriodSeconds: null,
};

const ME: MeDto = { id: 9, firstName: 'Ada', lastName: 'Lovelace', username: 'ada', phone: null, photo: 'tok-me' };

describe('chat profile folds', () => {
  it('applies a title and photo token to a chat summary', () => {
    expect(applyChatProfileToChat(CHAT, { title: 'News', photo: null })).toMatchObject({ title: 'News', photo: null });
    expect(applyChatProfileToChat(CHAT, { about: 'Ignored here' })).toBe(CHAT);
    expect(applyChatProfileToChat(CHAT, { title: 'Announcements' })).toBe(CHAT);
  });

  it('applies a public username to a chat summary and a kept profile', () => {
    expect(applyChatProfileToChat(CHAT, { username: 'news' })).toMatchObject({ username: 'news' });
    expect(applyChatProfileToChat(CHAT, { username: null })).toMatchObject({ username: null });
    expect(applyChatProfileToChat(CHAT, { username: 'announce' })).toBe(CHAT);
    expect(applyChatProfileToProfile(PROFILE, { username: null })).toMatchObject({ username: null });
  });

  it('folds a change into the matching dialog only', () => {
    const other: DialogDto = { ...DIALOG, chat: { ...CHAT, id: -5, title: 'Elsewhere' } };
    const next = applyChatProfileDialog([DIALOG, other], CHAT.id, { title: 'News' });
    expect(next[0]?.chat.title).toBe('News');
    expect(next[1]).toBe(other);
    expect(applyChatProfileDialog([DIALOG], 4242, { title: 'News' })).toEqual([DIALOG]);
  });

  it('folds title, description and photo into a kept profile', () => {
    expect(applyChatProfileToProfile(PROFILE, { title: 'News', about: null, photo: 'tok-2' })).toMatchObject({
      title: 'News',
      about: null,
      photo: 'tok-2',
    });
    expect(applyChatProfileToProfile(PROFILE, {})).toBe(PROFILE);
  });

  it('renames only the account own row on a me edit', () => {
    const own: ChatDto = { ...CHAT, id: ME.id, kind: 'user', title: 'Ada Lovelace', photo: 'tok-me' };
    expect(meDisplayName(ME)).toBe('Ada Lovelace');
    expect(meDisplayName({ ...ME, lastName: null })).toBe('Ada');
    expect(applyMeToChat(CHAT, ME)).toBe(CHAT);
    expect(applyMeToChat(own, { ...ME, firstName: 'Grace', photo: 'tok-new' })).toMatchObject({
      title: 'Grace Lovelace',
      photo: 'tok-new',
    });
    expect(applyMeToChat(own, ME)).toBe(own);

    const ownDialog: DialogDto = { ...DIALOG, chat: own };
    const next = applyMeDialog([ownDialog], { ...ME, firstName: 'Grace' });
    expect(next[0]?.chat.title).toBe('Grace Lovelace');
    expect(applyMeDialog([DIALOG], ME)).toEqual([DIALOG]);
  });
});
