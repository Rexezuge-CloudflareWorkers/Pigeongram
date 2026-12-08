import { Long, Message, PeersIndex } from '@mtcute/core';
import type { tl } from '@mtcute/core';
import { describe, expect, it } from 'vitest';
import { serviceFallbackText } from '../../packages/backend-services/src/session/service-fallback';
import { serviceText } from '../../packages/backend-services/src/session/service-text';
import type { MessageServiceDto } from '../../packages/backend-services/src/types';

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
  return PeersIndex.from({ users: [rawUser], chats: [rawChannel] });
}

function serviceMessage(action: Record<string, unknown>, overrides: Record<string, unknown> = {}): Message {
  const raw = {
    _: 'messageService',
    id: 8,
    peerId: { _: 'peerUser', userId: 1 },
    fromId: { _: 'peerUser', userId: 1 },
    date: 1_700_000_100,
    out: false,
    action,
    ...overrides,
  } as unknown as tl.RawMessageService;
  return new Message(raw, index());
}

function ttlMessage(period: number, overrides: Record<string, unknown> = {}): Message {
  return serviceMessage({ _: 'messageActionSetMessagesTTL', period }, overrides);
}

describe('serviceText', () => {
  it('words an outgoing auto-delete change as the account’s own', () => {
    expect(serviceText(ttlMessage(2_678_400, { out: true }), 'Ada Lovelace')).toBe('You set messages to auto-delete in 1 month');
  });

  it('names the sender of an incoming change', () => {
    expect(serviceText(ttlMessage(604_800), 'Ada Lovelace')).toBe('Ada Lovelace set messages to auto-delete in 1 week');
  });

  it('falls back to Someone when the sender hides their name', () => {
    expect(serviceText(ttlMessage(86_400), null)).toBe('Someone set messages to auto-delete in 1 day');
  });

  it('renders a disabled timer', () => {
    expect(serviceText(ttlMessage(0, { out: true }), 'Ada Lovelace')).toBe('You disabled the auto-delete timer');
    expect(serviceText(ttlMessage(0), 'Ada Lovelace')).toBe('Ada Lovelace disabled the auto-delete timer');
  });

  it('uses the channel wording', () => {
    const channel = { peerId: { _: 'peerChannel', channelId: 20 }, fromId: null };
    expect(serviceText(ttlMessage(2_678_400, channel), null)).toBe('Messages in this channel will be automatically deleted after 1 month');
    expect(serviceText(ttlMessage(0, channel), null)).toBe('Messages in this channel will no longer be automatically deleted');
  });

  it('formats TTL units the way Telegram does', () => {
    const cases: [number, string][] = [
      [1, '1 second'],
      [60, '1 minute'],
      [3600, '1 hour'],
      [86_400, '1 day'],
      [86_400 * 3, '3 days'],
      [604_800, '1 week'],
      [1_209_600, '2 weeks'],
      [86_400 * 10, '1 week 3 days'],
      [2_678_400, '1 month'],
      [2_678_400 * 11, '11 months'],
      [31_536_000, '1 year'],
      [31_536_000 * 2, '2 years'],
    ];
    for (const [period, label] of cases) {
      expect(serviceText(ttlMessage(period, { out: true }), null)).toBe(`You set messages to auto-delete in ${label}`);
    }
  });

  it('labels other service actions and leaves regular messages without service text', () => {
    expect(serviceText(serviceMessage({ _: 'messageActionPinMessage' }), 'Ada Lovelace')).toBe('Ada Lovelace pinned a message');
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
    expect(serviceText(plain, 'Ada Lovelace')).toBe('');
  });
});

function dto(overrides: Partial<MessageServiceDto>): MessageServiceDto {
  return {
    kind: 'users_added',
    actor: { id: 1, name: 'Ada Lovelace' },
    peers: [{ id: 2, name: 'Bob' }],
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

function fallback(
  overrides: Partial<MessageServiceDto>,
  options: { outgoing?: boolean; sender?: string | null; chatType?: string; chatKind?: string } = {},
): string {
  const message = {
    isOutgoing: options.outgoing ?? false,
    chat: { type: options.chatKind ?? 'chat', chatType: options.chatType ?? 'group' },
  } as unknown as Message;
  return serviceFallbackText(dto(overrides), message, options.sender === undefined ? 'Ada Lovelace' : options.sender);
}

const money = { amount: '1250', currency: 'USD' };

describe('serviceFallbackText', () => {
  it('words chat lifecycle actions', () => {
    expect(fallback({ kind: 'chat_created', title: 'Club' })).toBe('Ada Lovelace created the group: Club');
    expect(fallback({ kind: 'chat_created' })).toBe('Ada Lovelace created the group');
    expect(fallback({ kind: 'channel_created', title: 'News' })).toBe('Channel created: News');
    expect(fallback({ kind: 'channel_created' })).toBe('Channel created');
    expect(fallback({ kind: 'chat_migrate_to' })).toBe('Chat migrated to a supergroup');
    expect(fallback({ kind: 'channel_migrate_from', title: 'Club' })).toBe('Group migrated from Club');
    expect(fallback({ kind: 'channel_migrate_from' })).toBe('Group migrated from a chat');
    expect(fallback({ kind: 'history_cleared' })).toBe('Ada Lovelace cleared the history');
    expect(fallback({ kind: 'game_score', score: 42 })).toBe('Ada Lovelace scored 42 points');
    expect(fallback({ kind: 'game_score' })).toBe('Ada Lovelace scored 0 points');
    expect(fallback({ kind: 'contact_joined' })).toBe('Ada Lovelace joined Telegram');
    expect(fallback({ kind: 'screenshot_taken' })).toBe('Ada Lovelace took a screenshot of this chat');
    expect(fallback({ kind: 'title_changed', title: 'New Name' })).toBe('Ada Lovelace changed the group name to New Name');
    expect(fallback({ kind: 'photo_changed' })).toBe('Ada Lovelace changed the group photo');
    expect(fallback({ kind: 'photo_deleted' })).toBe('Ada Lovelace deleted the group photo');
    expect(fallback({ kind: 'photo_suggested' })).toBe('Ada Lovelace suggested a profile photo');
  });

  it('words membership actions, shortening long peer lists', () => {
    expect(fallback({ kind: 'user_left' })).toBe('Ada Lovelace left the group');
    expect(fallback({ kind: 'user_removed' })).toBe('Ada Lovelace removed Bob');
    expect(fallback({ kind: 'user_joined_link' })).toBe('Ada Lovelace joined via an invite link from Bob');
    expect(fallback({ kind: 'user_joined_approved' })).toBe('Ada Lovelace joined after approval');
    expect(fallback({ kind: 'user_joined_community' })).toBe('Ada Lovelace joined via Bob');
    expect(fallback({ kind: 'users_added', peers: [{ id: 9, name: null }] })).toBe('Ada Lovelace added Someone');
    const many = ['A', 'B', 'C', 'D', 'E'].map((name, index) => ({ id: index + 10, name }));
    expect(fallback({ kind: 'users_added', peers: many })).toBe('Ada Lovelace added A, B, C and 2 others');
    expect(fallback({ kind: 'users_added', peers: many.slice(0, 3) })).toBe('Ada Lovelace added A, B, C');
    expect(fallback({ kind: 'user_removed', peers: [] })).toBe('Ada Lovelace removed Someone');
    expect(fallback({ kind: 'users_added' }, { outgoing: true })).toBe('You added Bob');
    expect(fallback({ kind: 'users_added' }, { sender: null })).toBe('Someone added Bob');
  });

  it('formats money in major units across currencies', () => {
    expect(fallback({ kind: 'payment_received', ...money })).toBe('Payment received: 12.5 USD');
    expect(fallback({ kind: 'payment_sent', ...money })).toBe('Payment sent: 12.5 USD');
    expect(fallback({ kind: 'payment_refunded', ...money })).toBe('Payment refunded: 12.5 USD');
    expect(fallback({ kind: 'payment_sent', amount: '500', currency: 'JPY' })).toBe('Payment sent: 500 JPY');
    expect(fallback({ kind: 'payment_sent', amount: '-1250', currency: 'USD' })).toBe('Payment sent: -12.5 USD');
    expect(fallback({ kind: 'payment_sent', amount: '1200', currency: 'USD' })).toBe('Payment sent: 12 USD');
    expect(fallback({ kind: 'payment_sent', amount: '1500000000', currency: 'TON' })).toBe('Payment sent: 1.5 TON');
    expect(fallback({ kind: 'payment_sent', amount: '100', currency: 'XXX' })).toBe('Payment sent: 1 XXX');
    expect(fallback({ kind: 'payment_sent', amount: 'abc', currency: 'USD' })).toBe('Payment sent: 0 USD');
    expect(fallback({ kind: 'payment_sent' })).toBe('Payment sent: ');
    expect(fallback({ kind: 'payment_sent', amount: '100' })).toBe('Payment sent: ');
  });

  it('words calls and group calls', () => {
    expect(fallback({ kind: 'call', isVideo: true, duration: 65 })).toBe('Video call (1:05)');
    expect(fallback({ kind: 'call', duration: 600 })).toBe('Voice call (10:00)');
    expect(fallback({ kind: 'call', duration: 0 })).toBe('Voice call');
    expect(fallback({ kind: 'call' })).toBe('Voice call');
    expect(fallback({ kind: 'call', duration: -5 })).toBe('Voice call (0:00)');
    expect(fallback({ kind: 'group_call_started' })).toBe('Ada Lovelace started a video chat');
    expect(fallback({ kind: 'group_call_ended', duration: 95 })).toBe('Video chat ended (1:35)');
    expect(fallback({ kind: 'group_call_ended' })).toBe('Video chat ended');
    expect(fallback({ kind: 'group_call_scheduled' })).toBe('Video chat scheduled');
    expect(fallback({ kind: 'group_call_invite' })).toBe('Ada Lovelace invited Bob to a video chat');
    expect(fallback({ kind: 'conference_call', duration: 30 })).toBe('Conference call (0:30)');
    expect(fallback({ kind: 'conference_call' })).toBe('Conference call');
  });

  it('words bot, proximity and theme actions', () => {
    expect(fallback({ kind: 'bot_allowed', text: 'example.com' })).toBe('Bot allowed via example.com');
    expect(fallback({ kind: 'bot_allowed' })).toBe('Bot allowed');
    expect(fallback({ kind: 'bot_invite' })).toBe('Bob invited you to this bot');
    expect(fallback({ kind: 'managed_bot_created' })).toBe('Managed bot created');
    expect(
      fallback({
        kind: 'geo_proximity',
        distance: 250,
        peers: [
          { id: 2, name: 'Bob' },
          { id: 3, name: 'Cid' },
        ],
      }),
    ).toBe('Bob is within 250 m of Cid');
    expect(fallback({ kind: 'geo_proximity' })).toBe('Bob is within 0 m of Someone');
    expect(fallback({ kind: 'theme_changed' })).toBe('Ada Lovelace changed the chat theme');
    expect(fallback({ kind: 'theme_changed_unique' })).toBe('Ada Lovelace changed the chat theme');
    expect(fallback({ kind: 'wallpaper_changed' })).toBe('Ada Lovelace changed the wallpaper');
    expect(fallback({ kind: 'webview_sent', text: 'Opened' })).toBe('Web app opened: Opened');
    expect(fallback({ kind: 'webview_received' })).toBe('Web app data sent: ');
  });

  it('words topic actions in every sub-state', () => {
    expect(fallback({ kind: 'topic_created', title: 'News' })).toBe('Topic created: News');
    expect(fallback({ kind: 'topic_created' })).toBe('Topic created: ');
    expect(fallback({ kind: 'topic_edited', closed: true })).toBe('Topic closed');
    expect(fallback({ kind: 'topic_edited', closed: false })).toBe('Topic reopened');
    expect(fallback({ kind: 'topic_edited', hidden: true })).toBe('General topic hidden');
    expect(fallback({ kind: 'topic_edited', hidden: false })).toBe('General topic shown');
    expect(fallback({ kind: 'topic_edited', title: 'News' })).toBe('Topic renamed to News');
    expect(fallback({ kind: 'topic_edited' })).toBe('Topic edited');
    expect(fallback({ kind: 'custom', text: 'Did a thing' })).toBe('Did a thing');
    expect(fallback({ kind: 'custom' })).toBe('Service message');
  });

  it('words premium, giveaway and boost actions', () => {
    expect(fallback({ kind: 'premium_gifted', days: 90, ...money })).toBe('Premium gifted for 90 days: 12.5 USD');
    expect(fallback({ kind: 'premium_gifted', ...money })).toBe('Premium gifted for 0 days: 12.5 USD');
    expect(fallback({ kind: 'peer_sent' })).toBe('1 peer shared with the bot');
    expect(
      fallback({
        kind: 'peer_chosen',
        peers: [
          { id: 2, name: 'Bob' },
          { id: 3, name: 'Cid' },
        ],
      }),
    ).toBe('2 peers shared with the bot');
    expect(fallback({ kind: 'gift_code', unclaimed: true })).toBe('Premium gift code received');
    expect(fallback({ kind: 'gift_code' })).toBe('Premium gift code redeemed');
    expect(fallback({ kind: 'giveaway_started' })).toBe('Giveaway started');
    expect(fallback({ kind: 'giveaway_ended', winners: 4 })).toBe('Giveaway ended: 4 winners');
    expect(fallback({ kind: 'giveaway_ended' })).toBe('Giveaway ended: 0 winners');
    expect(fallback({ kind: 'boost_apply', count: 3 })).toBe('3 boosts applied');
    expect(fallback({ kind: 'boost_apply' })).toBe('0 boosts applied');
    expect(fallback({ kind: 'stars_gifted', stars: '50' })).toBe('50 stars gifted');
    expect(fallback({ kind: 'stars_gifted' })).toContain('gifted');
    expect(fallback({ kind: 'stars_prize', claimed: true, stars: '200' })).toBe('Giveaway prize claimed: 200 stars');
    expect(fallback({ kind: 'stars_prize', stars: '200' })).toBe('Giveaway prize: 200 stars');
  });

  it('words star-gift actions', () => {
    expect(fallback({ kind: 'star_gift_sent', giftTitle: 'Plush Bear' })).toBe('Ada Lovelace sent Plush Bear');
    expect(fallback({ kind: 'star_gift_sent' })).toBe('Ada Lovelace sent a gift');
    expect(fallback({ kind: 'star_gift_upgrade_paid' })).toBe('Gift upgrade paid');
    expect(fallback({ kind: 'star_gift_upgraded', giftTitle: 'Unique Plush' })).toBe('Gift upgraded: Unique Plush');
    expect(fallback({ kind: 'star_gift_upgraded' })).toBe('Gift upgraded');
    expect(fallback({ kind: 'star_gift_crafted', giftTitle: 'Unique Plush' })).toBe('Gift crafted: Unique Plush');
    expect(fallback({ kind: 'star_gift_crafted' })).toBe('Gift crafted');
    expect(fallback({ kind: 'star_gift_transferred', giftTitle: 'Unique Plush' })).toBe('Gift transferred: Unique Plush');
    expect(fallback({ kind: 'star_gift_transferred' })).toBe('Gift transferred');
    expect(fallback({ kind: 'star_gift_assigned' })).toBe('Gift assigned to your profile');
    expect(fallback({ kind: 'star_gift_bought_resale', ...money })).toBe('Gift bought from resale: 12.5 USD');
    expect(fallback({ kind: 'star_gift_bought_offer' })).toBe('Gift bought from an offer');
    expect(fallback({ kind: 'star_gift_purchase_offer', status: 'accepted', ...money })).toBe('Gift purchase offer accepted: 12.5 USD');
    expect(fallback({ kind: 'star_gift_purchase_offer', ...money })).toBe('Gift purchase offer: 12.5 USD');
    expect(fallback({ kind: 'star_gift_purchase_offer_declined', expired: true })).toBe('Gift purchase offer expired');
    expect(fallback({ kind: 'star_gift_purchase_offer_declined' })).toBe('Gift purchase offer declined');
    expect(fallback({ kind: 'star_gift_onchain_offer', accepted: true })).toBe('Onchain gift offer accepted');
    expect(fallback({ kind: 'star_gift_onchain_offer' })).toBe('Onchain gift offer');
  });

  it('words paid messages, todos and transfers', () => {
    expect(fallback({ kind: 'messages_paid', stars: '25' })).toBe('Paid messages: 25 stars');
    expect(fallback({ kind: 'messages_refunded', stars: '25' })).toBe('Paid messages refunded: 25 stars');
    expect(fallback({ kind: 'no_paid_messages_token_used' })).toBe('Free message token used');
    expect(fallback({ kind: 'todo_completions', completedCount: 2 })).toBe('Todo updated: 2 completed');
    expect(fallback({ kind: 'todo_completions' })).toBe('Todo updated: 0 completed');
    expect(fallback({ kind: 'todo_append_tasks', text: 'First, Second' })).toBe('Todo items added: First, Second');
    expect(fallback({ kind: 'ton_gift', ...money })).toBe('TON gift sent: 12.5 USD');
    expect(fallback({ kind: 'gram_transfer', ...money })).toBe('TON transfer: 12.5 USD');
    expect(fallback({ kind: 'wallet_ton_connect_request', accepted: true })).toBe('Wallet connected');
    expect(fallback({ kind: 'wallet_ton_connect_request' })).toBe('Wallet connection request');
    expect(fallback({ kind: 'suggest_birthday' })).toBe('Birthday suggested');
    expect(fallback({ kind: 'no_forwards_toggle', newValue: true })).toBe('Content protection enabled');
    expect(fallback({ kind: 'no_forwards_request' })).toBe('Content protection disabled');
    expect(fallback({ kind: 'poll_append_answer', text: 'Yes' })).toBe('Poll answer added: Yes');
    expect(fallback({ kind: 'poll_delete_answer' })).toBe('Poll answer removed: ');
  });

  it('words suggested posts, communities and creators', () => {
    expect(fallback({ kind: 'suggested_post_approved', ...money })).toBe('Suggested post approved: 12.5 USD');
    expect(fallback({ kind: 'suggested_post_approved', amount: '100' })).toBe('Suggested post approved');
    expect(fallback({ kind: 'suggested_post_approved' })).toBe('Suggested post approved');
    expect(fallback({ kind: 'suggested_post_declined', text: 'No thanks' })).toBe('Suggested post declined: No thanks');
    expect(fallback({ kind: 'suggested_post_declined' })).toBe('Suggested post declined');
    expect(fallback({ kind: 'suggested_post_approval_failed' })).toBe('Suggested post approval failed: insufficient funds');
    expect(fallback({ kind: 'suggested_post_paid', ...money })).toBe('Suggested post paid: 12.5 USD');
    expect(fallback({ kind: 'suggested_post_refunded', reason: 'post_deleted' })).toBe('Suggested post payment refunded: post deleted');
    expect(fallback({ kind: 'suggested_post_refunded', reason: 'payment_refunded' })).toBe('Suggested post payment refunded');
    expect(fallback({ kind: 'change_community' })).toBe('Community linked: Bob');
    expect(fallback({ kind: 'change_community', peers: [] })).toBe('Community unlinked');
    expect(fallback({ kind: 'new_creator_pending' })).toBe('New creator pending: Bob');
    expect(fallback({ kind: 'change_creator' })).toBe('Group creator changed to Bob');
    expect(fallback({ kind: 'secure_values_sent' })).toBe('Secure values sent');
    expect(fallback({ kind: 'secure_values_sent_me' })).toBe('Secure values received');
    expect(fallback({ kind: 'empty' })).toBe('Service message');
    expect(fallback({ kind: 'unsupported' })).toBe('Service message');
  });

  it('words TTL changes for channels, monoforums and plain chats', () => {
    expect(fallback({ kind: 'ttl_changed', period: 45 }, { chatType: 'channel' })).toBe(
      'Messages in this channel will be automatically deleted after 45 seconds',
    );
    expect(fallback({ kind: 'ttl_changed', period: 691_200 }, { chatType: 'monoforum' })).toBe(
      'Messages in this channel will be automatically deleted after 1 week 1 day',
    );
    expect(fallback({ kind: 'ttl_changed', period: 90 })).toBe('Ada Lovelace set messages to auto-delete in 1 minute');
    expect(fallback({ kind: 'ttl_changed', period: 31_536_000 })).toBe('Ada Lovelace set messages to auto-delete in 1 year');
    expect(fallback({ kind: 'ttl_changed' })).toBe('Ada Lovelace disabled the auto-delete timer');
    // A chat shape mtcute does not call a channel chat gets the group wording.
    expect(fallback({ kind: 'ttl_changed', period: 60 }, { chatKind: 'user' })).toBe(
      'Ada Lovelace set messages to auto-delete in 1 minute',
    );
  });
});
