import { Long, Message, PeersIndex } from '@mtcute/core';
import type { MessageMedia, tl } from '@mtcute/core';
import { describe, expect, it } from 'vitest';
import { toMessageDto } from '../../packages/backend-services/src/session/dto';
import { toNonFileMediaDto } from '../../packages/backend-services/src/session/dto-media';

/**
The non-file media mapping: geo points, contacts, dice, games, invoices,
to-do lists, paid media and carried stories cross as payload DTOs instead
of being dropped (the old behaviour this file replaces).
*/

const rawUser = {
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
} as unknown as tl.RawUser;

const rawPeer = {
  ...rawUser,
  id: 2,
  firstName: 'Bob',
  lastName: undefined,
  username: 'bob',
} as unknown as tl.RawUser;

function message(media: Record<string, unknown>): Message {
  const raw = {
    _: 'message',
    id: 7,
    peerId: { _: 'peerUser', userId: 1 },
    fromId: { _: 'peerUser', userId: 1 },
    date: 1_700_000_000,
    message: '',
    out: false,
    media,
  } as unknown as tl.RawMessage;
  return new Message(raw, PeersIndex.from({ users: [rawUser, rawPeer], chats: [] }));
}

const GEO = { _: 'geoPoint', lat: 51.5, long: -0.12, accessHash: Long.fromNumber(9) };

describe('toNonFileMediaDto via toMessageDto', () => {
  it('maps a location without an accuracy radius to a null radius', () => {
    const dto = toMessageDto(message({ _: 'messageMediaGeo', geo: GEO }));
    expect(dto.media?.kind).toBe('location');
    expect(dto.media?.location).toEqual({ latitude: 51.5, longitude: -0.12, radius: null });
  });

  it('maps a live location with heading, period and the expiry counted from the message date', () => {
    const dto = toMessageDto(message({ _: 'messageMediaGeoLive', geo: { ...GEO, accuracyRadius: 25 }, heading: 90, period: 3600 }));
    expect(dto.media?.kind).toBe('live_location');
    expect(dto.media?.liveLocation).toEqual({
      latitude: 51.5,
      longitude: -0.12,
      radius: 25,
      heading: 90,
      period: 3600,
      expiresAt: 1_700_000_000_000 + 3_600_000,
    });
  });

  it('maps a live location without a heading to a null heading', () => {
    const dto = toMessageDto(message({ _: 'messageMediaGeoLive', geo: GEO, period: 60 }));
    expect(dto.media?.liveLocation?.heading).toBeNull();
    expect(dto.media?.liveLocation?.radius).toBeNull();
  });

  it('maps a venue with its title, address and point', () => {
    const dto = toMessageDto(
      message({
        _: 'messageMediaVenue',
        geo: GEO,
        title: 'Café',
        address: '1 Main St',
        provider: 'gplaces',
        venueId: 'v1',
        venueType: 'cafe',
      }),
    );
    expect(dto.media?.kind).toBe('venue');
    expect(dto.media?.venue).toEqual({ title: 'Café', address: '1 Main St', latitude: 51.5, longitude: -0.12 });
  });

  it('maps a contact card without its user id', () => {
    const dto = toMessageDto(
      message({ _: 'messageMediaContact', phoneNumber: '+123', firstName: 'Ada', lastName: 'Lovelace', vcard: '', userId: 77 }),
    );
    expect(dto.media?.kind).toBe('contact');
    expect(dto.media?.contact).toEqual({ phoneNumber: '+123', firstName: 'Ada', lastName: 'Lovelace' });
  });

  it('maps a dice roll', () => {
    const dto = toMessageDto(message({ _: 'messageMediaDice', value: 4, emoticon: '🎲' }));
    expect(dto.media?.kind).toBe('dice');
    expect(dto.media?.dice).toEqual({ emoji: '🎲', value: 4 });
  });

  it('maps a game card', () => {
    const dto = toMessageDto(
      message({
        _: 'messageMediaGame',
        game: {
          _: 'game',
          id: Long.fromNumber(5),
          accessHash: Long.fromNumber(50),
          shortName: 'astro',
          title: 'Astro',
          description: 'Fly',
          photo: { _: 'photoEmpty', id: Long.fromNumber(1) },
        },
      }),
    );
    expect(dto.media?.kind).toBe('game');
    expect(dto.media?.game).toEqual({ title: 'Astro', description: 'Fly', shortName: 'astro' });
  });

  it('maps a test invoice with its amount as a decimal string', () => {
    const dto = toMessageDto(
      message({
        _: 'messageMediaInvoice',
        title: 'Book',
        description: 'A novel',
        currency: 'USD',
        totalAmount: Long.fromNumber(1250),
        test: true,
      }),
    );
    expect(dto.media?.kind).toBe('invoice');
    expect(dto.media?.invoice).toEqual({ title: 'Book', description: 'A novel', currency: 'USD', amount: '1250', test: true });
  });

  it('maps an invoice sent without the test flag as not a test', () => {
    const dto = toMessageDto(
      message({ _: 'messageMediaInvoice', title: 'Book', description: 'A novel', currency: 'USD', totalAmount: Long.fromNumber(1250) }),
    );
    expect(dto.media?.invoice?.test).toBe(false);
  });

  it('maps a to-do list with only the completed items marked', () => {
    const dto = toMessageDto(
      message({
        _: 'messageMediaToDo',
        todo: {
          _: 'todoList',
          title: { _: 'textWithEntities', text: 'Trip', entities: [] },
          list: [
            { _: 'todoItem', id: 1, title: { _: 'textWithEntities', text: 'Pack', entities: [] } },
            { _: 'todoItem', id: 2, title: { _: 'textWithEntities', text: 'Book', entities: [] } },
          ],
        },
        completions: [{ _: 'todoCompletion', id: 2, completedBy: { _: 'peerUser', userId: 1 }, date: 1_700_000_000 }],
      }),
    );
    expect(dto.media?.kind).toBe('todo');
    expect(dto.media?.todo).toEqual({
      title: 'Trip',
      items: [
        { id: 1, text: 'Pack', completed: false },
        { id: 2, text: 'Book', completed: true },
      ],
    });
  });

  it('maps paid media with its stars price', () => {
    const dto = toMessageDto(message({ _: 'messageMediaPaidMedia', starsAmount: Long.fromNumber(250), extendedMedia: [] }));
    expect(dto.media?.kind).toBe('paid');
    expect(dto.media?.paid).toEqual({ stars: '250', paid: true });
  });

  it('maps a carried story with its resolved peer', () => {
    const dto = toMessageDto(message({ _: 'messageMediaStory', viaMention: true, peer: { _: 'peerUser', userId: 2 }, id: 42 }));
    expect(dto.media?.kind).toBe('story');
    expect(dto.media?.story?.storyId).toBe(42);
    expect(dto.media?.story?.mention).toBe(true);
    expect(dto.media?.story?.peer).toMatchObject({ id: 2, title: 'Bob' });
  });

  it('maps a carried story without the mention flag as not a mention', () => {
    const dto = toMessageDto(message({ _: 'messageMediaStory', peer: { _: 'peerUser', userId: 2 }, id: 43 }));
    expect(dto.media?.story?.mention).toBe(false);
  });
});

describe('toNonFileMediaDto directly', () => {
  it('answers null for no media', () => {
    expect(toNonFileMediaDto(null, null)).toBeNull();
  });

  it('answers null for a media type it does not map (a giveaway post)', () => {
    const fake = { type: 'giveaway', raw: { _: 'messageMediaGiveaway' } } as unknown as MessageMedia;
    expect(toNonFileMediaDto(fake, null)).toBeNull();
  });

  it('leaves a live location expiry null when the caller has no message date', () => {
    const fake = {
      type: 'live_location',
      latitude: 1,
      longitude: 2,
      radius: 0,
      heading: null,
      period: 60,
    } as unknown as MessageMedia;
    expect(toNonFileMediaDto(fake, null)?.liveLocation).toEqual({
      latitude: 1,
      longitude: 2,
      radius: null,
      heading: null,
      period: 60,
      expiresAt: null,
    });
  });

  it('answers null for a carried story whose peer the index has not seen', () => {
    const fake = { type: 'story', peer: null, storyId: 42, isMention: false } as unknown as MessageMedia;
    expect(toNonFileMediaDto(fake, null)).toBeNull();
  });

  it('carries an unpaid paid-media price as not paid', () => {
    const fake = { type: 'paid', price: Long.fromNumber(10), isPaid: false } as unknown as MessageMedia;
    expect(toNonFileMediaDto(fake, null)?.paid).toEqual({ stars: '10', paid: false });
  });
});
