import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createTopic,
  deleteChatProfilePhoto,
  deleteMyProfilePhoto,
  deleteTopicHistory,
  editTopic,
  joinInvite,
  kickChatMember,
  reorderPinnedTopics,
  resolveInvite,
  searchContacts,
  setAutoDelete,
  setBlocked,
  setChatMemberBanned,
  setChatMemberRestricted,
  setChatMemberRole,
  setChatUsername,
  setGeneralTopicHidden,
  setMuted,
  setMyUsername,
  setTopicClosed,
  setTopicPinned,
  updateChatProfile,
  updateMyProfile,
} from '../../apps/web/src/api/chats';
import { fetchStickerLibrary, fetchStickerSet, installStickerSet, sendSticker, stickerUrl } from '../../apps/web/src/api/stickers';
import { getAuthorizations, resetOtherAuthorizations, terminateAuthorization } from '../../apps/web/src/api/sessions';
import { fetchPeerStories, fetchStories, markStoriesRead } from '../../apps/web/src/api/stories';
import { PRIVACY_KEYS, fetchPrivacySettings, getPrivacy, setPrivacy } from '../../apps/web/src/api/privacy';
import type { PrivacyKey, PrivacySettingsDto } from '../../apps/web/src/types';
import {
  deleteScheduledMessages,
  editMessage,
  fetchScheduledMessages,
  sendPoll,
  sendScheduled,
  setMessagePinned,
} from '../../apps/web/src/api/threads';
import { acceptCall, confirmCall, discardCall, fetchCallDhConfig, receivedCall, requestCall } from '../../apps/web/src/calls/api';

/**
The domain half of the bridge client, exercised against a stubbed `fetch`.

The component tests replace `src/api` wholesale, so these shapes — the method
name and the exact parameters on the wire — were the one part of the contract
no test touched. They are what the engine validates, so they belong here.
*/

function installFetch(body: unknown): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(() => Response.json(body, { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function sent(fetchMock: ReturnType<typeof vi.fn>): { method: string; params?: Record<string, unknown> } {
  const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
  return JSON.parse(init.body as string) as { method: string; params?: Record<string, unknown> };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('sticker bridge client', () => {
  it('reads a library and unwraps a pack', async () => {
    const libraryFetch = installFetch({ recents: [], sets: [] });
    await expect(fetchStickerLibrary()).resolves.toEqual({ recents: [], sets: [] });
    expect(sent(libraryFetch)).toEqual({ method: 'getStickerLibrary' });

    const setFetch = installFetch({ set: { id: '1', accessHash: '2', shortName: 'p', title: 'Pack', stickers: [] } });
    await expect(fetchStickerSet({ shortName: 'p' })).resolves.toMatchObject({ shortName: 'p' });
    expect(sent(setFetch)).toEqual({ method: 'getStickerSet', params: { shortName: 'p' } });
  });

  it('installs a link and sends by the engine-minted id', async () => {
    const fetchMock = installFetch({ set: { id: '3' } });
    await expect(installStickerSet('pack')).resolves.toEqual({ id: '3' });
    expect(sent(fetchMock)).toEqual({ method: 'installStickerSet', params: { shortName: 'pack' } });

    const sendFetch = installFetch({ message: { id: 9 } });
    await expect(
      sendSticker(5, '12345', {
        replyTo: 7,
        randomId: 'rnd',
        set: { id: '1', accessHash: '2' },
      }),
    ).resolves.toEqual({ message: { id: 9 } });
    expect(sent(sendFetch)).toEqual({
      method: 'sendSticker',
      params: { chatId: 5, documentId: '12345', replyTo: 7, randomId: 'rnd', set: { id: '1', accessHash: '2' } },
    });
  });

  it('rides a named topic above General on a sticker send, and omits the rest', async () => {
    const topicFetch = installFetch({ message: { id: 10 } });
    await sendSticker(5, '12345', { topicId: 10 });
    expect(sent(topicFetch)).toEqual({
      method: 'sendSticker',
      params: { chatId: 5, documentId: '12345', topicId: 10 },
    });

    const generalFetch = installFetch({ message: { id: 11 } });
    await sendSticker(5, '12345', { topicId: 1 });
    expect(sent(generalFetch)).toEqual({
      method: 'sendSticker',
      params: { chatId: 5, documentId: '12345' },
    });

    const nullFetch = installFetch({ message: { id: 12 } });
    await sendSticker(5, '12345', { topicId: null });
    expect(sent(nullFetch)).toEqual({
      method: 'sendSticker',
      params: { chatId: 5, documentId: '12345' },
    });

    const absentFetch = installFetch({ message: { id: 13 } });
    await sendSticker(5, '12345');
    expect(sent(absentFetch)).toEqual({
      method: 'sendSticker',
      params: { chatId: 5, documentId: '12345' },
    });
  });

  it('builds the registry-addressed sticker URL with a preview flag', () => {
    expect(stickerUrl('12345', 'v1')).toBe('/user/sticker?documentId=12345&v=v1&thumb=1');
    expect(stickerUrl('12345', 'v1', false)).toBe('/user/sticker?documentId=12345&v=v1');
  });
});

describe('profile bridge client', () => {
  const me = { id: 9, firstName: 'Ada', lastName: null, username: 'ada', phone: null, photo: null };

  it('sends the own-profile writes with only the supplied params', async () => {
    const nameFetch = installFetch({ me });
    await expect(updateMyProfile({ firstName: 'Grace', about: 'Compilers.' })).resolves.toEqual({ me });
    expect(sent(nameFetch)).toEqual({ method: 'updateMyProfile', params: { firstName: 'Grace', about: 'Compilers.' } });

    const usernameFetch = installFetch({ me });
    await expect(setMyUsername({ username: null })).resolves.toEqual({ me });
    expect(sent(usernameFetch)).toEqual({ method: 'setMyUsername', params: { username: null } });

    const photoFetch = installFetch({ me });
    await expect(deleteMyProfilePhoto()).resolves.toEqual({ me });
    expect(sent(photoFetch)).toEqual({ method: 'deleteMyProfilePhoto', params: {} });
  });

  it('sends the chat profile writes against the named chat', async () => {
    const updateFetch = installFetch({ chatId: -10_020, title: 'News', chatProfile: true });
    await expect(updateChatProfile({ chatId: -10_020, title: 'News' })).resolves.toEqual({
      chatId: -10_020,
      title: 'News',
      chatProfile: true,
    });
    expect(sent(updateFetch)).toEqual({ method: 'updateChatProfile', params: { chatId: -10_020, title: 'News' } });

    const deleteFetch = installFetch({ chatId: -10_020, photo: null, chatProfile: true });
    await expect(deleteChatProfilePhoto({ chatId: -10_020 })).resolves.toEqual({ chatId: -10_020, photo: null, chatProfile: true });
    expect(sent(deleteFetch)).toEqual({ method: 'deleteChatProfilePhoto', params: { chatId: -10_020 } });
  });
});

describe('chat bridge client', () => {
  it('sends mute, auto-delete and block writes with only the supplied params', async () => {
    const muteFetch = installFetch({ ok: true });
    await expect(setMuted(-10_031, true)).resolves.toEqual({ ok: true });
    expect(sent(muteFetch)).toEqual({ method: 'setMuted', params: { chatId: -10_031, muted: true } });

    const timedMuteFetch = installFetch({ ok: true });
    await setMuted(-10_031, true, 1_800_000_000);
    expect(sent(timedMuteFetch)).toEqual({ method: 'setMuted', params: { chatId: -10_031, muted: true, muteUntil: 1_800_000_000 } });

    const autoDeleteFetch = installFetch({ ok: true });
    await setAutoDelete(-10_031, 86_400);
    expect(sent(autoDeleteFetch)).toEqual({ method: 'setAutoDelete', params: { chatId: -10_031, periodSeconds: 86_400 } });

    const blockFetch = installFetch({ ok: true });
    await setBlocked(42, true);
    expect(sent(blockFetch)).toEqual({ method: 'setBlocked', params: { chatId: 42, blocked: true } });
  });

  it('sends the chat username write against the named chat', async () => {
    const fetchMock = installFetch({ chatId: -10_031, username: 'team', chatProfile: true });
    await expect(setChatUsername({ chatId: -10_031, username: 'team' })).resolves.toEqual({
      chatId: -10_031,
      username: 'team',
      chatProfile: true,
    });
    expect(sent(fetchMock)).toEqual({ method: 'setChatUsername', params: { chatId: -10_031, username: 'team' } });
  });

  it('searches contacts with and without a query', async () => {
    const blankFetch = installFetch({ people: [], chats: [] });
    await expect(searchContacts()).resolves.toEqual({ people: [], chats: [] });
    expect(sent(blankFetch)).toEqual({ method: 'searchContacts', params: {} });

    const queryFetch = installFetch({ people: [], chats: [] });
    await searchContacts({ query: 'ada', limit: 20 });
    expect(sent(queryFetch)).toEqual({ method: 'searchContacts', params: { query: 'ada', limit: 20 } });
  });

  it('resolves and joins an invite by its hash', async () => {
    const resolveFetch = installFetch({ status: 'preview', preview: { title: 'Team' } });
    await resolveInvite({ invite: 'abc123' });
    expect(sent(resolveFetch)).toEqual({ method: 'resolveInvite', params: { invite: 'abc123' } });

    const joinFetch = installFetch({ status: 'joined', chat: null });
    await joinInvite({ invite: 'abc123' });
    expect(sent(joinFetch)).toEqual({ method: 'joinInvite', params: { invite: 'abc123' } });
  });
});

describe('forum topic bridge client', () => {
  it('sends the topic writes with their params, icon colour included', async () => {
    const createFetch = installFetch({ topic: { id: 42 } });
    await createTopic({ chatId: -10_031, title: 'News', iconColor: 7_322_096 });
    expect(sent(createFetch)).toEqual({
      method: 'createTopic',
      params: { chatId: -10_031, title: 'News', iconColor: 7_322_096 },
    });

    const editFetch = installFetch({ topic: { id: 42 } });
    await editTopic({ chatId: -10_031, topicId: 42, title: 'Renamed' });
    expect(sent(editFetch)).toEqual({ method: 'editTopic', params: { chatId: -10_031, topicId: 42, title: 'Renamed' } });

    const closedFetch = installFetch({ ok: true });
    await setTopicClosed({ chatId: -10_031, topicId: 42, closed: true });
    expect(sent(closedFetch)).toEqual({ method: 'setTopicClosed', params: { chatId: -10_031, topicId: 42, closed: true } });

    const pinnedFetch = installFetch({ ok: true });
    await setTopicPinned({ chatId: -10_031, topicId: 42, pinned: false });
    expect(sent(pinnedFetch)).toEqual({ method: 'setTopicPinned', params: { chatId: -10_031, topicId: 42, pinned: false } });
  });

  it('sends the pinned order, delete and General hidden writes', async () => {
    const reorderFetch = installFetch({ ok: true });
    await reorderPinnedTopics({ chatId: -10_031, topicIds: [3, 1, 2] });
    expect(sent(reorderFetch)).toEqual({ method: 'reorderPinnedTopics', params: { chatId: -10_031, topicIds: [3, 1, 2] } });

    const deleteFetch = installFetch({ ok: true });
    await deleteTopicHistory({ chatId: -10_031, topicId: 42 });
    expect(sent(deleteFetch)).toEqual({ method: 'deleteTopicHistory', params: { chatId: -10_031, topicId: 42 } });

    const hiddenFetch = installFetch({ ok: true });
    await setGeneralTopicHidden({ chatId: -10_031, hidden: true });
    expect(sent(hiddenFetch)).toEqual({ method: 'setGeneralTopicHidden', params: { chatId: -10_031, hidden: true } });
  });
});

describe('chat member bridge client', () => {
  it('sends the member writes against the named chat and user', async () => {
    const roleFetch = installFetch({ chatId: -10_031, userId: 7, member: null, chatMember: true });
    await setChatMemberRole({ chatId: -10_031, userId: 7, admin: true, rank: 'Lead' });
    expect(sent(roleFetch)).toEqual({
      method: 'setChatMemberRole',
      params: { chatId: -10_031, userId: 7, admin: true, rank: 'Lead' },
    });

    const restrictFetch = installFetch({ chatId: -10_031, userId: 7, member: null, chatMember: true });
    await setChatMemberRestricted({ chatId: -10_031, userId: 7, restricted: true });
    expect(sent(restrictFetch)).toEqual({
      method: 'setChatMemberRestricted',
      params: { chatId: -10_031, userId: 7, restricted: true },
    });

    const banFetch = installFetch({ chatId: -10_031, userId: 7, member: null, chatMember: true });
    await setChatMemberBanned({ chatId: -10_031, userId: 7, banned: true });
    expect(sent(banFetch)).toEqual({ method: 'setChatMemberBanned', params: { chatId: -10_031, userId: 7, banned: true } });

    const kickFetch = installFetch({ chatId: -10_031, userId: 7, member: null, chatMember: true });
    await kickChatMember({ chatId: -10_031, userId: 7 });
    expect(sent(kickFetch)).toEqual({ method: 'kickChatMember', params: { chatId: -10_031, userId: 7 } });
  });
});

describe('thread bridge client', () => {
  it('sends pin, edit and scheduled-queue writes with only the supplied params', async () => {
    const pinFetch = installFetch({ ok: true });
    await setMessagePinned(-10_031, 42, true);
    expect(sent(pinFetch)).toEqual({ method: 'setMessagePinned', params: { chatId: -10_031, messageId: 42, pinned: true } });

    const editFetch = installFetch({ message: { id: 42 } });
    await editMessage(-10_031, 42, 'Edited');
    expect(sent(editFetch)).toEqual({ method: 'editMessage', params: { chatId: -10_031, messageId: 42, text: 'Edited' } });

    const scheduledEditFetch = installFetch({ message: { id: 42 } });
    await editMessage(-10_031, 42, 'Edited', 1_800_000_000);
    expect(sent(scheduledEditFetch)).toEqual({
      method: 'editMessage',
      params: { chatId: -10_031, messageId: 42, text: 'Edited', scheduleDate: 1_800_000_000 },
    });

    const listFetch = installFetch({ messages: [] });
    await fetchScheduledMessages(-10_031);
    expect(sent(listFetch)).toEqual({ method: 'getScheduledMessages', params: { chatId: -10_031 } });

    const deleteFetch = installFetch({ ok: true });
    await deleteScheduledMessages(-10_031, [42, 43]);
    expect(sent(deleteFetch)).toEqual({
      method: 'deleteScheduledMessages',
      params: { chatId: -10_031, messageIds: [42, 43] },
    });

    const sendFetch = installFetch({ messages: [] });
    await sendScheduled(-10_031, [42]);
    expect(sent(sendFetch)).toEqual({ method: 'sendScheduled', params: { chatId: -10_031, messageIds: [42] } });
  });

  it('sends a poll draft flattened, with its topic and comment routing', async () => {
    const quizFetch = installFetch({ message: { id: 9 } });
    await sendPoll(
      -10_031,
      {
        question: 'Pick One?',
        answers: ['Yes', 'No'],
        multiple: false,
        quiz: true,
        correctIndex: 0,
        solution: 'Because.',
        randomId: 'poll-rnd',
      },
      { topicId: 10, replyTo: 7 },
    );
    expect(sent(quizFetch)).toEqual({
      method: 'sendPoll',
      params: {
        chatId: -10_031,
        question: 'Pick One?',
        answers: ['Yes', 'No'],
        multiple: false,
        quiz: true,
        correctIndex: 0,
        solution: 'Because.',
        randomId: 'poll-rnd',
        topicId: 10,
        replyTo: 7,
      },
    });

    const commentFetch = installFetch({ message: { id: 10 } });
    await sendPoll(-10_031, { question: 'Pick One?', answers: ['Yes', 'No'] }, { topicId: 1, commentTo: 42 });
    expect(sent(commentFetch)).toEqual({
      method: 'sendPoll',
      params: { chatId: -10_031, question: 'Pick One?', answers: ['Yes', 'No'], commentTo: 42 },
    });
  });
});

describe('authorization bridge client', () => {
  it('reads the sessions and unwraps the list', async () => {
    const authorizations = [{ hash: '42', current: true, deviceModel: 'Pixel' }];
    const fetchMock = installFetch({ authorizations });
    await expect(getAuthorizations()).resolves.toEqual(authorizations);
    expect(sent(fetchMock)).toEqual({ method: 'getAuthorizations', params: {} });
  });

  it('sends the terminate writes with only their params', async () => {
    const terminateFetch = installFetch({ hash: '42', terminated: true });
    await expect(terminateAuthorization('42')).resolves.toEqual({ hash: '42', terminated: true });
    expect(sent(terminateFetch)).toEqual({ method: 'terminateAuthorization', params: { hash: '42' } });

    const resetFetch = installFetch({ reset: true });
    await expect(resetOtherAuthorizations()).resolves.toEqual({ reset: true });
    expect(sent(resetFetch)).toEqual({ method: 'resetOtherAuthorizations', params: {} });
  });
});

describe('stories bridge client', () => {
  it('sends the stories page read with only the supplied params', async () => {
    const blankFetch = installFetch({ peerStories: [], nextOffset: null, total: 0 });
    await expect(fetchStories()).resolves.toEqual({ peerStories: [], nextOffset: null, total: 0 });
    expect(sent(blankFetch)).toEqual({ method: 'getStories', params: {} });

    const pageFetch = installFetch({ peerStories: [], nextOffset: 'page-2', total: 3 });
    await expect(fetchStories({ offset: 'page-1', archived: true })).resolves.toEqual({
      peerStories: [],
      nextOffset: 'page-2',
      total: 3,
    });
    expect(sent(pageFetch)).toEqual({ method: 'getStories', params: { offset: 'page-1', archived: true } });
  });

  it('sends the peer stories read with and without a hydration id', async () => {
    const peerFetch = installFetch({ peerStories: { peer: { id: 42 }, maxReadId: 0, stories: [] } });
    await expect(fetchPeerStories(42)).resolves.toEqual({ peerStories: { peer: { id: 42 }, maxReadId: 0, stories: [] } });
    expect(sent(peerFetch)).toEqual({ method: 'getPeerStories', params: { chatId: 42 } });

    const hydrateFetch = installFetch({ peerStories: { peer: { id: 42 }, maxReadId: 0, stories: [] } });
    await fetchPeerStories(42, 7);
    expect(sent(hydrateFetch)).toEqual({ method: 'getPeerStories', params: { chatId: 42, storyId: 7 } });
  });

  it('sends the mark-read write with the chat and the watermark id', async () => {
    const fetchMock = installFetch({ chatId: 42, maxId: 7, ids: [6, 7] });
    await expect(markStoriesRead(42, 7)).resolves.toEqual({ chatId: 42, maxId: 7, ids: [6, 7] });
    expect(sent(fetchMock)).toEqual({ method: 'markStoriesRead', params: { chatId: 42, maxId: 7 } });
  });
});

describe('privacy bridge client', () => {
  const settingsFor = (key: PrivacyKey): PrivacySettingsDto => ({ key, choice: 'everyone', allowUsers: [], disallowUsers: [] });

  it('reads one key and unwraps its setting', async () => {
    const fetchMock = installFetch({ settings: settingsFor('lastSeen') });
    await expect(getPrivacy('lastSeen')).resolves.toEqual(settingsFor('lastSeen'));
    expect(sent(fetchMock)).toEqual({ method: 'getPrivacy', params: { key: 'lastSeen' } });
  });

  it('sends the rewrite with the preset and both exception lists', async () => {
    const fetchMock = installFetch({ settings: settingsFor('bio') });
    await expect(setPrivacy({ key: 'bio', choice: 'contacts', allowUserIds: [7], disallowUserIds: [8] })).resolves.toEqual(
      settingsFor('bio'),
    );
    expect(sent(fetchMock)).toEqual({
      method: 'setPrivacy',
      params: { key: 'bio', choice: 'contacts', allowUserIds: [7], disallowUserIds: [8] },
    });
  });

  it('reads every key in one batch, in display order', async () => {
    const fetchMock = installFetch({ results: PRIVACY_KEYS.map((key) => ({ ok: true, result: { settings: settingsFor(key) } })) });
    const entries = await fetchPrivacySettings();

    expect(entries).toEqual(PRIVACY_KEYS.map((key) => ({ key, settings: settingsFor(key), error: null })));
    expect(sent(fetchMock)).toEqual({
      method: 'batch',
      params: { calls: PRIVACY_KEYS.map((key) => ({ method: 'getPrivacy', params: { key } })) },
    });
  });

  it('isolates a failed key to its own entry', async () => {
    installFetch({
      results: PRIVACY_KEYS.map((key) =>
        key === 'bio'
          ? { ok: false, error: 'PRIVACY_KEY_INVALID', code: 'validation' }
          : { ok: true, result: { settings: settingsFor(key) } },
      ),
    });

    const entries = await fetchPrivacySettings();

    expect(entries.find((entry) => entry.key === 'bio')).toEqual({ key: 'bio', settings: null, error: 'PRIVACY_KEY_INVALID' });
    expect(entries.filter((entry) => entry.settings !== null)).toHaveLength(PRIVACY_KEYS.length - 1);
  });

  it('marks every key when the batch itself never ran', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('network down'))),
    );

    const entries = await fetchPrivacySettings();

    expect(entries).toEqual(PRIVACY_KEYS.map((key) => ({ key, settings: null, error: 'network down' })));
  });
});

describe('call bridge client', () => {
  it('reads only the public exchange parameters', async () => {
    const fetchMock = installFetch({ g: 3, p: 'AQID', version: 0 });
    await expect(fetchCallDhConfig()).resolves.toEqual({ g: 3, p: 'AQID', version: 0 });
    expect(sent(fetchMock)).toEqual({ method: 'getCallDhConfig' });
  });

  it('sends opaque call bytes without a shared key', async () => {
    const cases: Array<[() => Promise<unknown>, string, Record<string, unknown>]> = [
      [() => requestCall({ chatId: 1, gAHash: 'hash', randomId: 'r' }), 'requestCall', { chatId: 1, gAHash: 'hash', randomId: 'r' }],
      [() => receivedCall('42'), 'receivedCall', { callId: '42' }],
      [() => acceptCall({ callId: '42', gB: 'bytes' }), 'acceptCall', { callId: '42', gB: 'bytes' }],
      [
        () => confirmCall({ callId: '42', gA: 'bytes', keyFingerprint: 'fp' }),
        'confirmCall',
        { callId: '42', gA: 'bytes', keyFingerprint: 'fp' },
      ],
      [() => discardCall({ callId: '42', reason: 'hangup', duration: 3 }), 'discardCall', { callId: '42', reason: 'hangup', duration: 3 }],
    ];
    for (const [call, method, params] of cases) {
      const fetchMock = installFetch({ call: { id: '42' } });
      await call();
      expect(sent(fetchMock)).toEqual({ method, params });
    }
  });
});
