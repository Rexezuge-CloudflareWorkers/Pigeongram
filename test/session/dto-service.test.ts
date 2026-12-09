import { Long, Message, PeersIndex } from '@mtcute/core';
import type { tl } from '@mtcute/core';
import { describe, expect, it } from 'vitest';
import { toServiceActionDto } from '../../packages/backend-services/src/session/dto-service';
import { serviceText } from '../../packages/backend-services/src/session/service-text';

const rawUsers = [
  {
    _: 'user',
    id: 1,
    self: false,
    contact: false,
    mutualContact: false,
    deleted: false,
    bot: false,
    botChatHistory: false,
    botNochats: false,
    verified: false,
    restricted: false,
    min: false,
    firstName: 'Ada',
    lastName: 'Lovelace',
    username: 'ada',
  },
  {
    _: 'user',
    id: 2,
    self: false,
    contact: false,
    mutualContact: false,
    deleted: false,
    bot: false,
    botChatHistory: false,
    botNochats: false,
    verified: false,
    restricted: false,
    min: false,
    firstName: 'Bob',
    lastName: '',
    username: 'bob',
  },
  {
    _: 'user',
    id: 3,
    self: false,
    contact: false,
    mutualContact: false,
    deleted: false,
    bot: false,
    botChatHistory: false,
    botNochats: false,
    verified: false,
    restricted: false,
    min: false,
    firstName: 'Cid',
    lastName: '',
    username: 'cid',
  },
] as unknown as tl.RawUser[];

const blankUser = {
  _: 'user',
  id: 4,
  self: false,
  contact: false,
  mutualContact: false,
  deleted: false,
  bot: false,
  botChatHistory: false,
  botNochats: false,
  verified: false,
  restricted: false,
  min: false,
  firstName: '',
  lastName: '',
  username: '',
} as unknown as tl.RawUser;

const rawChat = {
  _: 'chat',
  id: 30,
  title: 'Old Group',
  date: 1_700_000_000,
  version: 1,
  participantsCount: 3,
} as unknown as tl.RawChat;

const rawChannel = {
  _: 'channel',
  id: 20,
  title: 'Announcements',
  username: 'announce',
  broadcast: true,
  megagroup: false,
  date: 1_700_000_000,
  accessHash: Long.fromNumber(20_000),
} as unknown as tl.RawChannel;

function index(): PeersIndex {
  return PeersIndex.from({ users: [...rawUsers, blankUser], chats: [rawChannel, rawChat] });
}

function stickerDocument(id: number): Record<string, unknown> {
  return {
    _: 'document',
    id: Long.fromNumber(id),
    accessHash: Long.fromNumber(id * 10),
    fileReference: new Uint8Array([id]),
    date: 1_700_000_000,
    mimeType: 'image/webp',
    size: 2048,
    dcId: 2,
    attributes: [
      { _: 'documentAttributeSticker', alt: '🙂', stickerset: { _: 'inputStickerSetEmpty' } },
      { _: 'documentAttributeImageSize', w: 512, h: 512 },
    ],
  };
}

function starGift(id: number): Record<string, unknown> {
  return { _: 'starGift', id: Long.fromNumber(id), title: 'Plush Bear', sticker: stickerDocument(id + 100) };
}

function starGiftUnique(): Record<string, unknown> {
  return {
    _: 'starGiftUnique',
    id: Long.fromNumber(555),
    title: 'Unique Plush',
    num: 1,
    availabilityIssued: 1,
    availabilityTotal: 10,
    date: 1_700_000_000,
    attributes: [
      { _: 'starGiftAttributeModel', name: 'Model', rarity: { _: 'starGiftAttributeRarityUncommon' } },
      { _: 'starGiftAttributePattern', name: 'Pattern', document: stickerDocument(900), rarity: { _: 'starGiftAttributeRarityUncommon' } },
      {
        _: 'starGiftAttributeBackdrop',
        name: 'Backdrop',
        centerColor: 0,
        edgeColor: 0,
        patternColor: 0,
        textColor: 0,
        rarity: { _: 'starGiftAttributeRarityUncommon' },
      },
    ],
  };
}

function textWithEntities(text: string): Record<string, unknown> {
  return { _: 'textWithEntities', text, entities: [] };
}

function serviceMessage(action: Record<string, unknown>, overrides: Record<string, unknown> = {}): Message {
  const raw = {
    _: 'messageService',
    id: 8,
    peerId: { _: 'peerUser', userId: 1 },
    fromId: { _: 'peerUser', userId: 1 },
    date: 1_700_000_100,
    action,
    ...overrides,
  } as unknown as tl.RawMessageService;
  return new Message(raw, index());
}

const rawPhoto = {
  _: 'photo',
  id: Long.fromNumber(4242),
  accessHash: Long.fromNumber(99),
  fileReference: new Uint8Array([1, 2, 3]),
  date: 1_700_000_000,
  sizes: [{ _: 'photoSize', type: 'x', w: 100, h: 100, size: 1234 }],
} as unknown as tl.RawPhoto;

describe('toServiceActionDto', () => {
  it('resolves added users to names and keeps unknown peers nameless', () => {
    const dto = toServiceActionDto(serviceMessage({ _: 'messageActionChatAddUser', users: [2, 3, 999] }), 'Ada Lovelace');
    expect(dto.kind).toBe('users_added');
    expect(dto.peers).toEqual([
      { id: 2, name: 'Bob' },
      { id: 3, name: 'Cid' },
      { id: 999, name: null },
    ]);
    expect(dto.actor).toEqual({ id: 1, name: 'Ada Lovelace' });
  });

  it('names the inviter of a join-by-link', () => {
    const dto = toServiceActionDto(serviceMessage({ _: 'messageActionChatJoinedByLink', inviterId: 2 }), 'Ada Lovelace');
    expect(dto.kind).toBe('user_joined_link');
    expect(dto.peers).toEqual([{ id: 2, name: 'Bob' }]);
  });

  it('reads a self-delete as user_left, not user_removed', () => {
    const dto = toServiceActionDto(serviceMessage({ _: 'messageActionChatDeleteUser', userId: 1 }), 'Ada Lovelace');
    expect(dto.kind).toBe('user_left');
  });

  it('carries a changed photo id for the card image', () => {
    const dto = toServiceActionDto(serviceMessage({ _: 'messageActionChatEditPhoto', photo: rawPhoto }), 'Ada Lovelace');
    expect(dto.kind).toBe('photo_changed');
    expect(dto.photoId).toBe('4242');
  });

  it('carries call kind, duration and discard reason', () => {
    const dto = toServiceActionDto(
      serviceMessage({
        _: 'messageActionPhoneCall',
        video: true,
        callId: Long.fromNumber(7),
        duration: 65,
        reason: { _: 'phoneCallDiscardReasonBusy' },
      }),
      'Ada Lovelace',
    );
    expect(dto.kind).toBe('call');
    expect(dto.isVideo).toBe(true);
    expect(dto.duration).toBe(65);
    expect(dto.reason).toBe('phoneCallDiscardReasonBusy');
  });

  it('strings payment amounts instead of losing them to a float', () => {
    const dto = toServiceActionDto(
      serviceMessage({ _: 'messageActionPaymentSent', currency: 'USD', totalAmount: Long.fromString('1234567890123456789') }),
      'Ada Lovelace',
    );
    expect(dto.kind).toBe('payment_sent');
    expect(dto.amount).toBe('1234567890123456789');
    expect(dto.currency).toBe('USD');
  });

  it('converts an attached Premium gift message with its entities', () => {
    const dto = toServiceActionDto(
      serviceMessage({
        _: 'messageActionGiftPremium',
        currency: 'USD',
        amount: Long.fromNumber(500),
        days: 90,
        message: { _: 'textWithEntities', text: 'For you', entities: [{ _: 'messageEntityBold', offset: 0, length: 3 }] },
      }),
      'Ada Lovelace',
    );
    expect(dto.kind).toBe('premium_gifted');
    expect(dto.days).toBe(90);
    expect(dto.message).toEqual({ text: 'For you', entities: [{ offset: 0, length: 3, kind: 'bold' }] });
  });

  it('reads raw-only constructors mtcute maps to null', () => {
    const secure = toServiceActionDto(
      serviceMessage({
        _: 'messageActionSecureValuesSentMe',
        values: [],
        credentials: { _: 'secureCredentialsEncrypted', data: new Uint8Array([1]), secret: new Uint8Array([2]) },
      }),
      'Ada Lovelace',
    );
    expect(secure.kind).toBe('secure_values_sent_me');

    const conference = toServiceActionDto(
      serviceMessage({ _: 'messageActionConferenceCall', video: true, callId: Long.fromNumber(3), duration: 30, missed: true }),
      'Ada Lovelace',
    );
    expect(conference.kind).toBe('conference_call');
    expect(conference.isVideo).toBe(true);
    expect(conference.duration).toBe(30);
    expect(conference.declined).toBe(true);
  });

  it('names an unknown constructor unsupported instead of dropping it', () => {
    const dto = toServiceActionDto(serviceMessage({ _: 'messageActionEmpty' }), 'Ada Lovelace');
    expect(dto.kind).toBe('empty');
    const unknown = serviceMessage({ _: 'messageActionSomethingNew' } as Record<string, unknown>);
    expect(toServiceActionDto(unknown, 'Ada Lovelace').kind).toBe('unsupported');
  });

  it('flags the channel wording for a TTL change in a channel', () => {
    const channel = { peerId: { _: 'peerChannel', channelId: 20 }, fromId: null };
    const dto = toServiceActionDto(serviceMessage({ _: 'messageActionSetMessagesTTL', period: 60 }, channel), null);
    expect(dto.kind).toBe('ttl_changed');
    expect(dto.channel).toBe(true);
    expect(dto.period).toBe(60);
  });

  it('reads topic edits, proximity and giveaway results', () => {
    const topic = toServiceActionDto(serviceMessage({ _: 'messageActionTopicEdit', closed: true }), 'Ada Lovelace');
    expect(topic.kind).toBe('topic_edited');
    expect(topic.closed).toBe(true);

    const proximity = toServiceActionDto(
      serviceMessage({
        _: 'messageActionGeoProximityReached',
        fromId: { _: 'peerUser', userId: 2 },
        toId: { _: 'peerUser', userId: 3 },
        distance: 250,
      }),
      'Ada Lovelace',
    );
    expect(proximity.kind).toBe('geo_proximity');
    expect(proximity.distance).toBe(250);
    expect(proximity.peers.map((peer) => peer.name)).toEqual(['Bob', 'Cid']);

    const results = toServiceActionDto(
      serviceMessage({ _: 'messageActionGiveawayResults', winnersCount: 4, unclaimedCount: 1 }),
      'Ada Lovelace',
    );
    expect(results.kind).toBe('giveaway_ended');
    expect(results.winners).toBe(4);
    expect(results.undistributed).toBe(1);
  });

  it('reads a suggested birthday without a year', () => {
    const dto = toServiceActionDto(
      serviceMessage({ _: 'messageActionSuggestBirthday', birthday: { _: 'birthday', day: 5, month: 6 } }),
      'Ada Lovelace',
    );
    expect(dto.kind).toBe('suggest_birthday');
    expect(dto.day).toBe(5);
    expect(dto.month).toBe(6);
    expect(dto.date).toBeNull();
  });
});

describe('toServiceActionDto: chat lifecycle kinds', () => {
  it('reads creation, migration and membership actions', () => {
    const created = toServiceActionDto(
      serviceMessage({ _: 'messageActionChatCreate', title: 'New Group', users: [2, 4, 999] }),
      'Ada Lovelace',
    );
    expect(created.kind).toBe('chat_created');
    expect(created.title).toBe('New Group');
    // A user with no name parts and an unknown id both stay nameless.
    expect(created.peers).toEqual([
      { id: 2, name: 'Bob' },
      { id: 4, name: null },
      { id: 999, name: null },
    ]);

    const channel = toServiceActionDto(serviceMessage({ _: 'messageActionChannelCreate', title: 'Announcements' }), null);
    expect(channel.kind).toBe('channel_created');
    expect(channel.title).toBe('Announcements');
    // No caller-supplied sender name: the sender's own display name is used.
    expect(channel.actor).toEqual({ id: 1, name: 'Ada Lovelace' });

    const migratedTo = toServiceActionDto(serviceMessage({ _: 'messageActionChatMigrateTo', channelId: 20 }), 'Ada Lovelace');
    expect(migratedTo.kind).toBe('chat_migrate_to');
    expect(migratedTo.peers).toEqual([{ id: 20, name: 'Announcements' }]);

    const migratedFrom = toServiceActionDto(
      serviceMessage({ _: 'messageActionChannelMigrateFrom', chatId: 30, title: 'Old Group' }),
      'Ada Lovelace',
    );
    expect(migratedFrom.kind).toBe('channel_migrate_from');
    expect(migratedFrom.title).toBe('Old Group');
    expect(migratedFrom.peers).toEqual([{ id: 30, name: 'Old Group' }]);
  });

  it('reads the no-payload kinds', () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ _: 'messageActionPinMessage' }, 'message_pinned'],
      [{ _: 'messageActionHistoryClear' }, 'history_cleared'],
      [{ _: 'messageActionContactSignUp' }, 'contact_joined'],
      [{ _: 'messageActionScreenshotTaken' }, 'screenshot_taken'],
      [{ _: 'messageActionChatJoinedByRequest' }, 'user_joined_approved'],
      [{ _: 'messageActionChatDeletePhoto' }, 'photo_deleted'],
      [{ _: 'messageActionChatEditPhoto', photo: { _: 'photoEmpty', id: Long.fromNumber(1) } }, 'photo_deleted'],
      [{ _: 'messageActionNoPaidMessagesTokenUsed' }, 'no_paid_messages_token_used'],
    ];
    for (const [action, kind] of cases) {
      expect(toServiceActionDto(serviceMessage(action), 'Ada Lovelace').kind).toBe(kind);
    }
  });

  it('reads title, photo and score changes', () => {
    const titled = toServiceActionDto(serviceMessage({ _: 'messageActionChatEditTitle', title: 'Renamed' }), 'Ada Lovelace');
    expect(titled.kind).toBe('title_changed');
    expect(titled.title).toBe('Renamed');

    const suggested = toServiceActionDto(serviceMessage({ _: 'messageActionSuggestProfilePhoto', photo: rawPhoto }), 'Ada Lovelace');
    expect(suggested.kind).toBe('photo_suggested');
    expect(suggested.photoId).toBe('4242');

    const score = toServiceActionDto(
      serviceMessage({ _: 'messageActionGameScore', gameId: Long.fromNumber(9), score: 1200 }),
      'Ada Lovelace',
    );
    expect(score.kind).toBe('game_score');
    expect(score.score).toBe(1200);
  });

  it('reads removals, approvals and community joins', () => {
    const removed = toServiceActionDto(serviceMessage({ _: 'messageActionChatDeleteUser', userId: 2 }), 'Ada Lovelace');
    expect(removed.kind).toBe('user_removed');
    expect(removed.peers).toEqual([{ id: 2, name: 'Bob' }]);

    const community = toServiceActionDto(serviceMessage({ _: 'messageActionChatJoinedViaCommunity', communityId: 20 }), 'Bob');
    expect(community.kind).toBe('user_joined_community');
    expect(community.peers).toEqual([{ id: -1_000_000_000_020, name: 'Announcements' }]);
  });
});

describe('toServiceActionDto: payments, calls and groups', () => {
  it('reads received payments and refunded peers of every peer shape', () => {
    const received = toServiceActionDto(
      serviceMessage({
        _: 'messageActionPaymentSentMe',
        currency: 'USD',
        totalAmount: Long.fromNumber(2599),
        payload: new Uint8Array([1]),
        subscriptionUntilDate: 1_700_100_000,
      }),
      'Ada Lovelace',
    );
    expect(received.kind).toBe('payment_received');
    expect(received.amount).toBe('2599');
    expect(received.date).toBe(1_700_100_000_000);

    const plain = toServiceActionDto(
      serviceMessage({
        _: 'messageActionPaymentSentMe',
        currency: 'USD',
        totalAmount: Long.fromNumber(100),
        payload: new Uint8Array([1]),
      }),
      'Ada Lovelace',
    );
    expect(plain.date).toBeNull();

    const refundedUser = toServiceActionDto(
      serviceMessage({
        _: 'messageActionPaymentRefunded',
        currency: 'USD',
        peer: { _: 'peerUser', userId: 2 },
        totalAmount: Long.fromNumber(500),
      }),
      'Ada Lovelace',
    );
    expect(refundedUser.kind).toBe('payment_refunded');
    expect(refundedUser.peers).toEqual([{ id: 2, name: 'Bob' }]);

    const refundedChat = toServiceActionDto(
      serviceMessage({
        _: 'messageActionPaymentRefunded',
        currency: 'USD',
        peer: { _: 'peerChat', chatId: 30 },
        totalAmount: Long.fromNumber(500),
      }),
      'Ada Lovelace',
    );
    expect(refundedChat.peers).toEqual([{ id: 30, name: 'Old Group' }]);

    const refundedChannel = toServiceActionDto(
      serviceMessage({
        _: 'messageActionPaymentRefunded',
        currency: 'USD',
        peer: { _: 'peerChannel', channelId: 20 },
        totalAmount: Long.fromNumber(500),
      }),
      'Ada Lovelace',
    );
    expect(refundedChannel.peers).toEqual([{ id: -1_000_000_000_020, name: 'Announcements' }]);
  });

  it('reads calls without a reason and bot authorisations', () => {
    const call = toServiceActionDto(
      serviceMessage({ _: 'messageActionPhoneCall', video: false, callId: Long.fromNumber(7), duration: 0 }),
      'Ada Lovelace',
    );
    expect(call.kind).toBe('call');
    expect(call.isVideo).toBe(false);
    expect(call.reason).toBeNull();

    const allowed = toServiceActionDto(serviceMessage({ _: 'messageActionBotAllowed', domain: 'example.com' }), 'Ada Lovelace');
    expect(allowed.kind).toBe('bot_allowed');
    expect(allowed.text).toBe('example.com');

    const allowedSilent = toServiceActionDto(serviceMessage({ _: 'messageActionBotAllowed' }), 'Ada Lovelace');
    expect(allowedSilent.text).toBeNull();
  });

  it('reads group calls, invites and schedules', () => {
    const call = { _: 'inputGroupCall', id: Long.fromNumber(3), accessHash: Long.fromNumber(4) };
    const started = toServiceActionDto(serviceMessage({ _: 'messageActionGroupCall', call }), 'Ada Lovelace');
    expect(started.kind).toBe('group_call_started');

    const ended = toServiceActionDto(serviceMessage({ _: 'messageActionGroupCall', call, duration: 95 }), 'Ada Lovelace');
    expect(ended.kind).toBe('group_call_ended');
    expect(ended.duration).toBe(95);

    const scheduled = toServiceActionDto(
      serviceMessage({ _: 'messageActionGroupCallScheduled', call, scheduleDate: 1_700_200_000 }),
      'Ada Lovelace',
    );
    expect(scheduled.kind).toBe('group_call_scheduled');
    expect(scheduled.date).toBe(1_700_200_000_000);

    const invite = toServiceActionDto(serviceMessage({ _: 'messageActionInviteToGroupCall', call, users: [2, 3] }), 'Ada Lovelace');
    expect(invite.kind).toBe('group_call_invite');
    expect(invite.peers.map((peer) => peer.name)).toEqual(['Bob', 'Cid']);
  });

  it('flags a group TTL change as not a channel', () => {
    const dto = toServiceActionDto(serviceMessage({ _: 'messageActionSetMessagesTTL', period: 3600 }), 'Ada Lovelace');
    expect(dto.kind).toBe('ttl_changed');
    expect(dto.channel).toBe(false);
    expect(dto.period).toBe(3600);
  });
});

describe('toServiceActionDto: topics, themes, peers and web views', () => {
  it('reads topic creation and edits', () => {
    const created = toServiceActionDto(
      serviceMessage({ _: 'messageActionTopicCreate', title: 'General', iconColor: 0, titleMissing: true }),
      'Ada Lovelace',
    );
    expect(created.kind).toBe('topic_created');
    expect(created.titleMissing).toBe(true);

    const renamed = toServiceActionDto(serviceMessage({ _: 'messageActionTopicEdit', title: 'News' }), 'Ada Lovelace');
    expect(renamed.title).toBe('News');
    expect(renamed.closed).toBeNull();
    expect(renamed.hidden).toBeNull();

    const hidden = toServiceActionDto(serviceMessage({ _: 'messageActionTopicEdit', hidden: true }), 'Ada Lovelace');
    expect(hidden.hidden).toBe(true);
    expect(hidden.title).toBeNull();
  });

  it('reads custom actions, themes and wallpaper', () => {
    const custom = toServiceActionDto(serviceMessage({ _: 'messageActionCustomAction', message: 'Did a thing' }), 'Ada Lovelace');
    expect(custom.kind).toBe('custom');
    expect(custom.text).toBe('Did a thing');

    const theme = toServiceActionDto(
      serviceMessage({ _: 'messageActionSetChatTheme', theme: { _: 'chatTheme', emoticon: '🎨' } }),
      'Ada Lovelace',
    );
    expect(theme.kind).toBe('theme_changed');
    expect(theme.text).toBe('🎨');

    const uniqueTheme = toServiceActionDto(
      serviceMessage({
        _: 'messageActionSetChatTheme',
        theme: { _: 'chatThemeUniqueGift', gift: starGiftUnique(), themeSettings: [] },
      }),
      'Ada Lovelace',
    );
    expect(uniqueTheme.kind).toBe('theme_changed_unique');
    expect(uniqueTheme.giftTitle).toBe('Unique Plush');

    const wallpaper = toServiceActionDto(
      serviceMessage({
        _: 'messageActionSetChatWallPaper',
        same: true,
        forBoth: false,
        wallpaper: { _: 'wallPaper', id: Long.fromNumber(1), accessHash: Long.fromNumber(2), fileReference: new Uint8Array([1]) },
      }),
      'Ada Lovelace',
    );
    expect(wallpaper.kind).toBe('wallpaper_changed');
    expect(wallpaper.same).toBe(true);
    expect(wallpaper.forBoth).toBe(false);
  });

  it('reads requested peers sent and chosen, in every shape', () => {
    const sent = toServiceActionDto(
      serviceMessage({
        _: 'messageActionRequestedPeerSentMe',
        buttonId: 1,
        peers: [
          { _: 'requestedPeerUser', userId: 2 },
          { _: 'requestedPeerChat', chatId: 30 },
          { _: 'requestedPeerChannel', channelId: 20 },
          { _: 'requestedPeerSomethingElse' },
        ],
      }),
      'Ada Lovelace',
    );
    expect(sent.kind).toBe('peer_sent');
    expect(sent.peers).toEqual([
      { id: 2, name: 'Bob' },
      { id: 30, name: 'Old Group' },
      { id: -1_000_000_000_020, name: 'Announcements' },
      { id: 0, name: null },
    ]);

    const chosen = toServiceActionDto(
      serviceMessage({
        _: 'messageActionRequestedPeer',
        buttonId: 2,
        peers: [
          { _: 'peerUser', userId: 3 },
          { _: 'peerChat', chatId: 30 },
          { _: 'peerChannel', channelId: 20 },
        ],
      }),
      'Ada Lovelace',
    );
    expect(chosen.kind).toBe('peer_chosen');
    expect(chosen.peers).toEqual([
      { id: 3, name: 'Cid' },
      { id: -30, name: 'Old Group' },
      { id: -1_000_000_000_020, name: 'Announcements' },
    ]);
  });

  it('reads web-view data in both directions', () => {
    const sent = toServiceActionDto(serviceMessage({ _: 'messageActionWebViewDataSent', text: 'Opened' }), 'Ada Lovelace');
    expect(sent.kind).toBe('webview_sent');
    expect(sent.text).toBe('Opened');

    const received = toServiceActionDto(
      serviceMessage({ _: 'messageActionWebViewDataSentMe', text: 'Pressed', data: 'payload' }),
      'Ada Lovelace',
    );
    expect(received.kind).toBe('webview_received');
    expect(received.text).toBe('Pressed');
  });

  it('reads a premium gift without an attached message', () => {
    const dto = toServiceActionDto(
      serviceMessage({ _: 'messageActionGiftPremium', currency: 'USD', amount: Long.fromNumber(500), days: 90 }),
      'Ada Lovelace',
    );
    expect(dto.kind).toBe('premium_gifted');
    expect(dto.message).toBeNull();
  });
});

describe('toServiceActionDto: giveaways, stars and gifts', () => {
  it('reads gift codes in both states', () => {
    const unclaimed = toServiceActionDto(
      serviceMessage({
        _: 'messageActionGiftCode',
        unclaimed: true,
        days: 365,
        amount: Long.fromNumber(999),
        currency: 'USD',
        slug: 'abc',
        message: textWithEntities('Enjoy'),
      }),
      'Ada Lovelace',
    );
    expect(unclaimed.kind).toBe('gift_code');
    expect(unclaimed.unclaimed).toBe(true);
    expect(unclaimed.days).toBe(365);
    expect(unclaimed.amount).toBe('999');
    expect(unclaimed.currency).toBe('USD');
    expect(unclaimed.message).toEqual({ text: 'Enjoy', entities: [] });

    const claimed = toServiceActionDto(serviceMessage({ _: 'messageActionGiftCode', days: 30, slug: 'xyz' }), 'Ada Lovelace');
    expect(claimed.unclaimed).toBe(false);
    expect(claimed.amount).toBeNull();
    expect(claimed.currency).toBeNull();
  });

  it('reads giveaway launches with and without a stars total', () => {
    const launch = toServiceActionDto(serviceMessage({ _: 'messageActionGiveawayLaunch', stars: Long.fromNumber(1000) }), 'Ada Lovelace');
    expect(launch.kind).toBe('giveaway_started');
    expect(launch.stars).toBe('1000');

    const plain = toServiceActionDto(serviceMessage({ _: 'messageActionGiveawayLaunch' }), 'Ada Lovelace');
    expect(plain.stars).toBeNull();
  });

  it('reads boosts, gifted stars and prizes', () => {
    const boost = toServiceActionDto(serviceMessage({ _: 'messageActionBoostApply', boosts: 3 }), 'Ada Lovelace');
    expect(boost.kind).toBe('boost_apply');
    expect(boost.count).toBe(3);

    const gifted = toServiceActionDto(
      serviceMessage({
        _: 'messageActionGiftStars',
        currency: 'XTR',
        amount: Long.fromNumber(50),
        stars: Long.fromNumber(50),
        transactionId: 'tx-1',
      }),
      'Ada Lovelace',
    );
    expect(gifted.kind).toBe('stars_gifted');
    expect(gifted.stars).toBe('50');
    expect(gifted.amount).toBe('50');
    expect(gifted.currency).toBe('XTR');

    const prize = toServiceActionDto(
      serviceMessage({
        _: 'messageActionPrizeStars',
        stars: Long.fromNumber(200),
        transactionId: 'tx-2',
        boostPeer: { _: 'peerChannel', channelId: 20 },
        giveawayMsgId: 42,
      }),
      'Ada Lovelace',
    );
    expect(prize.kind).toBe('stars_prize');
    expect(prize.claimed).toBe(true);
    expect(prize.count).toBe(42);
    expect(prize.peers).toEqual([{ id: -1_000_000_000_020, name: 'Announcements' }]);

    const unclaimed = toServiceActionDto(
      serviceMessage({
        _: 'messageActionPrizeStars',
        unclaimed: true,
        stars: Long.fromNumber(200),
        transactionId: 'tx-3',
        boostPeer: { _: 'peerUser', userId: 2 },
        giveawayMsgId: 43,
      }),
      'Ada Lovelace',
    );
    expect(unclaimed.claimed).toBe(false);
    expect(unclaimed.peers).toEqual([{ id: 2, name: 'Bob' }]);
  });

  it('reads a sent star gift with its sticker document id', () => {
    const dto = toServiceActionDto(
      serviceMessage({
        _: 'messageActionStarGift',
        saved: true,
        nameHidden: true,
        refunded: false,
        converted: false,
        upgraded: true,
        gift: starGift(700),
        message: textWithEntities('For you'),
      }),
      'Ada Lovelace',
    );
    expect(dto.kind).toBe('star_gift_sent');
    expect(dto.giftTitle).toBe('Plush Bear');
    expect(dto.documentId).toBe('800');
    expect(dto.saved).toBe(true);
    expect(dto.nameHidden).toBe(true);
    expect(dto.upgraded).toBe(true);
    expect(dto.message).toEqual({ text: 'For you', entities: [] });
  });

  it('reads a prepaid upgrade payment as its own kind', () => {
    const dto = toServiceActionDto(
      serviceMessage({ _: 'messageActionStarGift', prepaidUpgrade: true, gift: starGift(701) }),
      'Ada Lovelace',
    );
    expect(dto.kind).toBe('star_gift_upgrade_paid');
    expect(dto.giftTitle).toBe('Plush Bear');
    expect(dto.documentId).toBe('801');
  });

  it('reads unique-gift actions from their flags', () => {
    const base = { gift: starGiftUnique(), saved: true, nameHidden: false, refunded: false, message: textWithEntities('Hi') };
    const cases: [Record<string, unknown>, string][] = [
      [{ upgrade: true }, 'star_gift_upgraded'],
      [{ craft: true }, 'star_gift_crafted'],
      [{ assigned: true }, 'star_gift_assigned'],
      [{ fromOffer: true }, 'star_gift_bought_offer'],
      [{}, 'star_gift_transferred'],
    ];
    for (const [flags, kind] of cases) {
      const dto = toServiceActionDto(serviceMessage({ _: 'messageActionStarGiftUnique', ...base, ...flags }), 'Ada Lovelace');
      expect(dto.kind).toBe(kind);
      expect(dto.giftTitle).toBe('Unique Plush');
      expect(dto.saved).toBe(true);
    }

    const resale = toServiceActionDto(
      serviceMessage({
        _: 'messageActionStarGiftUnique',
        ...base,
        resaleAmount: { _: 'starsAmount', amount: Long.fromNumber(1500) },
      }),
      'Ada Lovelace',
    );
    expect(resale.kind).toBe('star_gift_bought_resale');
    expect(resale.amount).toBe('1500');
    expect(resale.currency).toBe('XTR');
    expect(resale.stars).toBe('1500');

    const resaleTon = toServiceActionDto(
      serviceMessage({
        _: 'messageActionStarGiftUnique',
        ...base,
        resaleAmount: { _: 'starsTonAmount', amount: Long.fromNumber(2_500_000_000) },
      }),
      'Ada Lovelace',
    );
    expect(resaleTon.currency).toBe('TON');
    expect(resaleTon.stars).toBeNull();
  });

  it('reads purchase offers, declines and onchain offers', () => {
    const offer = toServiceActionDto(
      serviceMessage({
        _: 'messageActionStarGiftPurchaseOffer',
        gift: starGiftUnique(),
        price: { _: 'starsAmount', amount: Long.fromNumber(900) },
        expiresAt: 1_700_300_000,
      }),
      'Ada Lovelace',
    );
    expect(offer.kind).toBe('star_gift_purchase_offer');
    expect(offer.giftTitle).toBe('Unique Plush');
    expect(offer.status).toBe('pending');
    expect(offer.date).toBe(1_700_300_000_000);
    expect(offer.amount).toBe('900');

    const accepted = toServiceActionDto(
      serviceMessage({
        _: 'messageActionStarGiftPurchaseOffer',
        accepted: true,
        gift: starGiftUnique(),
        price: { _: 'starsTonAmount', amount: Long.fromNumber(3_000_000_000) },
        expiresAt: 1_700_300_000,
      }),
      'Ada Lovelace',
    );
    expect(accepted.status).toBe('accepted');
    expect(accepted.currency).toBe('TON');

    const declined = toServiceActionDto(
      serviceMessage({
        _: 'messageActionStarGiftPurchaseOfferDeclined',
        expired: true,
        gift: starGiftUnique(),
        price: { _: 'starsAmount', amount: Long.fromNumber(900) },
      }),
      'Ada Lovelace',
    );
    expect(declined.kind).toBe('star_gift_purchase_offer_declined');
    expect(declined.giftTitle).toBe('Unique Plush');
    expect(declined.expired).toBe(true);

    const onchain = toServiceActionDto(
      serviceMessage({
        _: 'messageActionStarGiftOnchainOffer',
        accepted: true,
        declined: false,
        expired: false,
        gift: starGiftUnique(),
        amount: Long.fromNumber(4_000_000_000),
        expiresAt: 1_700_400_000,
      }),
      'Ada Lovelace',
    );
    expect(onchain.kind).toBe('star_gift_onchain_offer');
    expect(onchain.amount).toBe('4000000000');
    expect(onchain.currency).toBe('TON');
    expect(onchain.accepted).toBe(true);
    expect(onchain.date).toBe(1_700_400_000_000);
  });
});

describe('toServiceActionDto: paid messages, todos and misc kinds', () => {
  it('reads paid-message price and refunds', () => {
    const paid = toServiceActionDto(serviceMessage({ _: 'messageActionPaidMessagesPrice', stars: Long.fromNumber(25) }), 'Ada');
    expect(paid.kind).toBe('messages_paid');
    expect(paid.stars).toBe('25');

    const refunded = toServiceActionDto(
      serviceMessage({ _: 'messageActionPaidMessagesRefunded', stars: Long.fromNumber(25), count: 2 }),
      'Ada',
    );
    expect(refunded.kind).toBe('messages_refunded');
    expect(refunded.count).toBe(2);
  });

  it('reads todo completions and appended tasks', () => {
    const done = toServiceActionDto(serviceMessage({ _: 'messageActionTodoCompletions', completed: [1, 2], incompleted: [3] }), 'Ada');
    expect(done.kind).toBe('todo_completions');
    expect(done.completedCount).toBe(2);
    expect(done.uncompletedCount).toBe(1);

    const appended = toServiceActionDto(
      serviceMessage({
        _: 'messageActionTodoAppendTasks',
        list: [
          { _: 'todoItem', id: 1, title: textWithEntities('First') },
          { _: 'todoItem', id: 2, title: textWithEntities('Second') },
        ],
      }),
      'Ada',
    );
    expect(appended.kind).toBe('todo_append_tasks');
    expect(appended.text).toBe('First, Second');
  });

  it('reads TON gifts, transfers and wallet requests', () => {
    const ton = toServiceActionDto(
      serviceMessage({
        _: 'messageActionGiftTon',
        currency: 'USD',
        amount: Long.fromNumber(100),
        cryptoCurrency: 'TON',
        cryptoAmount: Long.fromNumber(1_500_000_000),
      }),
      'Ada',
    );
    expect(ton.kind).toBe('ton_gift');
    expect(ton.amount).toBe('1500000000');
    expect(ton.currency).toBe('TON');

    const transfer = toServiceActionDto(
      serviceMessage({
        _: 'messageActionGramTransfer',
        amount: Long.fromNumber(2_000_000_000),
        peerAddress: 'EQabc',
        transactionId: 'tx',
        comment: 'Thanks',
        commentEncrypted: false,
      }),
      'Ada',
    );
    expect(transfer.kind).toBe('gram_transfer');
    expect(transfer.text).toBe('Thanks');

    const wallet = toServiceActionDto(
      serviceMessage({
        _: 'messageActionWalletTonConnectRequest',
        accepted: false,
        declined: true,
        sessionId: Long.fromNumber(1),
        expires: 1_700_500_000,
      }),
      'Ada',
    );
    expect(wallet.kind).toBe('wallet_ton_connect_request');
    expect(wallet.declined).toBe(true);
    expect(wallet.date).toBe(1_700_500_000_000);
  });

  it('reads a suggested birthday with a year', () => {
    const dto = toServiceActionDto(
      serviceMessage({ _: 'messageActionSuggestBirthday', birthday: { _: 'birthday', day: 5, month: 6, year: 1990 } }),
      'Ada',
    );
    expect(dto.date).toBe(Date.UTC(1990, 5, 5));
  });

  it('reads content-protection toggles and requests', () => {
    const toggle = toServiceActionDto(serviceMessage({ _: 'messageActionNoForwardsToggle', prevValue: false, newValue: true }), 'Ada');
    expect(toggle.kind).toBe('no_forwards_toggle');
    expect(toggle.previousValue).toBe(false);
    expect(toggle.newValue).toBe(true);

    const request = toServiceActionDto(
      serviceMessage({ _: 'messageActionNoForwardsRequest', expired: true, prevValue: true, newValue: false }),
      'Ada',
    );
    expect(request.kind).toBe('no_forwards_request');
    expect(request.expired).toBe(true);
  });

  it('reads poll answer appends and deletions, managed bots and bot invites', () => {
    const answer = { _: 'pollAnswer', text: textWithEntities('Yes'), option: new Uint8Array([1]) };
    const appended = toServiceActionDto(serviceMessage({ _: 'messageActionPollAppendAnswer', answer }), 'Ada');
    expect(appended.kind).toBe('poll_append_answer');
    expect(appended.text).toBe('Yes');

    const deleted = toServiceActionDto(serviceMessage({ _: 'messageActionPollDeleteAnswer', answer }), 'Ada');
    expect(deleted.kind).toBe('poll_delete_answer');

    const managed = toServiceActionDto(serviceMessage({ _: 'messageActionManagedBotCreated', botId: 77 }), 'Ada');
    expect(managed.kind).toBe('managed_bot_created');
    expect(managed.count).toBe(77);

    const invite = toServiceActionDto(serviceMessage({ _: 'messageActionBotInvite', inviterId: 2 }), 'Ada');
    expect(invite.kind).toBe('bot_invite');
    expect(invite.peers).toEqual([{ id: 2, name: 'Bob' }]);
  });

  it('reads suggested-post outcomes in every price shape', () => {
    const approved = toServiceActionDto(
      serviceMessage({
        _: 'messageActionSuggestedPostApproval',
        price: { _: 'starsAmount', amount: Long.fromNumber(300) },
        scheduleDate: 1_700_600_000,
      }),
      'Ada',
    );
    expect(approved.kind).toBe('suggested_post_approved');
    expect(approved.amount).toBe('300');
    expect(approved.date).toBe(1_700_600_000_000);

    const approvedFree = toServiceActionDto(serviceMessage({ _: 'messageActionSuggestedPostApproval' }), 'Ada');
    expect(approvedFree.amount).toBeNull();
    expect(approvedFree.date).toBeNull();

    const failed = toServiceActionDto(
      serviceMessage({
        _: 'messageActionSuggestedPostApproval',
        balanceTooLow: true,
        price: { _: 'starsTonAmount', amount: Long.fromNumber(1_000_000_000) },
      }),
      'Ada',
    );
    expect(failed.kind).toBe('suggested_post_approval_failed');
    expect(failed.currency).toBe('TON');

    const failedFree = toServiceActionDto(serviceMessage({ _: 'messageActionSuggestedPostApproval', balanceTooLow: true }), 'Ada');
    expect(failedFree.amount).toBeNull();

    const declined = toServiceActionDto(
      serviceMessage({ _: 'messageActionSuggestedPostApproval', rejected: true, rejectComment: 'No thanks' }),
      'Ada',
    );
    expect(declined.kind).toBe('suggested_post_declined');
    expect(declined.text).toBe('No thanks');

    const paid = toServiceActionDto(
      serviceMessage({ _: 'messageActionSuggestedPostSuccess', price: { _: 'starsAmount', amount: Long.fromNumber(300) } }),
      'Ada',
    );
    expect(paid.kind).toBe('suggested_post_paid');
    expect(paid.amount).toBe('300');

    const refunded = toServiceActionDto(serviceMessage({ _: 'messageActionSuggestedPostRefund', payerInitiated: true }), 'Ada');
    expect(refunded.kind).toBe('suggested_post_refunded');
    expect(refunded.reason).toBe('payment_refunded');

    const refundedDeleted = toServiceActionDto(serviceMessage({ _: 'messageActionSuggestedPostRefund' }), 'Ada');
    expect(refundedDeleted.reason).toBe('post_deleted');
  });

  it('reads community changes and creator changes', () => {
    const linked = toServiceActionDto(serviceMessage({ _: 'messageActionChangeCommunity', communityId: 20 }), 'Ada');
    expect(linked.kind).toBe('change_community');
    expect(linked.peers).toEqual([{ id: -1_000_000_000_020, name: 'Announcements' }]);

    const unlinked = toServiceActionDto(serviceMessage({ _: 'messageActionChangeCommunity' }), 'Ada');
    expect(unlinked.peers).toEqual([]);

    const pending = toServiceActionDto(serviceMessage({ _: 'messageActionNewCreatorPending', newCreatorId: 2 }), 'Ada');
    expect(pending.kind).toBe('new_creator_pending');
    expect(pending.peers).toEqual([{ id: 2, name: 'Bob' }]);

    const creator = toServiceActionDto(serviceMessage({ _: 'messageActionChangeCreator', newCreatorId: 3 }), 'Ada');
    expect(creator.kind).toBe('change_creator');
    expect(creator.peers).toEqual([{ id: 3, name: 'Cid' }]);
  });
});

describe('toServiceActionDto: raw-only constructors', () => {
  it('counts secure values in both directions', () => {
    const sent = toServiceActionDto(
      serviceMessage({
        _: 'messageActionSecureValuesSent',
        types: [{ _: 'secureValueTypePersonalDetails' }, { _: 'secureValueTypePassport' }],
      }),
      'Ada',
    );
    expect(sent.kind).toBe('secure_values_sent');
    expect(sent.count).toBe(2);
  });

  it('reads conference calls with every participant shape', () => {
    const dto = toServiceActionDto(
      serviceMessage({
        _: 'messageActionConferenceCall',
        callId: Long.fromNumber(3),
        otherParticipants: [
          { _: 'peerUser', userId: 2 },
          { _: 'peerChat', chatId: 30 },
          { _: 'peerChannel', channelId: 20 },
          { _: 'peerSomethingElse' },
        ],
      }),
      'Ada',
    );
    expect(dto.kind).toBe('conference_call');
    expect(dto.isVideo).toBe(false);
    expect(dto.duration).toBeNull();
    expect(dto.declined).toBeNull();
    expect(dto.peers).toEqual([
      { id: 2, name: 'Bob' },
      { id: 30, name: 'Old Group' },
      { id: -1_000_000_000_020, name: 'Announcements' },
      { id: 0, name: null },
    ]);
  });

  it('reads a suggested photo Telegram already dropped', () => {
    const dto = toServiceActionDto(
      serviceMessage({ _: 'messageActionSuggestProfilePhoto', photo: { _: 'photoEmpty', id: Long.fromNumber(1) } }),
      'Ada',
    );
    expect(dto.kind).toBe('photo_suggested');
    expect(dto.photoId).toBeNull();
  });

  it('reads proximity between non-user peers off the raw action', () => {
    const dto = toServiceActionDto(
      serviceMessage({
        _: 'messageActionGeoProximityReached',
        fromId: { _: 'peerChat', chatId: 30 },
        toId: { _: 'peerChannel', channelId: 20 },
        distance: 42,
      }),
      'Ada',
    );
    expect(dto.kind).toBe('geo_proximity');
    expect(dto.peers).toEqual([
      { id: 30, name: 'Old Group' },
      { id: -1_000_000_000_020, name: 'Announcements' },
    ]);
  });

  it('reads the gift variants mtcute cannot parse, off the raw action', () => {
    const theme = toServiceActionDto(
      serviceMessage({
        _: 'messageActionSetChatTheme',
        theme: { _: 'chatThemeUniqueGift', gift: { _: 'starGift', id: Long.fromNumber(1) }, themeSettings: [] },
      }),
      'Ada',
    );
    expect(theme.kind).toBe('theme_changed_unique');

    const gift = toServiceActionDto(serviceMessage({ _: 'messageActionStarGift', gift: { _: 'starGiftUnique' } }), 'Ada');
    expect(gift.kind).toBe('star_gift_sent');

    const unique = toServiceActionDto(
      serviceMessage({ _: 'messageActionStarGiftUnique', gift: { _: 'starGift', id: Long.fromNumber(1) } }),
      'Ada',
    );
    expect(unique.kind).toBe('star_gift_transferred');

    const offer = toServiceActionDto(
      serviceMessage({
        _: 'messageActionStarGiftPurchaseOffer',
        gift: { _: 'starGift', id: Long.fromNumber(1) },
        price: { _: 'starsTonAmount', amount: Long.fromNumber(5_000_000_000) },
        expiresAt: 1_700_700_000,
      }),
      'Ada',
    );
    expect(offer.kind).toBe('star_gift_purchase_offer');
    expect(offer.date).toBe(1_700_700_000_000);
    expect(offer.currency).toBe('TON');

    const declined = toServiceActionDto(
      serviceMessage({
        _: 'messageActionStarGiftPurchaseOfferDeclined',
        gift: { _: 'starGift', id: Long.fromNumber(1) },
        expired: false,
      }),
      'Ada',
    );
    expect(declined.kind).toBe('star_gift_purchase_offer_declined');
    expect(declined.expired).toBe(false);
  });

  it('keeps the unknown constructor name on an unsupported DTO', () => {
    const dto = toServiceActionDto(serviceMessage({ _: 'messageActionSomethingNew' } as Record<string, unknown>), 'Ada');
    expect(dto.kind).toBe('unsupported');
    expect(dto.text).toBe('messageActionSomethingNew');
  });

  it('answers unsupported for a message that is not a service message at all', () => {
    const plain = new Message(
      {
        _: 'message',
        id: 9,
        peerId: { _: 'peerUser', userId: 1 },
        fromId: { _: 'peerUser', userId: 1 },
        date: 1_700_000_100,
        message: 'hello',
        out: false,
      } as unknown as tl.RawMessage,
      index(),
    );
    const dto = toServiceActionDto(plain, 'Ada Lovelace');
    expect(dto.kind).toBe('unsupported');
  });
});

describe('toServiceActionDto: attached gift text entities', () => {
  it('maps every raw entity constructor and keeps its parameters', () => {
    const kinds = [
      'messageEntityBold',
      'messageEntityItalic',
      'messageEntityUnderline',
      'messageEntityStrikethrough',
      'messageEntitySpoiler',
      'messageEntityCode',
      'messageEntityBlockquote',
      'messageEntityUrl',
      'messageEntityEmail',
      'messageEntityPhoneNumber',
      'messageEntityMention',
      'messageEntityHashtag',
      'messageEntityCashtag',
      'messageEntityBotCommand',
      'messageEntityCustomEmoji',
      'messageEntityDate',
      'messageEntityBankCard',
      'messageEntityTonAddress',
      'messageEntitySubscript',
      'messageEntitySuperscript',
      'messageEntityMarked',
      'messageEntitySomethingNew',
    ];
    const entities = [
      ...kinds.map((_) => ({ _, offset: 0, length: 1 })),
      { _: 'messageEntityTextUrl', offset: 0, length: 1, url: 'https://example.com' },
      { _: 'messageEntityPre', offset: 0, length: 1, language: 'ts' },
      { _: 'messageEntityMentionName', offset: 0, length: 1, userId: 2 },
    ];
    const dto = toServiceActionDto(
      serviceMessage({
        _: 'messageActionGiftPremium',
        currency: 'USD',
        amount: Long.fromNumber(500),
        days: 90,
        message: { _: 'textWithEntities', text: 'x'.repeat(40), entities },
      }),
      'Ada',
    );
    expect(dto.message?.entities).toHaveLength(kinds.length + 3);
    expect(dto.message?.entities).toContainEqual({ offset: 0, length: 1, kind: 'text_link', url: 'https://example.com' });
    expect(dto.message?.entities).toContainEqual({ offset: 0, length: 1, kind: 'pre', language: 'ts' });
    expect(dto.message?.entities).toContainEqual({ offset: 0, length: 1, kind: 'text_mention', userId: 2 });
    expect(dto.message?.entities).toContainEqual({ offset: 0, length: 1, kind: 'unknown' });
    expect(dto.message?.entities).toContainEqual({ offset: 0, length: 1, kind: 'bold' });
  });

  it('tolerates attached text without entities', () => {
    const dto = toServiceActionDto(
      serviceMessage({
        _: 'messageActionGiftPremium',
        currency: 'USD',
        amount: Long.fromNumber(500),
        days: 90,
        message: { _: 'textWithEntities', text: 'Plain' },
      }),
      'Ada',
    );
    expect(dto.message).toEqual({ text: 'Plain', entities: [] });
  });

  it('words a blank-named peer through the index maps directly', () => {
    // PeersIndex.from drops empty constructors, so build the maps by hand to
    // reach the nameless branches of the ref resolvers.
    const users = new Map<number, tl.TypeUser>([
      [1, rawUsers[0]],
      [5, { _: 'userEmpty', id: 5 } as unknown as tl.TypeUser],
    ]);
    const chats = new Map<number, tl.TypeChat>([[40, { _: 'chatEmpty', id: 40 } as unknown as tl.TypeChat]]);
    const peers = new PeersIndex(users, chats);
    const added = {
      _: 'messageService',
      id: 8,
      peerId: { _: 'peerUser', userId: 1 },
      fromId: { _: 'peerUser', userId: 1 },
      date: 1_700_000_100,
      action: { _: 'messageActionChatAddUser', users: [5] },
    } as unknown as tl.RawMessageService;
    expect(toServiceActionDto(new Message(added, peers), null).peers).toEqual([{ id: 5, name: null }]);

    const migrated = {
      _: 'messageService',
      id: 9,
      peerId: { _: 'peerUser', userId: 1 },
      fromId: { _: 'peerUser', userId: 1 },
      date: 1_700_000_100,
      action: { _: 'messageActionChannelMigrateFrom', chatId: 40, title: 'Gone' },
    } as unknown as tl.RawMessageService;
    expect(toServiceActionDto(new Message(migrated, peers), null).peers).toEqual([{ id: 40, name: null }]);
  });
});

describe('serviceText fallback labels', () => {
  it('words member changes with resolved names', () => {
    expect(serviceText(serviceMessage({ _: 'messageActionChatAddUser', users: [2, 3] }), 'Ada Lovelace')).toBe(
      'Ada Lovelace added Bob, Cid',
    );
    expect(serviceText(serviceMessage({ _: 'messageActionPinMessage' }), 'Ada Lovelace')).toBe('Ada Lovelace pinned a message');
  });

  it('falls back to Someone for a nameless peer', () => {
    expect(serviceText(serviceMessage({ _: 'messageActionChatAddUser', users: [999] }), 'Ada Lovelace')).toBe('Ada Lovelace added Someone');
  });

  it('formats money in major units for the fallback', () => {
    expect(
      serviceText(serviceMessage({ _: 'messageActionPaymentSent', currency: 'USD', totalAmount: Long.fromNumber(1250) }), 'Ada Lovelace'),
    ).toBe('Payment sent: 12.5 USD');
  });
});
