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
  return PeersIndex.from({ users: rawUsers, chats: [rawChannel] });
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
