import type { TFunction } from 'i18next';
import { i18n } from './i18n';
import { formatServiceDuration, formatServiceMoney, formatServiceNumber, formatServicePeriod, formatServiceStars } from './service-format';
import type { MessageServiceDto, ServicePeerRefDto } from './types';

/**
The localised one-line label of a service action.

This is the SPA half of the service contract: the engine resolves who did
what to whom (`dto-service.ts`), and every word the reader sees is chosen
here from the catalogue, with names, amounts, dates and durations
interpolated. `previewOf` in `format.ts` reuses the same sentences for the
chat list, pinned banners and search results, so a service message reads
the same everywhere it is previewed.
*/

export function serviceActionLabel(t: TFunction, action: MessageServiceDto, outgoing: boolean): string {
  const actor = outgoing ? t('service.you', 'You') : peerName(t, action.actor);
  const peer = (index: number): string => peerName(t, action.peers[index] ?? null);
  const names = serviceNames(t, action.peers);
  const money = formatServiceMoney(action.amount, action.currency);
  const stars = formatServiceStars(action.stars);
  const gift = action.giftTitle ?? '';
  // eslint-disable-next-line sonarjs/max-switch-cases -- one exhaustive arm per Telegram action kind; splitting would scatter a single protocol mapping across functions.
  switch (action.kind) {
    case 'chat_created': {
      return t('service.chatCreated', '{{actor}} Created The Group', { actor });
    }
    case 'channel_created': {
      return t('service.channelCreated', 'Channel Created');
    }
    case 'chat_migrate_to': {
      return t('service.chatMigrateTo', 'Chat Migrated To A Supergroup');
    }
    case 'channel_migrate_from': {
      return t('service.channelMigrateFrom', 'Group Migrated From {{title}}', { title: action.title ?? '' });
    }
    case 'message_pinned': {
      return t('service.messagePinned', '{{actor}} Pinned A Message', { actor });
    }
    case 'history_cleared': {
      return t('service.historyCleared', '{{actor}} Cleared The History', { actor });
    }
    case 'game_score': {
      return t('service.gameScore', '{{actor}} Scored {{score}} Points', { actor, score: formatServiceNumber(action.score ?? 0) });
    }
    case 'contact_joined': {
      return t('service.contactJoined', '{{actor}} Joined Telegram', { actor });
    }
    case 'screenshot_taken': {
      return t('service.screenshotTaken', '{{actor}} Took A Screenshot Of This Chat', { actor });
    }
    case 'title_changed': {
      return t('service.titleChanged', '{{actor}} Changed The Group Name To {{title}}', { actor, title: action.title ?? '' });
    }
    case 'photo_changed': {
      return t('service.photoChanged', '{{actor}} Changed The Group Photo', { actor });
    }
    case 'photo_deleted': {
      return t('service.photoDeleted', '{{actor}} Deleted The Group Photo', { actor });
    }
    case 'photo_suggested': {
      return t('service.photoSuggested', '{{actor}} Suggested A Profile Photo', { actor });
    }
    case 'users_added': {
      return t('service.usersAdded', '{{actor}} Added {{users}}', { actor, users: names });
    }
    case 'user_left': {
      return t('service.userLeft', '{{actor}} Left The Group', { actor });
    }
    case 'user_removed': {
      return t('service.userRemoved', '{{actor}} Removed {{user}}', { actor, user: peer(0) });
    }
    case 'user_joined_link': {
      return t('service.userJoinedLink', '{{actor}} Joined Via An Invite Link From {{inviter}}', { actor, inviter: peer(0) });
    }
    case 'user_joined_approved': {
      return t('service.userJoinedApproved', '{{actor}} Joined After Approval', { actor });
    }
    case 'user_joined_community': {
      return t('service.userJoinedCommunity', '{{actor}} Joined Via {{community}}', { actor, community: peer(0) });
    }
    case 'call': {
      const call = action.isVideo ? t('service.callVideo', 'Video Call') : t('service.callVoice', 'Voice Call');
      if (action.reason === 'phoneCallDiscardReasonEmpty' || action.reason === 'phoneCallDiscardReasonMissed') {
        return t('service.callMissed', 'Missed {{call}}', { call });
      }
      if (action.reason === 'phoneCallDiscardReasonBusy') return t('service.callBusy', '{{call}} — Busy', { call });
      return action.duration !== null && action.duration > 0
        ? t('service.callWithDuration', '{{call}} For {{duration}}', { call, duration: formatServiceDuration(action.duration) })
        : call;
    }
    case 'group_call_started': {
      return t('service.groupCallStarted', '{{actor}} Started A Video Chat', { actor });
    }
    case 'group_call_ended': {
      return action.duration !== null && action.duration > 0
        ? t('service.groupCallEndedDuration', 'Video Chat Ended After {{duration}}', { duration: formatServiceDuration(action.duration) })
        : t('service.groupCallEnded', 'Video Chat Ended');
    }
    case 'group_call_scheduled': {
      return t('service.groupCallScheduled', 'Video Chat Scheduled For {{date}}', { date: formatActionDate(action.date) });
    }
    case 'group_call_invite': {
      return t('service.groupCallInvite', '{{actor}} Invited {{users}} To A Video Chat', { actor, users: names });
    }
    case 'conference_call': {
      const call = t('service.conferenceCall', 'Conference Call');
      if (action.declined === true) return t('service.conferenceCallMissed', 'Missed Conference Call');
      return action.duration !== null && action.duration > 0
        ? t('service.conferenceCallDuration', 'Conference Call For {{duration}}', { duration: formatServiceDuration(action.duration) })
        : call;
    }
    case 'ttl_changed': {
      const period = action.period ?? 0;
      if (action.channel) {
        return period > 0
          ? t('service.ttlChannelSet', 'Messages In This Channel Will Be Automatically Deleted After {{period}}', {
              period: formatServicePeriod(t, period),
            })
          : t('service.ttlChannelOff', 'Messages In This Channel Will No Longer Be Automatically Deleted');
      }
      return period > 0
        ? t('service.ttlSet', '{{actor}} Set Messages To Auto-Delete In {{period}}', { actor, period: formatServicePeriod(t, period) })
        : t('service.ttlOff', '{{actor}} Disabled The Auto-Delete Timer', { actor });
    }
    case 'topic_created': {
      return t('service.topicCreated', 'Topic Created: {{title}}', { title: action.title ?? '' });
    }
    case 'topic_edited': {
      if (action.closed === true) return t('service.topicClosed', 'Topic Closed');
      if (action.closed === false) return t('service.topicReopened', 'Topic Reopened');
      if (action.hidden === true) return t('service.topicHidden', 'General Topic Hidden');
      if (action.hidden === false) return t('service.topicShown', 'General Topic Shown');
      return action.title
        ? t('service.topicRenamed', 'Topic Renamed To {{title}}', { title: action.title })
        : t('service.topicEdited', 'Topic Edited');
    }
    case 'custom': {
      return action.text ?? t('service.unsupported', 'Unsupported Service Message');
    }
    case 'theme_changed': {
      return action.text
        ? t('service.themeChangedEmoji', '{{actor}} Changed The Chat Theme To {{emoji}}', { actor, emoji: action.text })
        : t('service.themeChanged', '{{actor}} Changed The Chat Theme', { actor });
    }
    case 'theme_changed_unique': {
      return gift
        ? t('service.themeChangedGift', '{{actor}} Changed The Chat Theme To {{gift}}', { actor, gift })
        : t('service.themeChanged', '{{actor}} Changed The Chat Theme', { actor });
    }
    case 'wallpaper_changed': {
      return t('service.wallpaperChanged', '{{actor}} Changed The Wallpaper', { actor });
    }
    case 'no_forwards_toggle':
    case 'no_forwards_request': {
      return action.newValue === true
        ? t('service.noForwardsOn', 'Content Protection Enabled')
        : t('service.noForwardsOff', 'Content Protection Disabled');
    }
    case 'payment_sent': {
      return t('service.paymentSent', 'Payment Sent: {{amount}}', { amount: money });
    }
    case 'payment_received': {
      return t('service.paymentReceived', 'Payment Received: {{amount}}', { amount: money });
    }
    case 'payment_refunded': {
      return t('service.paymentRefunded', 'Payment Refunded: {{amount}}', { amount: money });
    }
    case 'premium_gifted': {
      return t('service.premiumGifted', 'Premium Gifted For {{days}} Days', {
        days: formatServiceNumber(action.days ?? 0),
        count: action.days ?? 0,
      });
    }
    case 'gift_code': {
      return action.unclaimed
        ? t('service.giftCodeReceived', 'Premium Gift Code Received')
        : t('service.giftCodeRedeemed', 'Premium Gift Code Redeemed');
    }
    case 'giveaway_started': {
      return t('service.giveawayStarted', 'Giveaway Started');
    }
    case 'giveaway_ended': {
      return action.winners === null
        ? t('service.giveawayEnded', 'Giveaway Ended')
        : t('service.giveawayEndedWinners', 'Giveaway Ended: {{winners}}', {
            winners: t('service.winners', '{{count}} Winners', { count: action.winners }),
          });
    }
    case 'boost_apply': {
      return t('service.boostApply', '{{count}} Boosts Applied', { count: action.count ?? 0 });
    }
    case 'stars_gifted': {
      return t('service.starsGifted', '{{stars}} Stars Gifted', { stars });
    }
    case 'stars_prize': {
      return action.claimed
        ? t('service.starsPrizeClaimed', 'Giveaway Prize Claimed: {{stars}} Stars', { stars })
        : t('service.starsPrize', 'Giveaway Prize: {{stars}} Stars', { stars });
    }
    case 'star_gift_sent': {
      return gift
        ? t('service.starGiftSentTitle', '{{actor}} Sent {{gift}}', { actor, gift })
        : t('service.starGiftSent', '{{actor}} Sent A Gift', { actor });
    }
    case 'star_gift_upgrade_paid': {
      return t('service.starGiftUpgradePaid', 'Gift Upgrade Paid');
    }
    case 'star_gift_upgraded': {
      return gift
        ? t('service.starGiftUpgradedTitle', 'Gift Upgraded To Unique: {{gift}}', { gift })
        : t('service.starGiftUpgraded', 'Gift Upgraded To Unique');
    }
    case 'star_gift_crafted': {
      return gift ? t('service.starGiftCraftedTitle', 'Gift Crafted: {{gift}}', { gift }) : t('service.starGiftCrafted', 'Gift Crafted');
    }
    case 'star_gift_transferred': {
      return gift
        ? t('service.starGiftTransferredTitle', 'Gift Transferred: {{gift}}', { gift })
        : t('service.starGiftTransferred', 'Gift Transferred');
    }
    case 'star_gift_assigned': {
      return gift
        ? t('service.starGiftAssignedTitle', 'Gift Assigned To Your Profile: {{gift}}', { gift })
        : t('service.starGiftAssigned', 'Gift Assigned To Your Profile');
    }
    case 'star_gift_bought_resale': {
      return t('service.starGiftBoughtResale', 'Gift Bought From Resale: {{amount}}', { amount: money });
    }
    case 'star_gift_bought_offer': {
      return t('service.starGiftBoughtOffer', 'Gift Bought From An Offer');
    }
    case 'star_gift_purchase_offer': {
      return action.status === 'accepted'
        ? t('service.starGiftPurchaseOfferAccepted', 'Gift Purchase Offer Accepted: {{amount}}', { amount: money })
        : t('service.starGiftPurchaseOffer', 'Gift Purchase Offer: {{amount}}', { amount: money });
    }
    case 'star_gift_purchase_offer_declined': {
      return action.expired === true
        ? t('service.starGiftPurchaseOfferExpired', 'Gift Purchase Offer Expired')
        : t('service.starGiftPurchaseOfferDeclined', 'Gift Purchase Offer Declined');
    }
    case 'star_gift_onchain_offer': {
      return action.accepted === true
        ? t('service.starGiftOnchainOfferAccepted', 'Onchain Gift Offer Accepted: {{amount}}', { amount: money })
        : t('service.starGiftOnchainOffer', 'Onchain Gift Offer');
    }
    case 'messages_paid': {
      return t('service.messagesPaid', 'Paid Messages: {{stars}} Stars', { stars });
    }
    case 'messages_refunded': {
      return t('service.messagesRefunded', 'Paid Messages Refunded: {{stars}} Stars', { stars });
    }
    case 'no_paid_messages_token_used': {
      return t('service.noPaidMessagesTokenUsed', 'Free Message Token Used');
    }
    case 'bot_allowed': {
      return action.text
        ? t('service.botAllowedDomain', 'Bot Allowed Via {{domain}}', { domain: action.text })
        : t('service.botAllowed', 'Bot Allowed');
    }
    case 'bot_invite': {
      return t('service.botInvite', '{{inviter}} Invited You To This Bot', { inviter: peer(0) });
    }
    case 'managed_bot_created': {
      return t('service.managedBotCreated', 'Managed Bot Created');
    }
    case 'webview_sent': {
      return t('service.webviewSent', 'Web App Opened: {{text}}', { text: action.text ?? '' });
    }
    case 'webview_received': {
      return t('service.webviewReceived', 'Web App Data Sent: {{text}}', { text: action.text ?? '' });
    }
    case 'peer_sent':
    case 'peer_chosen': {
      return t('service.peersShared', '{{count}} Peers Shared With The Bot', { count: action.peers.length });
    }
    case 'geo_proximity': {
      return t('service.geoProximity', '{{user}} Is Within {{distance}} Of {{target}}', {
        user: peer(0),
        target: peer(1),
        distance: `${formatServiceNumber(action.distance ?? 0)} m`,
      });
    }
    case 'suggest_birthday': {
      return t('service.suggestBirthday', 'Birthday Suggested: {{date}}', { date: formatBirthday(action) });
    }
    case 'todo_completions': {
      return t('service.todoCompletions', 'Todo Updated: {{completed}} Completed, {{uncompleted}} Pending', {
        completed: formatServiceNumber(action.completedCount ?? 0),
        uncompleted: formatServiceNumber(action.uncompletedCount ?? 0),
      });
    }
    case 'todo_append_tasks': {
      return t('service.todoAppendTasks', 'Todo Items Added: {{tasks}}', { tasks: action.text ?? names });
    }
    case 'ton_gift': {
      return t('service.tonGift', 'TON Gift Sent: {{amount}}', { amount: money });
    }
    case 'gram_transfer': {
      return t('service.gramTransfer', 'TON Transfer: {{amount}}', { amount: money });
    }
    case 'wallet_ton_connect_request': {
      if (action.accepted === true) return t('service.walletConnected', 'Wallet Connected');
      if (action.declined === true) return t('service.walletDeclined', 'Wallet Connection Declined');
      return t('service.walletRequest', 'Wallet Connection Request');
    }
    case 'poll_append_answer': {
      return t('service.pollAppendAnswer', 'Poll Answer Added: {{text}}', { text: action.text ?? '' });
    }
    case 'poll_delete_answer': {
      return t('service.pollDeleteAnswer', 'Poll Answer Removed: {{text}}', { text: action.text ?? '' });
    }
    case 'suggested_post_approved': {
      if (action.date !== null)
        return t('service.suggestedPostApprovedDate', 'Suggested Post Approved For {{date}}', { date: formatActionDate(action.date) });
      if (action.amount !== null) return t('service.suggestedPostApprovedPrice', 'Suggested Post Approved: {{amount}}', { amount: money });
      return t('service.suggestedPostApproved', 'Suggested Post Approved');
    }
    case 'suggested_post_declined': {
      return action.text
        ? t('service.suggestedPostDeclinedComment', 'Suggested Post Declined: {{comment}}', { comment: action.text })
        : t('service.suggestedPostDeclined', 'Suggested Post Declined');
    }
    case 'suggested_post_approval_failed': {
      return t('service.suggestedPostApprovalFailed', 'Suggested Post Approval Failed: Insufficient Funds');
    }
    case 'suggested_post_paid': {
      return t('service.suggestedPostPaid', 'Suggested Post Paid: {{amount}}', { amount: money });
    }
    case 'suggested_post_refunded': {
      return action.reason === 'post_deleted'
        ? t('service.suggestedPostRefundedPostDeleted', 'Suggested Post Payment Refunded: Post Deleted')
        : t('service.suggestedPostRefunded', 'Suggested Post Payment Refunded');
    }
    case 'change_community': {
      return action.peers.length > 0
        ? t('service.changeCommunity', 'Community Linked: {{community}}', { community: peer(0) })
        : t('service.communityUnlinked', 'Community Unlinked');
    }
    case 'new_creator_pending': {
      return t('service.newCreatorPending', 'New Creator Pending: {{creator}}', { creator: peer(0) });
    }
    case 'change_creator': {
      return t('service.changeCreator', 'Group Creator Changed To {{creator}}', { creator: peer(0) });
    }
    case 'secure_values_sent': {
      return t('service.secureValuesSent', 'Secure Values Sent');
    }
    case 'secure_values_sent_me': {
      return t('service.secureValuesSentMe', 'Secure Values Received');
    }
    case 'empty':
    case 'unsupported': {
      return t('service.unsupported', 'Unsupported Service Message');
    }
  }
}

/**
A resolved peer's display name, or the localised fallback for one Telegram no longer names.
*/
function peerName(t: TFunction, peer: ServicePeerRefDto | null): string {
  return peer?.name ?? t('service.someone', 'Someone');
}

/**
Up to three names, then a localised overflow: `A, B, C And 2 Others`.
*/
function serviceNames(t: TFunction, peers: readonly ServicePeerRefDto[]): string {
  const names = peers.map((entry) => peerName(t, entry));
  if (names.length <= 3) return names.join(', ');
  const overflow = names.length - 3;
  const tail =
    overflow === 1 ? t('service.andOneOther', 'And 1 Other') : t('service.andOthers', 'And {{count}} Others', { count: overflow });
  return `${names.slice(0, 3).join(', ')} ${tail}`;
}

function formatActionDate(timestamp: number | null): string {
  if (timestamp === null) return '';
  return new Intl.DateTimeFormat(i18n.language, {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(timestamp);
}

function formatBirthday(action: MessageServiceDto): string {
  const timestamp = action.date ?? (action.month === null || action.day === null ? null : Date.UTC(2000, action.month - 1, action.day));
  if (timestamp === null) return '';
  return new Intl.DateTimeFormat(i18n.language, { month: 'short', day: 'numeric' }).format(timestamp);
}
