import type { Message } from '@mtcute/core';
import type { MessageServiceDto } from '../types';
import {
  actorRef,
  attachedText,
  base,
  chatRef,
  fillStarGift,
  fillStarsAmount,
  fillUniqueGift,
  fromRawAction,
  isChannelChat,
  markedRef,
  peerRef,
  requestedPeerRef,
  userRef,
} from './dto-service-refs';

/**
Maps a service message's action onto the bridge's service DTO.

mtcute's high-level `Message.action` covers most constructors; the few it
maps to `null` (empty actions, secure values, conference calls, and the
conditional cases inside its mapper) fall through to the raw TL action, so
every service message ends up with a DTO — `unsupported` at worst, never
nothing. Peer names resolve through the message's own `PeersIndex` (the
context mtcute parsed the message with); a peer it no longer knows keeps
`name: null` and the SPA words around the gap.
*/

export function toServiceActionDto(message: Message, senderName: string | null): MessageServiceDto {
  const actor = actorRef(message, senderName);
  const action = message.action;
  if (action === null) return fromRawAction(message, actor);
  const dto = base(action.type, actor);
  // eslint-disable-next-line sonarjs/max-switch-cases -- one exhaustive arm per Telegram action kind; splitting would scatter a single protocol mapping across functions.
  switch (action.type) {
    case 'chat_created': {
      dto.title = action.title;
      dto.peers = action.users.map((id) => userRef(message, id));
      break;
    }
    case 'channel_created': {
      dto.title = action.title;
      break;
    }
    case 'chat_migrate_to': {
      dto.peers = [chatRef(message, action.id)];
      break;
    }
    case 'channel_migrate_from': {
      dto.title = action.title;
      dto.peers = [chatRef(message, action.id)];
      break;
    }
    case 'message_pinned':
    case 'history_cleared':
    case 'contact_joined':
    case 'screenshot_taken':
    case 'user_left':
    case 'user_joined_approved':
    case 'photo_deleted':
    case 'no_paid_messages_token_used': {
      break;
    }
    case 'game_score': {
      dto.score = action.score;
      break;
    }
    case 'title_changed': {
      dto.title = action.title;
      break;
    }
    case 'photo_changed': {
      dto.photoId = action.photo.id.toString();
      break;
    }
    case 'photo_suggested': {
      dto.photoId = action.photo.id.toString();
      break;
    }
    case 'users_added': {
      dto.peers = action.users.map((id) => userRef(message, id));
      break;
    }
    case 'user_removed': {
      dto.peers = [userRef(message, action.user)];
      break;
    }
    case 'user_joined_link': {
      dto.peers = [userRef(message, action.inviter)];
      break;
    }
    case 'user_joined_community': {
      dto.peers = [peerRef(action.community)];
      break;
    }
    case 'payment_received': {
      dto.amount = action.amount.toString();
      dto.currency = action.currency;
      dto.date = action.subscriptionUntilDate?.getTime() ?? null;
      break;
    }
    case 'payment_sent':
    case 'payment_refunded': {
      dto.amount = action.amount.toString();
      dto.currency = action.currency;
      if (action.type === 'payment_refunded') dto.peers = [markedRef(message, action.peerId)];
      break;
    }
    case 'call': {
      dto.isVideo = action.isVideo;
      dto.duration = action.duration;
      dto.reason = action.reason?._ ?? null;
      break;
    }
    case 'bot_allowed': {
      dto.text = action.domain ?? null;
      break;
    }
    case 'geo_proximity': {
      dto.peers = [userRef(message, action.userId), userRef(message, action.targetId)];
      dto.distance = action.distance;
      break;
    }
    case 'group_call_started':
    case 'group_call_invite': {
      if (action.type === 'group_call_invite') dto.peers = action.userIds.map((id) => userRef(message, id));
      break;
    }
    case 'group_call_ended': {
      dto.duration = action.duration;
      break;
    }
    case 'group_call_scheduled': {
      dto.date = action.date.getTime();
      break;
    }
    case 'ttl_changed': {
      dto.period = action.period;
      dto.channel = isChannelChat(message);
      break;
    }
    case 'topic_created': {
      dto.title = action.title;
      dto.titleMissing = action.titleMissing ?? false;
      break;
    }
    case 'topic_edited': {
      dto.title = action.title ?? null;
      dto.closed = action.closed ?? null;
      dto.hidden = action.hidden ?? null;
      break;
    }
    case 'custom': {
      dto.text = action.action;
      break;
    }
    case 'theme_changed': {
      dto.text = action.emoji;
      break;
    }
    case 'theme_changed_unique': {
      dto.giftTitle = action.gift.title;
      break;
    }
    case 'webview_sent':
    case 'webview_received': {
      dto.text = action.text;
      break;
    }
    case 'premium_gifted': {
      dto.amount = String(action.amount);
      dto.currency = action.currency;
      dto.days = action.days;
      dto.message = attachedText(action.message);
      break;
    }
    case 'peer_sent': {
      dto.peers = action.peers.map((peer) => requestedPeerRef(message, peer));
      break;
    }
    case 'peer_chosen': {
      dto.peers = action.peers.map(peerRef);
      break;
    }
    case 'wallpaper_changed': {
      dto.same = action.same;
      dto.forBoth = action.forBoth;
      break;
    }
    case 'gift_code': {
      dto.days = action.raw.days;
      dto.unclaimed = action.raw.unclaimed ?? false;
      dto.amount = action.raw.amount?.toString() ?? null;
      dto.currency = action.raw.currency ?? null;
      dto.message = attachedText(action.message);
      break;
    }
    case 'giveaway_started': {
      const raw = message.raw;
      dto.stars =
        raw._ === 'messageService' && raw.action._ === 'messageActionGiveawayLaunch' ? (raw.action.stars?.toString() ?? null) : null;
      break;
    }
    case 'giveaway_ended': {
      dto.winners = action.winners;
      dto.undistributed = action.undistributed;
      break;
    }
    case 'boost_apply': {
      dto.count = action.count;
      break;
    }
    case 'stars_gifted': {
      dto.stars = action.stars.toString();
      dto.amount = action.amount.toString();
      dto.currency = action.currency;
      break;
    }
    case 'stars_prize': {
      dto.stars = action.stars.toString();
      dto.claimed = action.claimed;
      dto.peers = [peerRef(action.boostPeer)];
      dto.count = action.giveawayMessageId;
      break;
    }
    case 'star_gift_sent': {
      fillStarGift(dto, action.gift);
      dto.saved = action.saved;
      dto.nameHidden = action.nameHidden;
      dto.refunded = action.refunded;
      dto.converted = action.converted;
      dto.upgraded = action.upgraded;
      dto.message = attachedText(action.message);
      break;
    }
    case 'star_gift_upgrade_paid': {
      fillStarGift(dto, action.gift);
      break;
    }
    case 'star_gift_upgraded':
    case 'star_gift_crafted':
    case 'star_gift_assigned':
    case 'star_gift_transferred':
    case 'star_gift_bought_offer': {
      fillUniqueGift(dto, action.gift);
      dto.saved = action.saved;
      dto.nameHidden = action.nameHidden;
      dto.refunded = action.refunded;
      dto.message = attachedText(action.message);
      break;
    }
    case 'star_gift_bought_resale': {
      fillUniqueGift(dto, action.gift);
      dto.saved = action.saved;
      dto.nameHidden = action.nameHidden;
      dto.refunded = action.refunded;
      dto.message = attachedText(action.message);
      fillStarsAmount(dto, action.amount);
      break;
    }
    case 'star_gift_purchase_offer': {
      dto.giftTitle = action.gift.title;
      dto.status = action.status;
      dto.date = action.expiresAt.getTime();
      fillStarsAmount(dto, action.price);
      break;
    }
    case 'star_gift_purchase_offer_declined': {
      dto.giftTitle = action.gift.title;
      dto.expired = action.expired;
      break;
    }
    case 'star_gift_onchain_offer': {
      dto.giftTitle = action.gift.title;
      dto.amount = action.amount.toString();
      dto.currency = 'TON';
      dto.date = action.expiresAt.getTime();
      dto.accepted = action.accepted;
      dto.declined = action.declined;
      dto.expired = action.expired;
      break;
    }
    case 'messages_paid': {
      dto.stars = action.stars.toString();
      break;
    }
    case 'messages_refunded': {
      dto.stars = action.stars.toString();
      dto.count = action.count;
      break;
    }
    case 'todo_completions': {
      dto.completedCount = action.completed.length;
      dto.uncompletedCount = action.uncompleted.length;
      break;
    }
    case 'todo_append_tasks': {
      dto.text = action.list.map((item) => item.title.text).join(', ');
      break;
    }
    case 'ton_gift': {
      dto.amount = action.cryptoAmount.toString();
      dto.currency = action.cryptoCurrency;
      break;
    }
    case 'suggest_birthday': {
      dto.day = action.birthday.day;
      dto.month = action.birthday.month;
      dto.date = action.birthday.year === undefined ? null : Date.UTC(action.birthday.year, action.birthday.month - 1, action.birthday.day);
      break;
    }
    case 'no_forwards_toggle': {
      dto.previousValue = action.prevValue;
      dto.newValue = action.newValue;
      break;
    }
    case 'no_forwards_request': {
      dto.previousValue = action.prevValue;
      dto.newValue = action.newValue;
      dto.expired = action.expired;
      break;
    }
    case 'poll_append_answer': {
      dto.text = action.answer.text.text;
      break;
    }
    case 'poll_delete_answer': {
      dto.text = action.answer.text.text;
      break;
    }
    case 'managed_bot_created': {
      dto.count = action.botId;
      break;
    }
    case 'suggested_post_approved': {
      if (action.price) fillStarsAmount(dto, action.price);
      dto.date = action.scheduleDate?.getTime() ?? null;
      break;
    }
    case 'suggested_post_declined': {
      dto.text = action.comment ?? null;
      break;
    }
    case 'suggested_post_approval_failed': {
      if (action.price) fillStarsAmount(dto, action.price);
      break;
    }
    case 'suggested_post_paid': {
      fillStarsAmount(dto, action.price);
      break;
    }
    case 'suggested_post_refunded': {
      dto.reason = action.reason;
      break;
    }
    case 'change_community': {
      dto.peers = action.community ? [peerRef(action.community)] : [];
      break;
    }
    case 'gram_transfer': {
      dto.amount = action.amount.toString();
      dto.currency = 'TON';
      dto.text = action.comment ?? null;
      break;
    }
    case 'wallet_ton_connect_request': {
      dto.accepted = action.accepted;
      dto.declined = action.declined;
      dto.date = action.expires.getTime();
      break;
    }
    case 'bot_invite': {
      dto.peers = [peerRef(action.inviter)];
      break;
    }
    case 'new_creator_pending':
    case 'change_creator': {
      dto.peers = [peerRef(action.newCreator)];
      break;
    }
  }
  return dto;
}
