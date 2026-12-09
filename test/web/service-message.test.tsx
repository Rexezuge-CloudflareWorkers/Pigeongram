import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MessageRow } from '../../apps/web/src/components/MessageRow';
import { ServiceMessageCard } from '../../apps/web/src/components/ServiceMessage';
import { previewOf } from '../../apps/web/src/format';
import type { ChatDto, MessageDto, MessageServiceDto } from '../../apps/web/src/types';

afterEach(cleanup);

const chat: ChatDto = {
  id: 2,
  kind: 'group',
  title: 'Group',
  username: null,
  photo: null,
  canSendMessages: true,
  canDeleteMessages: true,
  canPinMessages: true,
  canLeave: true,
  canBlock: false,
  canSetAutoDelete: false,
  canEditProfile: false,
  presence: null,
};

function serviceAction(overrides: Partial<MessageServiceDto> = {}): MessageServiceDto {
  return {
    kind: 'users_added',
    actor: { id: 1, name: 'Ada Lovelace' },
    peers: [
      { id: 2, name: 'Bob' },
      { id: 3, name: 'Cid' },
    ],
    title: null,
    text: null,
    period: null,
    duration: null,
    count: null,
    score: null,
    distance: null,
    date: null,
    day: null,
    month: null,
    amount: null,
    currency: null,
    stars: null,
    photoId: null,
    documentId: null,
    giftTitle: null,
    message: null,
    isVideo: false,
    channel: false,
    reason: null,
    status: null,
    closed: null,
    hidden: null,
    titleMissing: false,
    same: null,
    forBoth: null,
    expired: null,
    previousValue: null,
    newValue: null,
    accepted: null,
    declined: null,
    claimed: null,
    saved: false,
    nameHidden: false,
    refunded: false,
    converted: false,
    upgraded: false,
    unclaimed: false,
    days: null,
    winners: null,
    undistributed: null,
    completedCount: null,
    uncompletedCount: null,
    ...overrides,
  };
}

function serviceMessage(action: MessageServiceDto, overrides: Partial<MessageDto> = {}): MessageDto {
  return {
    id: 10,
    chatId: 2,
    groupedId: null,
    senderId: 1,
    senderName: 'Ada Lovelace',
    senderPhoto: null,
    outgoing: false,
    date: 1_700_000_000_000,
    pinned: false,
    editDate: null,
    // The engine's English fallback; the localised label must replace it.
    text: 'Ada Lovelace added Bob, Cid',
    serviceAction: action,
    entities: [],
    reactions: [],
    service: true,
    media: null,
    webPage: null,
    poll: null,
    markup: null,
    replyKeyboard: null,
    reply: null,
    forward: null,
    views: null,
    comments: null,
    ...overrides,
  };
}

function renderService(action: MessageServiceDto, overrides: Partial<MessageDto> = {}) {
  return render(<MessageRow group={[serviceMessage(action, overrides)]} chat={chat} original={null} onOpenMedia={vi.fn()} />);
}

describe('service message cards', () => {
  it('renders the localised label instead of the English fallback text', () => {
    const { container } = renderService(serviceAction());
    expect(screen.getByText('Ada Lovelace Added Bob, Cid')).not.toBeNull();
    expect(container.textContent).not.toContain('Ada Lovelace added Bob, Cid');
    expect(container.querySelector('[data-service-kind="users_added"]')).not.toBeNull();
  });

  it('says You for the account’s own action', () => {
    renderService(serviceAction({ kind: 'user_joined_approved', peers: [] }), { outgoing: true, text: 'You joined after approval' });
    expect(screen.getByText('You Joined After Approval')).not.toBeNull();
  });

  it('falls back to Someone for an unresolved peer', () => {
    renderService(serviceAction({ peers: [{ id: 99, name: null }] }));
    expect(screen.getByText('Ada Lovelace Added Someone')).not.toBeNull();
  });

  it('shows the new group photo through the file route', () => {
    const { container } = renderService(serviceAction({ kind: 'photo_changed', peers: [], photoId: '4242' }));
    const image = container.querySelector('img.service-media') as HTMLImageElement | null;
    expect(image).not.toBeNull();
    expect(image?.getAttribute('src')).toContain('/user/file?');
    expect(image?.getAttribute('src')).toContain('photoId=4242');
    expect(screen.getByText('Ada Lovelace Changed The Group Photo')).not.toBeNull();
  });

  it('shows a gift sticker through the file route by document id', () => {
    const { container } = renderService(serviceAction({ kind: 'star_gift_sent', peers: [], documentId: '800' }));
    const image = container.querySelector('img.service-media') as HTMLImageElement | null;
    expect(image?.getAttribute('src')).toContain('documentId=800');
  });

  it('prefers the photo over the document when an action names both', () => {
    const { container } = renderService(serviceAction({ kind: 'photo_changed', peers: [], photoId: '4242', documentId: '800' }));
    const image = container.querySelector('img.service-media') as HTMLImageElement | null;
    expect(image?.getAttribute('src')).toContain('photoId=4242');
  });

  it('hides media that fails to load and keeps the label', () => {
    const { container } = renderService(serviceAction({ kind: 'photo_changed', peers: [], photoId: '4242' }));
    const image = container.querySelector('img.service-media') as HTMLImageElement | null;
    fireEvent.error(image as HTMLImageElement);
    expect(container.querySelector('img.service-media')).toBeNull();
    expect(screen.getByText('Ada Lovelace Changed The Group Photo')).not.toBeNull();
  });

  it('renders nothing without a service action', () => {
    const { container } = render(<ServiceMessageCard message={serviceMessage(serviceAction(), { serviceAction: null })} />);
    expect(container.firstChild).toBeNull();
  });

  it('omits empty attached text', () => {
    const { container } = renderService(
      serviceAction({ kind: 'premium_gifted', peers: [], days: 90, message: { text: '', entities: [] } }),
    );
    expect(container.querySelector('.service-attached')).toBeNull();
  });

  it('renders a call with its duration', () => {
    renderService(serviceAction({ kind: 'call', peers: [], duration: 65 }));
    expect(screen.getByText('Voice Call For 1:05')).not.toBeNull();
  });

  it('renders attached gift text under the label', () => {
    renderService(
      serviceAction({
        kind: 'premium_gifted',
        peers: [],
        days: 90,
        amount: '500',
        currency: 'USD',
        message: { text: 'For you', entities: [] },
      }),
    );
    expect(screen.getByText('Premium Gifted For 90 Days')).not.toBeNull();
    expect(screen.getByText('For you')).not.toBeNull();
  });

  it('previews a service action localised in the chat list', () => {
    expect(previewOf('Ada Lovelace added Bob, Cid', null, null, serviceAction(), false)).toBe('Ada Lovelace Added Bob, Cid');
  });

  it('previews a payment formatted from smallest units', () => {
    const action = serviceAction({ kind: 'payment_sent', peers: [], amount: '1250', currency: 'USD' });
    expect(previewOf('', null, null, action, true)).toBe('Payment Sent: 12.5 USD');
  });
});
