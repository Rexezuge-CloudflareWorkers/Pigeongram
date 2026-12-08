import { describe, expect, it } from 'vitest';
import { t } from '../../apps/web/src/i18n';
import { serviceActionLabel } from '../../apps/web/src/service-label';
import {
  formatServiceDuration,
  formatServiceMoney,
  formatServiceNumber,
  formatServicePeriod,
  formatServiceStars,
} from '../../apps/web/src/service-format';
import type { MessageServiceDto } from '../../apps/web/src/types';

/**
The localised service labels: every kind renders its catalogue sentence with
the resolved names, amounts and durations interpolated, and the formatting
helpers place money and periods the way the reader's locale expects.
*/

function dto(overrides: Partial<MessageServiceDto> = {}): MessageServiceDto {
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

function label(overrides: Partial<MessageServiceDto>, outgoing = false): string {
  return serviceActionLabel(t, dto(overrides), outgoing);
}

const money = { amount: '1250', currency: 'USD' };

describe('serviceActionLabel: chat lifecycle', () => {
  it('words creation, migration and membership', () => {
    expect(label({ kind: 'chat_created' })).toBe('Ada Lovelace Created The Group');
    expect(label({ kind: 'channel_created' })).toBe('Channel Created');
    expect(label({ kind: 'chat_migrate_to' })).toBe('Chat Migrated To A Supergroup');
    expect(label({ kind: 'channel_migrate_from', title: 'Club' })).toBe('Group Migrated From Club');
    expect(label({ kind: 'message_pinned' })).toBe('Ada Lovelace Pinned A Message');
    expect(label({ kind: 'history_cleared' })).toBe('Ada Lovelace Cleared The History');
    expect(label({ kind: 'game_score', score: 1200 })).toBe('Ada Lovelace Scored 1,200 Points');
    expect(label({ kind: 'game_score' })).toBe('Ada Lovelace Scored 0 Points');
    expect(label({ kind: 'contact_joined' })).toBe('Ada Lovelace Joined Telegram');
    expect(label({ kind: 'screenshot_taken' })).toBe('Ada Lovelace Took A Screenshot Of This Chat');
    expect(label({ kind: 'title_changed', title: 'New Name' })).toBe('Ada Lovelace Changed The Group Name To New Name');
    expect(label({ kind: 'photo_changed' })).toBe('Ada Lovelace Changed The Group Photo');
    expect(label({ kind: 'photo_deleted' })).toBe('Ada Lovelace Deleted The Group Photo');
    expect(label({ kind: 'photo_suggested' })).toBe('Ada Lovelace Suggested A Profile Photo');
    expect(label({ kind: 'user_left' })).toBe('Ada Lovelace Left The Group');
    expect(label({ kind: 'user_removed' })).toBe('Ada Lovelace Removed Bob');
    expect(label({ kind: 'user_joined_link' })).toBe('Ada Lovelace Joined Via An Invite Link From Bob');
    expect(label({ kind: 'user_joined_approved' })).toBe('Ada Lovelace Joined After Approval');
    expect(label({ kind: 'user_joined_community' })).toBe('Ada Lovelace Joined Via Bob');
  });

  it('says You for the account’s own action and Someone for a nameless actor', () => {
    expect(label({ kind: 'photo_changed' }, true)).toBe('You Changed The Group Photo');
    expect(label({ kind: 'photo_changed', actor: null })).toBe('Someone Changed The Group Photo');
    expect(label({ kind: 'photo_changed', actor: { id: 1, name: null } })).toBe('Someone Changed The Group Photo');
  });

  it('shortens long peer lists with a localised overflow', () => {
    const peers = (names: string[]) => names.map((name, index) => ({ id: index + 10, name }));
    expect(label({ kind: 'users_added', peers: peers(['A', 'B', 'C']) })).toBe('Ada Lovelace Added A, B, C');
    expect(label({ kind: 'users_added', peers: peers(['A', 'B', 'C', 'D']) })).toBe('Ada Lovelace Added A, B, C And 1 Other');
    expect(label({ kind: 'users_added', peers: peers(['A', 'B', 'C', 'D', 'E']) })).toBe('Ada Lovelace Added A, B, C And 2 Others');
    expect(label({ kind: 'users_added', peers: [{ id: 99, name: null }] })).toBe('Ada Lovelace Added Someone');
  });
});

describe('serviceActionLabel: calls', () => {
  it('words phone calls by kind, reason and duration', () => {
    expect(label({ kind: 'call', isVideo: true, duration: 65 })).toBe('Video Call For 1:05');
    expect(label({ kind: 'call', duration: 65 })).toBe('Voice Call For 1:05');
    expect(label({ kind: 'call' })).toBe('Voice Call');
    expect(label({ kind: 'call', duration: 0 })).toBe('Voice Call');
    expect(label({ kind: 'call', reason: 'phoneCallDiscardReasonMissed' })).toBe('Missed Voice Call');
    expect(label({ kind: 'call', isVideo: true, reason: 'phoneCallDiscardReasonEmpty' })).toBe('Missed Video Call');
    expect(label({ kind: 'call', reason: 'phoneCallDiscardReasonBusy' })).toBe('Voice Call — Busy');
    expect(label({ kind: 'call', reason: 'phoneCallDiscardReasonHangup', duration: 30 })).toBe('Voice Call For 0:30');
  });

  it('words group and conference calls', () => {
    expect(label({ kind: 'group_call_started' })).toBe('Ada Lovelace Started A Video Chat');
    expect(label({ kind: 'group_call_ended', duration: 95 })).toBe('Video Chat Ended After 1:35');
    expect(label({ kind: 'group_call_ended' })).toBe('Video Chat Ended');
    expect(label({ kind: 'group_call_scheduled' })).toContain('Video Chat Scheduled For');
    expect(label({ kind: 'group_call_scheduled', date: 1_700_200_000_000 })).toContain('2023');
    expect(label({ kind: 'group_call_invite' })).toBe('Ada Lovelace Invited Bob To A Video Chat');
    expect(label({ kind: 'conference_call', declined: true })).toBe('Missed Conference Call');
    expect(label({ kind: 'conference_call', duration: 30 })).toBe('Conference Call For 0:30');
    expect(label({ kind: 'conference_call' })).toBe('Conference Call');
  });
});

describe('serviceActionLabel: ttl, topics, themes and protection', () => {
  it('words TTL changes for channels and groups', () => {
    expect(label({ kind: 'ttl_changed', channel: true, period: 3600 })).toBe(
      'Messages In This Channel Will Be Automatically Deleted After 1 Hour',
    );
    expect(label({ kind: 'ttl_changed', channel: true })).toBe('Messages In This Channel Will No Longer Be Automatically Deleted');
    expect(label({ kind: 'ttl_changed', period: 86_400 })).toBe('Ada Lovelace Set Messages To Auto-Delete In 1 Day');
    expect(label({ kind: 'ttl_changed' })).toBe('Ada Lovelace Disabled The Auto-Delete Timer');
  });

  it('words topic actions in every sub-state', () => {
    expect(label({ kind: 'topic_created', title: 'News' })).toBe('Topic Created: News');
    expect(label({ kind: 'topic_edited', closed: true })).toBe('Topic Closed');
    expect(label({ kind: 'topic_edited', closed: false })).toBe('Topic Reopened');
    expect(label({ kind: 'topic_edited', hidden: true })).toBe('General Topic Hidden');
    expect(label({ kind: 'topic_edited', hidden: false })).toBe('General Topic Shown');
    expect(label({ kind: 'topic_edited', title: 'News' })).toBe('Topic Renamed To News');
    expect(label({ kind: 'topic_edited' })).toBe('Topic Edited');
    expect(label({ kind: 'custom', text: 'Did a thing' })).toBe('Did a thing');
    expect(label({ kind: 'custom' })).toBe('Unsupported Service Message');
  });

  it('words themes, wallpaper and content protection', () => {
    expect(label({ kind: 'theme_changed', text: '🎨' })).toBe('Ada Lovelace Changed The Chat Theme To 🎨');
    expect(label({ kind: 'theme_changed' })).toBe('Ada Lovelace Changed The Chat Theme');
    expect(label({ kind: 'theme_changed_unique', giftTitle: 'Theme Gift' })).toBe('Ada Lovelace Changed The Chat Theme To Theme Gift');
    expect(label({ kind: 'theme_changed_unique' })).toBe('Ada Lovelace Changed The Chat Theme');
    expect(label({ kind: 'wallpaper_changed' })).toBe('Ada Lovelace Changed The Wallpaper');
    expect(label({ kind: 'no_forwards_toggle', newValue: true })).toBe('Content Protection Enabled');
    expect(label({ kind: 'no_forwards_request', newValue: false })).toBe('Content Protection Disabled');
    expect(label({ kind: 'no_forwards_toggle' })).toBe('Content Protection Disabled');
  });
});

describe('serviceActionLabel: payments, premium and giveaways', () => {
  it('words payments with the formatted amount', () => {
    expect(label({ kind: 'payment_sent', ...money })).toBe('Payment Sent: 12.5 USD');
    expect(label({ kind: 'payment_received', ...money })).toBe('Payment Received: 12.5 USD');
    expect(label({ kind: 'payment_refunded', ...money })).toBe('Payment Refunded: 12.5 USD');
    expect(label({ kind: 'premium_gifted', days: 90 })).toBe('Premium Gifted For 90 Days');
    expect(label({ kind: 'premium_gifted', days: 1 })).toBe('Premium Gifted For 1 Day');
    expect(label({ kind: 'premium_gifted' })).toBe('Premium Gifted For 0 Days');
    expect(label({ kind: 'gift_code', unclaimed: true })).toBe('Premium Gift Code Received');
    expect(label({ kind: 'gift_code' })).toBe('Premium Gift Code Redeemed');
  });

  it('words giveaways, boosts and star prizes', () => {
    expect(label({ kind: 'giveaway_started' })).toBe('Giveaway Started');
    expect(label({ kind: 'giveaway_ended' })).toBe('Giveaway Ended');
    expect(label({ kind: 'giveaway_ended', winners: 1 })).toBe('Giveaway Ended: 1 Winner');
    expect(label({ kind: 'giveaway_ended', winners: 4 })).toBe('Giveaway Ended: 4 Winners');
    expect(label({ kind: 'boost_apply', count: 1 })).toBe('1 Boost Applied');
    expect(label({ kind: 'boost_apply', count: 3 })).toBe('3 Boosts Applied');
    expect(label({ kind: 'stars_gifted', stars: '50' })).toBe('50 Stars Gifted');
    expect(label({ kind: 'stars_prize', claimed: true, stars: '200' })).toBe('Giveaway Prize Claimed: 200 Stars');
    expect(label({ kind: 'stars_prize', stars: '200' })).toBe('Giveaway Prize: 200 Stars');
    expect(label({ kind: 'messages_paid', stars: '25' })).toBe('Paid Messages: 25 Stars');
    expect(label({ kind: 'messages_refunded', stars: '25' })).toBe('Paid Messages Refunded: 25 Stars');
    expect(label({ kind: 'no_paid_messages_token_used' })).toBe('Free Message Token Used');
  });
});

describe('serviceActionLabel: star gifts', () => {
  it('words sent and unique gift actions with and without titles', () => {
    expect(label({ kind: 'star_gift_sent', giftTitle: 'Plush Bear' })).toBe('Ada Lovelace Sent Plush Bear');
    expect(label({ kind: 'star_gift_sent' })).toBe('Ada Lovelace Sent A Gift');
    expect(label({ kind: 'star_gift_upgrade_paid' })).toBe('Gift Upgrade Paid');
    expect(label({ kind: 'star_gift_upgraded', giftTitle: 'Unique Plush' })).toBe('Gift Upgraded To Unique: Unique Plush');
    expect(label({ kind: 'star_gift_upgraded' })).toBe('Gift Upgraded To Unique');
    expect(label({ kind: 'star_gift_crafted', giftTitle: 'Unique Plush' })).toBe('Gift Crafted: Unique Plush');
    expect(label({ kind: 'star_gift_crafted' })).toBe('Gift Crafted');
    expect(label({ kind: 'star_gift_transferred', giftTitle: 'Unique Plush' })).toBe('Gift Transferred: Unique Plush');
    expect(label({ kind: 'star_gift_transferred' })).toBe('Gift Transferred');
    expect(label({ kind: 'star_gift_assigned', giftTitle: 'Unique Plush' })).toBe('Gift Assigned To Your Profile: Unique Plush');
    expect(label({ kind: 'star_gift_assigned' })).toBe('Gift Assigned To Your Profile');
    expect(label({ kind: 'star_gift_bought_resale', ...money })).toBe('Gift Bought From Resale: 12.5 USD');
    expect(label({ kind: 'star_gift_bought_offer' })).toBe('Gift Bought From An Offer');
  });

  it('words purchase offers in every state', () => {
    expect(label({ kind: 'star_gift_purchase_offer', status: 'accepted', ...money })).toBe('Gift Purchase Offer Accepted: 12.5 USD');
    expect(label({ kind: 'star_gift_purchase_offer', ...money })).toBe('Gift Purchase Offer: 12.5 USD');
    expect(label({ kind: 'star_gift_purchase_offer_declined', expired: true })).toBe('Gift Purchase Offer Expired');
    expect(label({ kind: 'star_gift_purchase_offer_declined' })).toBe('Gift Purchase Offer Declined');
    expect(label({ kind: 'star_gift_onchain_offer', accepted: true, ...money })).toBe('Onchain Gift Offer Accepted: 12.5 USD');
    expect(label({ kind: 'star_gift_onchain_offer' })).toBe('Onchain Gift Offer');
  });
});

describe('serviceActionLabel: bots, peers, todos and misc', () => {
  it('words bot, web-view and peer-sharing actions', () => {
    expect(label({ kind: 'bot_allowed', text: 'example.com' })).toBe('Bot Allowed Via example.com');
    expect(label({ kind: 'bot_allowed' })).toBe('Bot Allowed');
    expect(label({ kind: 'bot_invite' })).toBe('Bob Invited You To This Bot');
    expect(label({ kind: 'managed_bot_created' })).toBe('Managed Bot Created');
    expect(label({ kind: 'webview_sent', text: 'Opened' })).toBe('Web App Opened: Opened');
    expect(label({ kind: 'webview_received' })).toBe('Web App Data Sent: ');
    expect(label({ kind: 'peer_sent' })).toBe('1 Peer Shared With The Bot');
    expect(
      label({
        kind: 'peer_chosen',
        peers: [
          { id: 2, name: 'Bob' },
          { id: 3, name: 'Cid' },
        ],
      }),
    ).toBe('2 Peers Shared With The Bot');
  });

  it('words proximity, birthdays, todos and transfers', () => {
    expect(
      label({
        kind: 'geo_proximity',
        distance: 250,
        peers: [
          { id: 2, name: 'Bob' },
          { id: 3, name: 'Cid' },
        ],
      }),
    ).toBe('Bob Is Within 250 m Of Cid');
    expect(label({ kind: 'geo_proximity' })).toBe('Bob Is Within 0 m Of Someone');
    expect(label({ kind: 'suggest_birthday', date: Date.UTC(1990, 5, 5) })).toBe('Birthday Suggested: Jun 5');
    expect(label({ kind: 'suggest_birthday', month: 6, day: 5 })).toBe('Birthday Suggested: Jun 5');
    expect(label({ kind: 'suggest_birthday', month: 6 })).toBe('Birthday Suggested: ');
    expect(label({ kind: 'suggest_birthday' })).toBe('Birthday Suggested: ');
    expect(label({ kind: 'todo_completions', completedCount: 2, uncompletedCount: 1 })).toBe('Todo Updated: 2 Completed, 1 Pending');
    expect(label({ kind: 'todo_completions' })).toBe('Todo Updated: 0 Completed, 0 Pending');
    expect(label({ kind: 'todo_append_tasks', text: 'First, Second' })).toBe('Todo Items Added: First, Second');
    expect(label({ kind: 'todo_append_tasks' })).toBe('Todo Items Added: Bob');
    expect(label({ kind: 'ton_gift', ...money })).toBe('TON Gift Sent: 12.5 USD');
    expect(label({ kind: 'gram_transfer', ...money })).toBe('TON Transfer: 12.5 USD');
    expect(label({ kind: 'wallet_ton_connect_request', accepted: true })).toBe('Wallet Connected');
    expect(label({ kind: 'wallet_ton_connect_request', declined: true })).toBe('Wallet Connection Declined');
    expect(label({ kind: 'wallet_ton_connect_request' })).toBe('Wallet Connection Request');
    expect(label({ kind: 'poll_append_answer', text: 'Yes' })).toBe('Poll Answer Added: Yes');
    expect(label({ kind: 'poll_delete_answer' })).toBe('Poll Answer Removed: ');
  });

  it('words suggested posts, communities and creators', () => {
    expect(label({ kind: 'suggested_post_approved', date: 1_700_600_000_000, ...money })).toContain('Suggested Post Approved For');
    expect(label({ kind: 'suggested_post_approved', ...money })).toBe('Suggested Post Approved: 12.5 USD');
    expect(label({ kind: 'suggested_post_approved' })).toBe('Suggested Post Approved');
    expect(label({ kind: 'suggested_post_declined', text: 'No thanks' })).toBe('Suggested Post Declined: No thanks');
    expect(label({ kind: 'suggested_post_declined' })).toBe('Suggested Post Declined');
    expect(label({ kind: 'suggested_post_approval_failed' })).toBe('Suggested Post Approval Failed: Insufficient Funds');
    expect(label({ kind: 'suggested_post_paid', ...money })).toBe('Suggested Post Paid: 12.5 USD');
    expect(label({ kind: 'suggested_post_refunded', reason: 'post_deleted' })).toBe('Suggested Post Payment Refunded: Post Deleted');
    expect(label({ kind: 'suggested_post_refunded', reason: 'payment_refunded' })).toBe('Suggested Post Payment Refunded');
    expect(label({ kind: 'change_community' })).toBe('Community Linked: Bob');
    expect(label({ kind: 'change_community', peers: [] })).toBe('Community Unlinked');
    expect(label({ kind: 'new_creator_pending' })).toBe('New Creator Pending: Bob');
    expect(label({ kind: 'change_creator' })).toBe('Group Creator Changed To Bob');
    expect(label({ kind: 'secure_values_sent' })).toBe('Secure Values Sent');
    expect(label({ kind: 'secure_values_sent_me' })).toBe('Secure Values Received');
    expect(label({ kind: 'empty' })).toBe('Unsupported Service Message');
    expect(label({ kind: 'unsupported' })).toBe('Unsupported Service Message');
  });
});

describe('service formatting helpers', () => {
  it('formats periods in whole units', () => {
    expect(formatServicePeriod(t, 1)).toBe('1 Second');
    expect(formatServicePeriod(t, 45)).toBe('45 Seconds');
    expect(formatServicePeriod(t, 60)).toBe('1 Minute');
    expect(formatServicePeriod(t, 3600)).toBe('1 Hour');
    expect(formatServicePeriod(t, 86_400)).toBe('1 Day');
    expect(formatServicePeriod(t, 86_400 * 3)).toBe('3 Days');
    expect(formatServicePeriod(t, 604_800)).toBe('1 Week');
    expect(formatServicePeriod(t, 86_400 * 10)).toBe('1 Week 3 Days');
    expect(formatServicePeriod(t, 86_400 * 14)).toBe('2 Weeks');
    expect(formatServicePeriod(t, 2_678_400)).toBe('1 Month');
    expect(formatServicePeriod(t, 2_678_400 * 11)).toBe('11 Months');
    expect(formatServicePeriod(t, 31_536_000)).toBe('1 Year');
    expect(formatServicePeriod(t, 31_536_000 * 2)).toBe('2 Years');
  });

  it('formats durations as m:ss, clamped at zero', () => {
    expect(formatServiceDuration(0)).toBe('0:00');
    expect(formatServiceDuration(65)).toBe('1:05');
    expect(formatServiceDuration(3600)).toBe('60:00');
    expect(formatServiceDuration(-5)).toBe('0:00');
  });

  it('formats money from smallest units without floats', () => {
    expect(formatServiceMoney('1250', 'USD')).toBe('12.5 USD');
    expect(formatServiceMoney('1255', 'USD')).toBe('12.55 USD');
    expect(formatServiceMoney('1200', 'USD')).toBe('12 USD');
    expect(formatServiceMoney('5', 'USD')).toBe('0.05 USD');
    expect(formatServiceMoney('-1250', 'USD')).toBe('-12.5 USD');
    expect(formatServiceMoney('500', 'JPY')).toBe('500 JPY');
    expect(formatServiceMoney('500', 'jpy')).toBe('500 jpy');
    expect(formatServiceMoney('50', 'XTR')).toBe('50 XTR');
    expect(formatServiceMoney('1500000000', 'TON')).toBe('1.5 TON');
    expect(formatServiceMoney('1', 'TON')).toBe('0.000000001 TON');
    expect(formatServiceMoney('100', 'XXX')).toBe('1 XXX');
    expect(formatServiceMoney('1234567', 'JPY')).toBe('1,234,567 JPY');
    expect(formatServiceMoney('abc', 'USD')).toBe('0 USD');
    expect(formatServiceMoney(null, 'USD')).toBe('');
    expect(formatServiceMoney('100', null)).toBe('');
  });

  it('formats stars and grouped numbers', () => {
    expect(formatServiceStars('1234567')).toBe('1,234,567');
    expect(formatServiceStars(null)).toBe('');
    expect(formatServiceStars('not-a-number')).toBe('not-a-number');
    expect(formatServiceNumber(1_234_567)).toBe('1,234,567');
    expect(formatServiceNumber(0)).toBe('0');
  });
});
