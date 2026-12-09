import type { MessageEntityDto, PeerId } from './types';

/**
The bridge shape of a Telegram service message's action.

Service messages (`messageService`) carry no text of their own: everything
the reader sees comes from the action Telegram attached. The engine maps
mtcute's `MessageAction` (and, for the constructors mtcute maps to `null`,
the raw TL action) onto this shape, resolving the peers it names to
display names where its peer index still knows them. The SPA renders the
label from the i18n catalogue; the engine additionally fills
`MessageDto.text` with an English fallback sentence so push snippets, old
cache paints and any surface that has not learned the DTO still read
sensibly.

Like {@link MessageMediaDto} this is one flat shape keyed by `kind`, with
only the fields the kind uses filled in and the rest null (or empty/false):

- `actor` / `peers` — who did it and who it names (added/removed/linking
  users, the other party of a proximity alert, the new creator…). Order is
  meaningful and matches Telegram's own order.
- `title` — a group/channel/topic title, before or after the change.
- `text` — a miscellaneous payload whose meaning is per-kind: the custom
  action's own words, a WebView button's label, a bot domain, a poll answer,
  a decline comment, joined todo titles, a transfer comment.
- `period` / `duration` / `date` / `day` + `month` — seconds, seconds and
  Unix milliseconds, and a year-less birthday.
- `amount` / `currency` / `stars` — decimal strings in the currency's
  smallest unit (Long has no JSON form); the SPA applies the exponent.
- `photoId` / `documentId` — a changed/suggested photo or a gift sticker,
  streamed through `/user/file` like rich media; null when there is none.
- `giftTitle`, the `isVideo`/`closed`/`hidden`/`accepted`/…flags, `days`,
  `winners`/`undistributed`, `completedCount`/`uncompletedCount`, `reason`
  (a call discard reason's TL name) and `status` (a purchase offer's) —
  each only for the kinds that name it.
*/
export type ServiceActionKind =
  | 'boost_apply'
  | 'bot_allowed'
  | 'bot_invite'
  | 'call'
  | 'change_community'
  | 'change_creator'
  | 'channel_created'
  | 'channel_migrate_from'
  | 'chat_created'
  | 'chat_migrate_to'
  | 'conference_call'
  | 'contact_joined'
  | 'custom'
  | 'empty'
  | 'game_score'
  | 'geo_proximity'
  | 'gift_code'
  | 'giveaway_ended'
  | 'giveaway_started'
  | 'gram_transfer'
  | 'group_call_ended'
  | 'group_call_invite'
  | 'group_call_scheduled'
  | 'group_call_started'
  | 'history_cleared'
  | 'managed_bot_created'
  | 'message_pinned'
  | 'messages_paid'
  | 'messages_refunded'
  | 'new_creator_pending'
  | 'no_forwards_request'
  | 'no_forwards_toggle'
  | 'no_paid_messages_token_used'
  | 'payment_received'
  | 'payment_refunded'
  | 'payment_sent'
  | 'peer_chosen'
  | 'peer_sent'
  | 'photo_changed'
  | 'photo_deleted'
  | 'photo_suggested'
  | 'poll_append_answer'
  | 'poll_delete_answer'
  | 'premium_gifted'
  | 'screenshot_taken'
  | 'secure_values_sent'
  | 'secure_values_sent_me'
  | 'star_gift_assigned'
  | 'star_gift_bought_offer'
  | 'star_gift_bought_resale'
  | 'star_gift_crafted'
  | 'star_gift_onchain_offer'
  | 'star_gift_purchase_offer'
  | 'star_gift_purchase_offer_declined'
  | 'star_gift_sent'
  | 'star_gift_transferred'
  | 'star_gift_upgraded'
  | 'star_gift_upgrade_paid'
  | 'stars_gifted'
  | 'stars_prize'
  | 'suggest_birthday'
  | 'suggested_post_approval_failed'
  | 'suggested_post_approved'
  | 'suggested_post_declined'
  | 'suggested_post_paid'
  | 'suggested_post_refunded'
  | 'theme_changed'
  | 'theme_changed_unique'
  | 'title_changed'
  | 'todo_append_tasks'
  | 'todo_completions'
  | 'ton_gift'
  | 'topic_created'
  | 'topic_edited'
  | 'ttl_changed'
  | 'unsupported'
  | 'user_joined_approved'
  | 'user_joined_community'
  | 'user_joined_link'
  | 'user_left'
  | 'user_removed'
  | 'users_added'
  | 'wallet_ton_connect_request'
  | 'wallpaper_changed'
  | 'webview_received'
  | 'webview_sent';

/**
One peer a service action names, resolved by the engine. `name` is null
when the engine's peer index no longer knows the peer (an old member change
is the usual case); the SPA falls back to a localised "Someone" or to
count-only wording rather than inventing a name.
*/
export interface ServicePeerRefDto {
  id: PeerId;
  name: string | null;
}

/**
Text Telegram attached to the action itself (a Premium gift's message, a
gift's greeting…), with its entities. Rendered under the service label.
*/
export interface ServiceAttachedTextDto {
  text: string;
  entities: MessageEntityDto[];
}

export interface MessageServiceDto {
  kind: ServiceActionKind;
  /**
  Who performed the action — the message sender, resolved. Null for actions
  nobody performed (a channel creation, a giveaway result).
  */
  actor: ServicePeerRefDto | null;
  /**
  The other peers the action names, in Telegram's order: added users, the
  removed user, an invite-link inviter, a proximity alert's users, the new
  creator, a linked community, shared peers…
  */
  peers: ServicePeerRefDto[];
  title: string | null;
  text: string | null;
  /**
  Auto-delete period in seconds (`ttl_changed`); 0 disables the timer.
  */
  period: number | null;
  /**
  Call or group-call duration in seconds; 0/absent when Telegram gave none.
  */
  duration: number | null;
  /**
  A generic count: boosts applied, peers shared, messages refunded.
  */
  count: number | null;
  score: number | null;
  /**
  Proximity-alert distance in metres.
  */
  distance: number | null;
  /**
  Unix milliseconds: a scheduled group call or suggested post.
  */
  date: number | null;
  day: number | null;
  month: number | null;
  /**
  Amount in the currency's smallest unit, as a decimal string.
  */
  amount: string | null;
  currency: string | null;
  /**
  Telegram Stars amount, as a decimal string (already whole stars).
  */
  stars: string | null;
  photoId: string | null;
  documentId: string | null;
  giftTitle: string | null;
  message: ServiceAttachedTextDto | null;
  isVideo: boolean;
  /**
  Whether the chat is a broadcast channel (or its direct-message space),
  where Telegram words a change as a property of the channel, not a user.
  Only meaningful for `ttl_changed`.
  */
  channel: boolean;
  reason: string | null;
  status: string | null;
  closed: boolean | null;
  hidden: boolean | null;
  titleMissing: boolean;
  same: boolean | null;
  forBoth: boolean | null;
  expired: boolean | null;
  previousValue: boolean | null;
  newValue: boolean | null;
  accepted: boolean | null;
  declined: boolean | null;
  claimed: boolean | null;
  saved: boolean;
  nameHidden: boolean;
  refunded: boolean;
  converted: boolean;
  upgraded: boolean;
  unclaimed: boolean;
  days: number | null;
  winners: number | null;
  undistributed: number | null;
  completedCount: number | null;
  uncompletedCount: number | null;
}
