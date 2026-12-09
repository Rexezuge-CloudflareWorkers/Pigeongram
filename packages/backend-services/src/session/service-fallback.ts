import type { Message } from '@mtcute/core';
import type { MessageServiceDto } from '../types';

/**
Words the English fallback label for a service action, from its DTO.

The SPA renders the DTO localised; this sentence is what push snippets and
older cache paints show, so it stays plain English in the engine (the same
exemption the auto-delete label always lived under). The auto-delete
wording is byte-identical to what the bridge said before the structured
DTO existed, including Telegram Desktop's TTL units.
*/

export function serviceFallbackText(action: MessageServiceDto, message: Message, senderName: string | null): string {
  const actor = message.isOutgoing ? 'You' : (senderName ?? 'Someone');
  const peer = (index: number): string => action.peers[index]?.name ?? 'Someone';
  const names = action.peers.map((entry) => entry.name ?? 'Someone');
  const list = names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} others` : names.join(', ');
  const money = formatMoney(action.amount, action.currency);
  const stars = action.stars === null ? '' : `${action.stars} stars`;
  // eslint-disable-next-line sonarjs/max-switch-cases -- one exhaustive arm per Telegram action kind; splitting would scatter a single protocol mapping across functions.
  switch (action.kind) {
    case 'ttl_changed': {
      if (isChannelChat(message)) {
        return action.period !== null && action.period > 0
          ? `Messages in this channel will be automatically deleted after ${formatTtl(action.period)}`
          : 'Messages in this channel will no longer be automatically deleted';
      }
      return action.period !== null && action.period > 0
        ? `${actor} set messages to auto-delete in ${formatTtl(action.period)}`
        : `${actor} disabled the auto-delete timer`;
    }
    case 'chat_created': {
      return `${actor} created the group${action.title ? `: ${action.title}` : ''}`;
    }
    case 'channel_created': {
      return `Channel created${action.title ? `: ${action.title}` : ''}`;
    }
    case 'chat_migrate_to': {
      return 'Chat migrated to a supergroup';
    }
    case 'channel_migrate_from': {
      return `Group migrated from ${action.title ?? 'a chat'}`;
    }
    case 'message_pinned': {
      return `${actor} pinned a message`;
    }
    case 'history_cleared': {
      return `${actor} cleared the history`;
    }
    case 'game_score': {
      return `${actor} scored ${action.score ?? 0} points`;
    }
    case 'contact_joined': {
      return `${actor} joined Telegram`;
    }
    case 'screenshot_taken': {
      return `${actor} took a screenshot of this chat`;
    }
    case 'title_changed': {
      return `${actor} changed the group name to ${action.title ?? ''}`;
    }
    case 'photo_changed': {
      return `${actor} changed the group photo`;
    }
    case 'photo_deleted': {
      return `${actor} deleted the group photo`;
    }
    case 'photo_suggested': {
      return `${actor} suggested a profile photo`;
    }
    case 'users_added': {
      return `${actor} added ${list}`;
    }
    case 'user_left': {
      return `${actor} left the group`;
    }
    case 'user_removed': {
      return `${actor} removed ${peer(0)}`;
    }
    case 'user_joined_link': {
      return `${actor} joined via an invite link from ${peer(0)}`;
    }
    case 'user_joined_approved': {
      return `${actor} joined after approval`;
    }
    case 'user_joined_community': {
      return `${actor} joined via ${peer(0)}`;
    }
    case 'payment_received': {
      return `Payment received: ${money}`;
    }
    case 'payment_sent': {
      return `Payment sent: ${money}`;
    }
    case 'payment_refunded': {
      return `Payment refunded: ${money}`;
    }
    case 'call': {
      return `${action.isVideo ? 'Video' : 'Voice'} call${action.duration ? ` (${formatDuration(action.duration)})` : ''}`;
    }
    case 'bot_allowed': {
      return action.text ? `Bot allowed via ${action.text}` : 'Bot allowed';
    }
    case 'bot_invite': {
      return `${peer(0)} invited you to this bot`;
    }
    case 'managed_bot_created': {
      return 'Managed bot created';
    }
    case 'geo_proximity': {
      return `${peer(0)} is within ${action.distance ?? 0} m of ${peer(1)}`;
    }
    case 'group_call_started': {
      return `${actor} started a video chat`;
    }
    case 'group_call_ended': {
      return `Video chat ended${action.duration ? ` (${formatDuration(action.duration)})` : ''}`;
    }
    case 'group_call_scheduled': {
      return 'Video chat scheduled';
    }
    case 'group_call_invite': {
      return `${actor} invited ${list} to a video chat`;
    }
    case 'conference_call': {
      return action.duration ? `Conference call (${formatDuration(action.duration)})` : 'Conference call';
    }
    case 'topic_created': {
      return `Topic created: ${action.title ?? ''}`;
    }
    case 'topic_edited': {
      if (action.closed === true) return 'Topic closed';
      if (action.closed === false) return 'Topic reopened';
      if (action.hidden === true) return 'General topic hidden';
      if (action.hidden === false) return 'General topic shown';
      return action.title ? `Topic renamed to ${action.title}` : 'Topic edited';
    }
    case 'custom': {
      return action.text ?? 'Service message';
    }
    case 'theme_changed': {
      return `${actor} changed the chat theme`;
    }
    case 'theme_changed_unique': {
      return `${actor} changed the chat theme`;
    }
    case 'wallpaper_changed': {
      return `${actor} changed the wallpaper`;
    }
    case 'webview_sent': {
      return `Web app opened: ${action.text ?? ''}`;
    }
    case 'webview_received': {
      return `Web app data sent: ${action.text ?? ''}`;
    }
    case 'premium_gifted': {
      return `Premium gifted for ${action.days ?? 0} days: ${money}`;
    }
    case 'peer_sent':
    case 'peer_chosen': {
      return `${action.peers.length} peer${action.peers.length === 1 ? '' : 's'} shared with the bot`;
    }
    case 'gift_code': {
      return action.unclaimed ? 'Premium gift code received' : 'Premium gift code redeemed';
    }
    case 'giveaway_started': {
      return 'Giveaway started';
    }
    case 'giveaway_ended': {
      return `Giveaway ended: ${action.winners ?? 0} winners`;
    }
    case 'boost_apply': {
      return `${action.count ?? 0} boosts applied`;
    }
    case 'stars_gifted': {
      return `${stars} gifted`;
    }
    case 'stars_prize': {
      return action.claimed ? `Giveaway prize claimed: ${stars}` : `Giveaway prize: ${stars}`;
    }
    case 'star_gift_sent': {
      return action.giftTitle ? `${actor} sent ${action.giftTitle}` : `${actor} sent a gift`;
    }
    case 'star_gift_upgrade_paid': {
      return 'Gift upgrade paid';
    }
    case 'star_gift_upgraded': {
      return `Gift upgraded${action.giftTitle ? `: ${action.giftTitle}` : ''}`;
    }
    case 'star_gift_crafted': {
      return `Gift crafted${action.giftTitle ? `: ${action.giftTitle}` : ''}`;
    }
    case 'star_gift_transferred': {
      return `Gift transferred${action.giftTitle ? `: ${action.giftTitle}` : ''}`;
    }
    case 'star_gift_assigned': {
      return 'Gift assigned to your profile';
    }
    case 'star_gift_bought_resale': {
      return `Gift bought from resale: ${money}`;
    }
    case 'star_gift_bought_offer': {
      return 'Gift bought from an offer';
    }
    case 'star_gift_purchase_offer': {
      return action.status === 'accepted' ? `Gift purchase offer accepted: ${money}` : `Gift purchase offer: ${money}`;
    }
    case 'star_gift_purchase_offer_declined': {
      return action.expired ? 'Gift purchase offer expired' : 'Gift purchase offer declined';
    }
    case 'star_gift_onchain_offer': {
      return action.accepted ? 'Onchain gift offer accepted' : 'Onchain gift offer';
    }
    case 'messages_paid': {
      return `Paid messages: ${stars}`;
    }
    case 'messages_refunded': {
      return `Paid messages refunded: ${stars}`;
    }
    case 'no_paid_messages_token_used': {
      return 'Free message token used';
    }
    case 'todo_completions': {
      return `Todo updated: ${action.completedCount ?? 0} completed`;
    }
    case 'todo_append_tasks': {
      return `Todo items added: ${action.text ?? ''}`;
    }
    case 'ton_gift': {
      return `TON gift sent: ${money}`;
    }
    case 'gram_transfer': {
      return `TON transfer: ${money}`;
    }
    case 'wallet_ton_connect_request': {
      return action.accepted ? 'Wallet connected' : 'Wallet connection request';
    }
    case 'suggest_birthday': {
      return 'Birthday suggested';
    }
    case 'no_forwards_toggle':
    case 'no_forwards_request': {
      return action.newValue ? 'Content protection enabled' : 'Content protection disabled';
    }
    case 'poll_append_answer': {
      return `Poll answer added: ${action.text ?? ''}`;
    }
    case 'poll_delete_answer': {
      return `Poll answer removed: ${action.text ?? ''}`;
    }
    case 'suggested_post_approved': {
      return `Suggested post approved${money && action.amount !== null ? `: ${money}` : ''}`;
    }
    case 'suggested_post_declined': {
      return action.text ? `Suggested post declined: ${action.text}` : 'Suggested post declined';
    }
    case 'suggested_post_approval_failed': {
      return 'Suggested post approval failed: insufficient funds';
    }
    case 'suggested_post_paid': {
      return `Suggested post paid: ${money}`;
    }
    case 'suggested_post_refunded': {
      return action.reason === 'post_deleted' ? 'Suggested post payment refunded: post deleted' : 'Suggested post payment refunded';
    }
    case 'change_community': {
      return action.peers.length > 0 ? `Community linked: ${peer(0)}` : 'Community unlinked';
    }
    case 'new_creator_pending': {
      return `New creator pending: ${peer(0)}`;
    }
    case 'change_creator': {
      return `Group creator changed to ${peer(0)}`;
    }
    case 'secure_values_sent': {
      return 'Secure values sent';
    }
    case 'secure_values_sent_me': {
      return 'Secure values received';
    }
    case 'empty':
    case 'unsupported': {
      return 'Service message';
    }
  }
}

function isChannelChat(message: Message): boolean {
  const chat = message.chat;
  if (chat.type !== 'chat') return false;
  return chat.chatType === 'channel' || chat.chatType === 'monoforum';
}

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const MONTH = 31 * DAY;
const YEAR = 365 * DAY;
const MONTHS_BEFORE_YEARS = 11;

/**
Telegram Desktop's `FormatTTL`: whole hours below a day, days below a week,
weeks (with a day remainder) below 31 days, then months and years.
*/
function formatTtl(seconds: number): string {
  if (seconds < MINUTE) return count(Math.round(seconds), 'second');
  if (seconds < HOUR) return count(Math.floor(seconds / MINUTE), 'minute');
  if (seconds < DAY) return count(Math.floor(seconds / HOUR), 'hour');
  if (seconds < WEEK) return count(Math.floor(seconds / DAY), 'day');
  if (seconds < MONTH) {
    const days = Math.floor(seconds / DAY);
    const weeks = Math.floor(days / 7);
    const rest = days % 7;
    return rest === 0 ? count(weeks, 'week') : `${count(weeks, 'week')} ${count(rest, 'day')}`;
  }
  if (seconds <= MONTH * MONTHS_BEFORE_YEARS) return count(Math.floor(seconds / MONTH), 'month');
  return count(Math.round(seconds / YEAR), 'year');
}

function formatDuration(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(whole / 60);
  const rest = whole % 60;
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}

const EXPONENTS: Record<string, number> = { JPY: 0, KRW: 0, VND: 0, XTR: 0, TON: 9 };

function formatMoney(amount: string | null, currency: string | null): string {
  if (amount === null || currency === null) return '';
  const exponent = EXPONENTS[currency.toUpperCase()] ?? 2;
  const negative = amount.startsWith('-');
  const digits = (negative ? amount.slice(1) : amount).replaceAll(/\D/g, '') || '0';
  if (exponent === 0) return `${negative ? '-' : ''}${digits} ${currency}`;
  const padded = digits.padStart(exponent + 1, '0');
  const whole = padded.slice(0, -exponent);
  let fraction = padded.slice(-exponent);
  while (fraction.endsWith('0')) fraction = fraction.slice(0, -1);
  return `${negative ? '-' : ''}${whole}${fraction ? `.${fraction}` : ''} ${currency}`;
}

function count(value: number, unit: string): string {
  return `${value} ${unit}${value === 1 ? '' : 's'}`;
}
