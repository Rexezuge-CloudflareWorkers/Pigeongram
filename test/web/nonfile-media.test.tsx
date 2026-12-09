import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { MessageMedia } from '../../apps/web/src/components/Media';
import { NonFileMedia } from '../../apps/web/src/components/NonFileMedia';
import { previewOf } from '../../apps/web/src/format';
import { isDownloadable } from '../../apps/web/src/media-download';
import { mediaIcon } from '../../apps/web/src/media-icons';
import { messageBubbleLayout } from '../../apps/web/src/message-layout';
import type { ChatDto, MessageDto, MessageMediaDto } from '../../apps/web/src/types';

afterEach(cleanup);

function media(overrides: Partial<MessageMediaDto>): MessageMediaDto {
  return {
    kind: 'location',
    fileName: null,
    mime: null,
    size: null,
    width: null,
    height: null,
    duration: null,
    ...overrides,
  };
}

function message(mediaDto: MessageMediaDto): MessageDto {
  return {
    id: 10,
    chatId: 2,
    groupedId: null,
    senderId: 2,
    senderName: 'Bob',
    senderPhoto: null,
    outgoing: false,
    date: 1_700_000_000_000,
    pinned: false,
    editDate: null,
    text: '',
    entities: [],
    reactions: [],
    service: false,
    serviceAction: null,
    media: mediaDto,
    webPage: null,
    poll: null,
    rich: null,
    markup: null,
    replyKeyboard: null,
    reply: null,
    forward: null,
    views: null,
    comments: null,
  };
}

function renderCard(mediaDto: MessageMediaDto, link: string | null = null): HTMLElement {
  const { container } = render(<MessageMedia message={message(mediaDto)} media={mediaDto} onOpen={() => {}} link={link} />);
  return container;
}

const storyPeer: ChatDto = {
  id: 2,
  kind: 'user',
  title: 'Bob',
  username: 'bob',
  photo: null,
  canSendMessages: true,
  canDeleteMessages: false,
  canPinMessages: true,
  canLeave: false,
  canBlock: false,
  canSetAutoDelete: false,
  canEditProfile: false,
  presence: null,
};

describe('non-file media cards', () => {
  it('renders a location with its coordinates, radius and map link', () => {
    const container = renderCard(media({ location: { latitude: 51.5, longitude: -0.12, radius: 25 } }));
    expect(container.querySelector('[data-nonfile-media="location"]')).not.toBeNull();
    expect(container.textContent).toContain('51.5, -0.12');
    expect(container.textContent).toContain('Accuracy Radius 25 M');
    const link = container.querySelector('a[href*="openstreetmap.org"]');
    expect(link?.getAttribute('href')).toContain('mlat=51.5');
    expect(link?.textContent).toContain('Open Map');
  });

  it('renders a location without a radius without the accuracy line', () => {
    const container = renderCard(media({ location: { latitude: 51.5, longitude: -0.12, radius: null } }));
    expect(container.textContent).toContain('51.5, -0.12');
    expect(container.textContent).not.toContain('Accuracy Radius');
  });

  it('renders nothing for a location whose payload never arrived', () => {
    const container = renderCard(media({}));
    expect(container.querySelector('[data-nonfile-media="location"]')).toBeNull();
    expect(container.textContent).toBe('');
  });

  it('renders a live location with its expiry', () => {
    const container = renderCard(
      media({
        kind: 'live_location',
        liveLocation: { latitude: 1, longitude: 2, radius: null, heading: 90, period: 3600, expiresAt: 1_700_003_600_000 },
      }),
    );
    expect(container.querySelector('[data-nonfile-media="live_location"]')).not.toBeNull();
    expect(container.textContent).toContain('Live Location');
    expect(container.textContent).toContain('Live Until');
  });

  it('renders a live location without an expiry', () => {
    const container = renderCard(
      media({
        kind: 'live_location',
        liveLocation: { latitude: 1, longitude: 2, radius: null, heading: null, period: 60, expiresAt: null },
      }),
    );
    expect(container.textContent).toContain('Live Location');
    expect(container.textContent).not.toContain('Live Until');
  });

  it('renders a venue under its own title with its address', () => {
    const container = renderCard(
      media({ kind: 'venue', venue: { title: 'Café', address: '1 Main St', latitude: 51.5, longitude: -0.12 } }),
    );
    expect(container.textContent).toContain('Café');
    expect(container.textContent).toContain('1 Main St');
  });

  it('renders a contact under its name with its number', () => {
    const container = renderCard(media({ kind: 'contact', contact: { phoneNumber: '+123', firstName: 'Ada', lastName: 'Lovelace' } }));
    expect(container.textContent).toContain('Ada Lovelace');
    expect(container.textContent).toContain('+123');
  });

  it('falls back to the kind label for a contact with no name', () => {
    const container = renderCard(media({ kind: 'contact', contact: { phoneNumber: '+123', firstName: '', lastName: '' } }));
    expect(container.textContent).toContain('Contact');
    expect(container.textContent).toContain('+123');
  });

  it('renders a dice roll as its emoji and value', () => {
    const container = renderCard(media({ kind: 'dice', dice: { emoji: '🎲', value: 4 } }));
    expect(container.textContent).toContain('🎲');
    expect(container.textContent).toContain('4');
  });

  it('renders a game card with its Telegram link when it has one', () => {
    const container = renderCard(
      media({ kind: 'game', game: { title: 'Astro', description: 'Fly', shortName: 'astro' } }),
      'https://t.me/c/2/10',
    );
    expect(container.textContent).toContain('Astro');
    expect(container.textContent).toContain('Fly');
    expect(container.querySelector('a[href="https://t.me/c/2/10"]')?.textContent).toContain('Open In Telegram');
  });

  it('renders a game card without a link line when the message has none', () => {
    const container = renderCard(media({ kind: 'game', game: { title: 'Astro', description: 'Fly', shortName: 'astro' } }));
    expect(container.textContent).toContain('Astro');
    expect(container.textContent).not.toContain('Open In Telegram');
  });

  it('renders an invoice with its formatted amount and test badge', () => {
    const container = renderCard(
      media({ kind: 'invoice', invoice: { title: 'Book', description: 'A novel', currency: 'USD', amount: '1250', test: true } }),
    );
    expect(container.textContent).toContain('Book');
    expect(container.textContent).toContain('12.5 USD');
    expect(container.textContent).toContain('Test Invoice');
  });

  it('renders a real invoice without the test badge', () => {
    const container = renderCard(
      media({ kind: 'invoice', invoice: { title: 'Book', description: 'A novel', currency: 'USD', amount: '1200', test: false } }),
    );
    expect(container.textContent).toContain('12 USD');
    expect(container.textContent).not.toContain('Test Invoice');
  });

  it('renders a to-do list with completed items struck through', () => {
    const container = renderCard(
      media({
        kind: 'todo',
        todo: {
          title: 'Trip',
          items: [
            { id: 1, text: 'Pack', completed: false },
            { id: 2, text: 'Book', completed: true },
          ],
        },
      }),
    );
    expect(container.textContent).toContain('Trip');
    expect(container.textContent).toContain('Pack');
    expect(container.textContent).toContain('Book');
    expect(container.querySelector('.line-through')?.textContent).toBe('Book');
  });

  it('renders paid media with its stars price', () => {
    const container = renderCard(media({ kind: 'paid', paid: { stars: '250', paid: false } }));
    expect(container.textContent).toContain('Paid Media');
    expect(container.textContent).toContain('250 Stars');
  });

  it('renders a carried story under its peer with the mention line', () => {
    const container = renderCard(media({ kind: 'story', story: { peer: storyPeer, storyId: 42, mention: true } }), 'https://t.me/c/2/10');
    expect(container.textContent).toContain('Story');
    expect(container.textContent).toContain('Bob');
    expect(container.textContent).toContain('You Were Mentioned In This Story');
    expect(container.querySelector('a[href="https://t.me/c/2/10"]')?.textContent).toContain('Open In Telegram');
  });

  it('renders a carried story without the mention line', () => {
    const container = renderCard(media({ kind: 'story', story: { peer: storyPeer, storyId: 42, mention: false } }));
    expect(container.textContent).toContain('Bob');
    expect(container.textContent).not.toContain('Mentioned');
  });

  it('renders nothing for a kind that is not a card', () => {
    const { container } = render(<NonFileMedia media={media({ kind: 'photo' })} />);
    expect(container.textContent).toBe('');
  });
});

describe('non-file media previews and chrome', () => {
  it('previews every new kind by its label', () => {
    expect(previewOf('', media({ kind: 'location' }))).toBe('Location');
    expect(previewOf('', media({ kind: 'live_location' }))).toBe('Live Location');
    expect(previewOf('', media({ kind: 'venue' }))).toBe('Venue');
    expect(previewOf('', media({ kind: 'dice' }))).toBe('Dice');
    expect(previewOf('', media({ kind: 'game' }))).toBe('Game');
    expect(previewOf('', media({ kind: 'invoice' }))).toBe('Invoice');
    expect(previewOf('', media({ kind: 'todo' }))).toBe('To-Do List');
    expect(previewOf('', media({ kind: 'paid' }))).toBe('Paid Media');
    expect(previewOf('', media({ kind: 'story' }))).toBe('Story');
    expect(previewOf('', media({ kind: 'contact' }))).toBe('Contact');
  });

  it('gives the new kinds their chat-list glyphs', () => {
    expect(mediaIcon('location')).toBe('location');
    expect(mediaIcon('live_location')).toBe('location');
    expect(mediaIcon('venue')).toBe('location');
    expect(mediaIcon('contact')).toBe('person');
    expect(mediaIcon('dice')).toBe('emoji');
    expect(mediaIcon('game')).toBeNull();
    expect(mediaIcon('invoice')).toBe('document');
    expect(mediaIcon('todo')).toBe('check');
    expect(mediaIcon('paid')).toBe('star');
    expect(mediaIcon('story')).toBeNull();
  });

  it('never offers a download for a non-file kind, and still does for a photo', () => {
    const kinds: MessageMediaDto['kind'][] = [
      'location',
      'live_location',
      'venue',
      'contact',
      'dice',
      'game',
      'invoice',
      'todo',
      'paid',
      'story',
    ];
    for (const kind of kinds) expect(isDownloadable(message(media({ kind })))).toBe(false);
    expect(isDownloadable(message(media({ kind: 'photo' })))).toBe(true);
  });

  it('keeps a card inside its bubble and out of the unsupported hole', () => {
    const layout = messageBubbleLayout(message(media({ kind: 'dice', dice: { emoji: '🎲', value: 1 } })), {
      album: false,
      showSender: false,
      showQuote: false,
      hasAvatar: false,
      hasButtons: false,
    });
    expect(layout.bare).toBe(false);
    expect(layout.unsupported).toBe(false);
    expect(layout.emptyBody).toBe(false);
  });
});
