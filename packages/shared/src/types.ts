/**
The JSON contract shared by the worker, the Pages proxy function and the SPA:
the DTOs the bridge carries. The RPC method shapes — `RpcMethod`, each
method's parameters and results — live in `rpc-types.ts`.

There is one copy of the contract: `apps/web/src/types.ts` is a thin barrel
that re-exports these modules, so a change here reaches both ends of the
bridge without a manual mirror.
*/

import type {
  ContactMediaDto,
  DiceMediaDto,
  GameMediaDto,
  InvoiceMediaDto,
  LiveLocationMediaDto,
  LocationMediaDto,
  PaidMediaDto,
  CarriedStoryMediaDto,
  TodoMediaDto,
  VenueMediaDto,
} from './nonfile-media-types';
import type { DraftDto } from './draft-types';
import type { RichMessageDto } from './rich-types';
import type { MessageServiceDto } from './service-types';
import type { UpdateEvent } from './update-types';

export type { CallDto, CallConnectionDto, CallProtocolDto, CallState } from './call-types';
export type { DraftDto } from './draft-types';
export type { RichMessageDto } from './rich-types';
export type { MessageServiceDto, ServiceActionKind, ServiceAttachedTextDto, ServicePeerRefDto } from './service-types';
export type {
  ContactMediaDto,
  DiceMediaDto,
  GameMediaDto,
  InvoiceMediaDto,
  LiveLocationMediaDto,
  LocationMediaDto,
  PaidMediaDto,
  CarriedStoryMediaDto,
  TodoItemDto,
  TodoMediaDto,
  VenueMediaDto,
} from './nonfile-media-types';

/**
Marked Telegram peer id: users are positive, chats negative, channels `-100…`.
*/
export type PeerId = number;

export interface MeDto {
  id: number;
  firstName: string;
  lastName: string | null;
  username: string | null;
  phone: string | null;
  /**
  Opaque token identifying the current profile photo, or null. It changes
  when the photo changes and only exists to bust the `/user/avatar` cache.
  */
  photo: string | null;
}

export type ChatKind = 'user' | 'bot' | 'group' | 'supergroup' | 'channel';

/**
A peer's presence. Only a person has one — a bot, a group and a channel never
do, and Telegram hides the state of people who keep their last seen to
themselves.
*/
export type PresenceStatus = 'online' | 'offline' | 'recently' | 'within_week' | 'within_month';

export interface PresenceDto {
  status: PresenceStatus;
  /**
  Unix milliseconds of the last sighting. Only meaningful for `offline`,
  where Telegram reports the exact time; the coarser states say only "some
  time ago".
  */
  lastSeenAt: number | null;
}

/**
One entry of a chat's slash-command menu. Telegram carries the command
without its leading slash; the description is the text the bot registered.
*/
export interface BotCommandDto {
  command: string;
  description: string;
}

export interface ChatDto {
  id: PeerId;
  kind: ChatKind;
  title: string;
  username: string | null;
  /**
  Opaque token identifying the current profile photo, or null.
  */
  photo: string | null;
  /**
  Whether this chat is a forum supergroup — topics live inside it. Only a
  full (non-`min`) supergroup answers true. Optional because a cached paint
  from before forums existed carries no field, and absence reads as false.
  */
  isForum?: boolean;
  /**
  Whether the account may post in this chat: broadcast channels are
  admin-only, and a member whose send permission was revoked counts as
  blocked too.
  */
  canSendMessages: boolean;
  /**
  Whether the account may delete other people's messages in this chat: an
  administrator of a group or a channel with the `delete_messages` right, or
  its creator. The account's own messages are always deletable, so a false
  here never hides deleting one's own.
  */
  canDeleteMessages: boolean;
  /**
  Whether the account may pin messages in this chat: the creator, an
  administrator with the `pin_messages` right, or a plain member the chat's
  default rights still allow to pin. The SPA gates the message menu's
  Pin/Unpin on it; Telegram remains the backstop.
  */
  canPinMessages: boolean;
  /**
  Whether the account may leave this chat: a group or a channel the account
  has joined, and not one it created — Telegram makes a creator delete their
  own chat instead. A min peer is refused too, because its membership and
  creator flags cannot be trusted.
  */
  canLeave: boolean;
  /**
  Whether the account may delete this group or channel itself: its creator, a
  member, and not a `min` peer. Telegram gives a creator no leave — deletion
  is their only way out — while everyone else's way out is `canLeave`.
  Optional because a cached paint from before deletion existed carries no
  field, and absence reads as false.
  */
  canDeleteChat?: boolean;
  /**
  Whether the account may set this chat's auto-delete timer: either party of
  a private chat (never the account's own Saved Messages), or — in a group or
  channel — its creator or an administrator with the `change_info` right (a
  basic group's administrators always). The SPA gates the setting on it;
  Telegram remains the backstop. A `min` peer is refused, because its rights
  cannot be trusted.
  */
  canSetAutoDelete: boolean;
  /**
  Whether the account may edit this chat's profile — title, description,
  photo and (where it can carry one) public username: the creator, a basic
  group's administrator, or a channel/supergroup `change_info` administrator.
  The SPA gates the Edit Profile row on it; Telegram is the backstop. A `min`
  peer or a person/bot is always false. `canEditUsername` narrows this to
  channel-type chats; optional, so absence reads false on old paints.
  */
  canEditProfile: boolean;
  canEditUsername?: boolean;
  /**
  Whether the account may manage this chat's members: the creator, a
  `banUsers`/`addAdmins` administrator, or a basic group's administrator.
  Optional, so absence reads false on old paints.
  */
  canManageMembers?: boolean;
  /**
  Whether the account may manage this chat's invite links: the creator, an
  administrator with the `inviteUsers` right, or a basic group's
  administrator. Optional, so absence reads false on old paints.
  */
  canManageInviteLinks?: boolean;
  /**
  Whether the account may manage this forum supergroup's topics: its
  creator, or an administrator holding the `manageTopics` right. Optional,
  so absence reads false on old paints.
  */
  canManageTopics?: boolean;
  /**
  Whether the account has blocked this peer. Only a user carries the state;
  a group or channel always answers false. Optional because a cached paint
  from before blocking existed carries no field, and absence reads as false.
  */
  blocked?: boolean;
  /**
  Whether the account may block this peer: a person or a bot the account is
  not itself, held as a full peer. The SPA gates Block/Unblock on it;
  Telegram remains the backstop.
  */
  canBlock: boolean;
  /**
  The peer's presence, or null when it has none (a bot, a group, a channel)
  or when Telegram did not tell us.
  */
  presence: PresenceDto | null;
}

/**
A peer's profile: what the chat list does not carry.

The chat summary is a line in a list; the profile is the peer itself. A
person brings a bio, a group or a channel brings a description and a member
count, so the fields only one of them has are null for the other.
*/
export interface ProfileDto {
  id: PeerId;
  kind: ChatKind;
  /**
  The display name: a person's name, a chat's title.
  */
  title: string;
  username: string | null;
  /**
  The "about" text: a person's bio, a group's or channel's description.
  */
  about: string | null;
  /**
  Opaque token identifying the current profile photo, or null. It changes
  when the photo changes and only exists to bust the `/user/avatar` cache.
  */
  photo: string | null;
  /**
  How many members a group or a channel has; null for a person, and for a
  basic group, which Telegram does not count.
  */
  membersCount: number | null;
  /**
  Auto-delete period for new messages in this chat, in seconds: `0` when the
  timer is off, or null when Telegram did not carry one on the full peer
  (the dialog read may still carry the value the list folded in).
  */
  autoDeletePeriodSeconds: number | null;
  /**
  Whether the account has blocked this peer, as the full peer carries it.
  Only a person has one; a group or channel answers false.
  */
  blocked?: boolean;
}

/**
Kinds of rich-text entity the bridge forwards. Mirrors mtcute's
`MessageEntityKind`; the SPA styles the ones it knows and falls back to plain
text for the rest.
*/
export type MessageEntityKind =
  | 'bold'
  | 'italic'
  | 'underline'
  | 'strikethrough'
  | 'spoiler'
  | 'code'
  | 'pre'
  | 'blockquote'
  | 'text_link'
  | 'url'
  | 'email'
  | 'phone_number'
  | 'mention'
  | 'hashtag'
  | 'cashtag'
  | 'bot_command'
  | 'text_mention'
  | 'emoji'
  | 'date_time'
  | 'bank_card'
  | 'ton_address'
  | 'diff_insert'
  | 'diff_delete'
  | 'diff_replace'
  | 'subscript'
  | 'superscript'
  | 'marked'
  | 'image'
  | 'unknown';

/**
One formatting or link span inside a message text.

`offset`/`length` are UTF-16 code units — the same indexing JS strings use, so
the SPA slices `text` directly.
*/
export interface MessageEntityDto {
  offset: number;
  length: number;
  kind: MessageEntityKind;
  /**
  `text_link` only: where the span points.
  */
  url?: string;
  /**
  `pre` only: the code block's language, when known.
  */
  language?: string;
  /**
  `text_mention` only: the mentioned user's id.
  */
  userId?: PeerId;
  /**
  `image` only (a rich-text inline image): the decimal document id the engine
  resolved inside the rich message, streamed through `/user/file` like any
  other rich document. The span covers one placeholder character, which the
  SPA swaps for the image when it can resolve this id.
  */
  documentId?: string;
  /**
  `image` only: the inline image's size anchors in CSS pixels, when known.
  */
  width?: number;
  height?: number;
}

/**
One reaction aggregate on a message.
*/
export interface MessageReactionDto {
  /**
  Unicode emoji (paid reactions are `⭐`), or `null` for a custom emoji.
  */
  emoji: string | null;
  /**
  Decimal document id of a custom emoji reaction, else `null`.
  */
  customEmojiId: string | null;
  count: number;
  /**
  Whether the current user is one of the reactors.
  */
  chosen: boolean;
}

/**
One answer of a poll message.

`voters` and `correct` are only known once Telegram has shared the poll's
results with this account (after answering a quiz, or when the poll does not
hide them); `null` means "not available yet", which is not the same as zero
voters.
*/
export interface MessagePollAnswerDto {
  text: string;
  voters: number | null;
  chosen: boolean;
  /**
  Quizzes only: whether this is the correct answer; null while unknown.
  */
  correct: boolean | null;
}

/**
A poll message.

Polls are media in MTProto, but they carry no file, so they ride beside
`media` instead of inside it. `id` is the decimal poll id Telegram uses to
recognise the poll across updates.
*/
export interface MessagePollDto {
  /**
  Decimal string of Telegram's 64-bit poll id.
  */
  id: string;
  question: string;
  answers: MessagePollAnswerDto[];
  /**
  Total number of voters, when the results are known.
  */
  totalVoters: number | null;
  closed: boolean;
  quiz: boolean;
  /**
  Whether the poll accepts several answers at once.
  */
  multiple: boolean;
  /**
  Whether retracting (or changing) a vote is disabled.
  */
  revotingDisabled: boolean;
  /**
  Whether the results stay hidden until the poll closes.
  */
  hideResultsUntilClose: boolean;
  /**
  Quiz only: the explanation shown after answering, when Telegram sent one.
  */
  solution: string | null;
}

/**
Telegram's requested emphasis for an inline-keyboard button.
*/
export type MessageButtonStyle = 'primary' | 'danger' | 'success';

/**
One button of a message's inline keyboard, or of a rich post's button row.

The `kind` says what a press does. Callback buttons carry their opaque payload
as base64 (JSON has no byte string); URL, web view and copy buttons carry what
they open or place on the clipboard. The remaining kinds are carried so the UI
can show them as disabled instead of silently dropping them.

`link` is Telegram's link-styled rich button (`richButtonStyle.link`): the press
is unchanged, only the presentation — text rather than a filled pill. Only a
rich post can set it, so an absent flag means an ordinary button.
*/
export type MessageButtonDto = {
  text: string;
  style: MessageButtonStyle | null;
  link?: boolean;
} & (
  | {
      kind: 'callback';
      /**
      Base64 of the button's callback payload, exactly as Telegram sent it.
      */
      data: string;
      /**
      Whether Telegram asks for the account's 2FA password before forwarding
      the press.
      */
      requiresPassword: boolean;
    }
  | { kind: 'url'; url: string }
  | { kind: 'webview'; url: string }
  | { kind: 'copy'; copyText: string }
  | { kind: 'switch_inline'; query: string; samePeer: boolean }
  | { kind: 'url_auth'; url: string }
  | { kind: 'user_profile'; userId: PeerId }
  | { kind: 'game' }
  | { kind: 'pay' }
  | { kind: 'disabled' }
);

/**
A message's inline keyboard: button rows in Telegram's order. Reply keyboards
(and force-reply/hide markups) do not render under the bubble; the chat's
current one rides in `MessageDto.replyKeyboard`.
*/
export interface MessageMarkupDto {
  rows: MessageButtonDto[][];
}

/**
One button of a reply keyboard — the custom keyboard a bot shows in place of
the composer. Text buttons send their text as a message; a web view button
opens a Mini App; the remaining kinds are carried so the UI can show them
disabled instead of silently dropping them.
*/
export type MessageReplyKeyboardButtonDto = {
  text: string;
  style: MessageButtonStyle | null;
} & (
  | { kind: 'text' }
  | { kind: 'webview'; url: string }
  | { kind: 'request_phone' }
  | { kind: 'request_geo' }
  | { kind: 'request_poll' }
  | { kind: 'request_peer' }
  | { kind: 'unsupported' }
);

/**
The reply markup a message carries, as the composer sees it: a custom keyboard
shown above the composer, its removal, or a request to reply to the message.

The keyboard belongs to the chat, not to the bubble: the chat shows the markup
of its newest message that carries one, so the SPA derives the active keyboard
from the thread.
*/
export type MessageReplyKeyboardDto =
  | {
      kind: 'keyboard';
      /**
      Button rows in Telegram's order.
      */
      rows: MessageReplyKeyboardButtonDto[][];
      /**
      Whether Telegram asks the keyboard to hide once a button has been pressed.
      */
      oneTime: boolean;
      /**
      Placeholder Telegram wants the composer to show while the keyboard is
      active, or null to keep the composer's own.
      */
      placeholder: string | null;
    }
  | { kind: 'hide' }
  | { kind: 'force_reply'; placeholder: string | null };

/**
The message a message replies to, mapped from Telegram's reply header.

Same-chat headers carry only the message id, so the SPA resolves the sender
and snippet from the loaded thread; the engine fills them in when the original
sits outside the page it just read. Cross-chat headers carry the sender, date
and (sometimes) a media descriptor, but their text usually only exists when
the reply quotes a fragment explicitly.
*/
export interface MessageReplyDto {
  /**
  Where the replied-to message lives.
  */
  origin: 'same_chat' | 'other_chat' | 'private';
  /**
  Id of the replied-to message in its chat; null for private-thread replies.
  */
  messageId: number | null;
  /**
  Marked id of the chat the replied-to message lives in (cross-chat replies only).
  */
  chatId: PeerId | null;
  /**
  The replied-to message's sender name, when known: named by a cross-chat
  header, or read from an original outside the loaded page.
  */
  senderName: string | null;
  /**
  Whether the replied-to message was sent by this account. The reply header
  itself never says; a resolved original fills the real value, so an own quote
  can say "You".
  */
  outgoing: boolean;
  /**
  Unix milliseconds of the replied-to message, when known.
  */
  date: number | null;
  /**
  Explicit quote text, the text the header carried, or the resolved original's
  text; empty when none is present.
  */
  text: string;
  /**
  Rich-text spans of `text` (empty when the reply has none).
  */
  entities: MessageEntityDto[];
  /**
  Kind of the replied-to message's media, when known: embedded by a cross-chat
  header, or read from an original outside the loaded page.
  */
  mediaKind: MessageMediaKind | null;
  /**
  Whether the reply quotes a fragment of the replied-to message.
  */
  quote: boolean;
}

/**
Channel posts keep their replies in the channel's linked discussion group;
Telegram's `replies` header is the post's pointer into that group.
*/
export interface MessageCommentsDto {
  /**
  Whether the post has a comments section (telegram's `comments` flag).
  */
  hasComments: boolean;
  /**
  Total number of comments in the thread.
  */
  count: number;
  /**
  Marked id of the linked discussion group, when the post names one.
  */
  discussionChatId: PeerId | null;
}

/**
Where a forwarded message came from, mapped from Telegram's forward header.

`senderId`/`senderName` are who Telegram credits as the origin: a user, a
channel, or a hidden sender whose name the header carries instead of an id.
`fromChatId`/`fromMessageId` point at the original message for saved-messages
forwards and channel posts.
*/
export interface MessageForwardDto {
  /**
  Marked id of the original sender (a user or a channel); null when the header
  hides it or names no id.
  */
  senderId: PeerId | null;
  /**
  The origin's display name for the "Forwarded from …" header; a hidden
  forward's chosen name, when the header carries one.
  */
  senderName: string | null;
  /**
  The origin's public username, when it has one; lets the SPA hand an origin
  outside its loaded dialogs to the installed app by username.
  */
  senderUsername: string | null;
  /**
  Unix milliseconds of the original message's date.
  */
  date: number;
  /**
  Marked id of the chat the original message lived in (saved-messages
  forwards only); null otherwise.
  */
  fromChatId: PeerId | null;
  /**
  Id of the original message in its source chat, when the header carries it.
  */
  fromMessageId: number | null;
  /**
  The original channel post's author signature, when set.
  */
  signature: string | null;
}

export interface MessageDto {
  id: number;
  chatId: PeerId;
  /**
  Album membership: messages sharing a non-null `groupedId` are one album and
  render as one bubble. Decimal string of Telegram's 64-bit group id.
  */
  groupedId: string | null;
  /**
  The forum topic this message belongs to: null outside a forum supergroup,
  `1` for the General topic, and the topic's opening-message id above that.
  Optional because a cached paint from before topics existed carries no
  field; absence then reads as null.
  */
  topicId?: number | null;
  senderId: PeerId | null;
  senderName: string | null;
  /**
  Opaque token identifying the sender's current profile photo, or null. It
  changes when the photo changes and only exists to bust the `/user/avatar`
  cache.
  */
  senderPhoto: string | null;
  outgoing: boolean;
  /**
  Unix milliseconds.
  */
  date: number;
  /**
  Whether Telegram currently holds this message pinned in its chat, which is
  what makes the menu offer Unpin instead of Pin.
  */
  pinned: boolean;
  /**
  Unix milliseconds of the last edit, or null when the message was never
  edited or Telegram marked the edit as hidden (`edit_hide`, as it does for
  reaction changes). The SPA renders its "Edited" marker from this alone.
  */
  editDate: number | null;
  /**
  The message's text or media caption. Service messages carry no text of their own; the bridge fills this with an English fallback label and the SPA renders the service action localised instead.
  */
  text: string;
  /**
  The service action this message records, or null otherwise. Optional so older bridges, fixtures and cache paints stay valid; the engine always names it explicitly.
  */
  serviceAction?: MessageServiceDto | null;
  /**
  Rich-text spans of `text` (empty when the message has none).
  */
  entities: MessageEntityDto[];
  /**
  Telegram rich-message content, when the post carried `richMessage` instead of text or media. Optional like the service action above.
  */
  rich?: RichMessageDto | null;
  /**
  Reaction aggregates, most relevant first (empty when the message has none).
  */
  reactions: MessageReactionDto[];
  service: boolean;
  /**
  The message's downloadable media, or null for text/service messages and non-file media (polls and link previews ride beside it).
  */
  media: MessageMediaDto | null;
  /**
  The message's link preview (`messageMediaWebPage`), or null when it has none. Its photo is served through `/user/file`, like any other media.
  */
  webPage: MessageWebPageDto | null;
  /**
  The message's poll, or null when it is not a poll message.
  */
  poll: MessagePollDto | null;
  /**
  The message's inline keyboard, or null when it has none.
  */
  markup: MessageMarkupDto | null;
  /**
  The reply keyboard (or its removal) this message carries, or null when it carries none. The chat's active keyboard is the newest message's, so the SPA derives it from the thread.
  */
  replyKeyboard: MessageReplyKeyboardDto | null;
  /**
  The message this one replies to, or null for a plain message.
  */
  reply: MessageReplyDto | null;
  /**
  Where this message was forwarded from, or null for an original message.
  */
  forward: MessageForwardDto | null;
  /**
  Channel-post view count, or null when Telegram reports none: the message
  does not live in a channel, or the post is too fresh to have been counted.
  */
  views: number | null;
  /**
  Channel-post comments metadata, or null for messages without a thread.
  */
  comments: MessageCommentsDto | null;
}

/**
Kinds of user-visible media the bridge carries. `animation` is Telegram's
GIF-style silent video.

`widget` is a mini-HTML document (since layer 233): the engine carries its compressed
payload and flags, and the SPA inflates and renders it in the official sandbox.
It has no file of its own, so `/user/file` does not serve it.

The kinds after `document` that are not files (`location`, `live_location`,
`venue`, `contact`, `dice`, `game`, `invoice`, `todo`, `paid`, `story`) carry
their data in the matching payload field on {@link MessageMediaDto} and
render as read-only cards; `/user/file` does not serve them either.

`unsupported` is not a media type of its own: it names a payload this client's
MTProto layer is too old to read, or one the SPA cannot render. Telegram answers
a media type newer than the advertised layer with `messageMediaUnsupported` and
blanks its caption, so the DTO keeps the message addressable and the UI renders
a labelled card with a link to the post in Telegram.
*/
export type MessageMediaKind =
  | 'photo'
  | 'video'
  | 'animation'
  | 'audio'
  | 'voice'
  | 'sticker'
  | 'document'
  | 'widget'
  | 'location'
  | 'live_location'
  | 'venue'
  | 'contact'
  | 'dice'
  | 'game'
  | 'invoice'
  | 'todo'
  | 'paid'
  | 'story'
  | 'unsupported';

/**
The bridge shape of a Telegram Widget. All bytes and 64-bit numbers are
 JSON-safe: the HTML is a zlib (RFC 1950) stream carried as base64 and inflated
 in the browser, and ids/hashes are decimal strings.

 The SPA renders widgets read-only in this pass. The state and request fields
 are carried so a message stays self-describing when interactivity lands; the
 sandbox refuses every request while no `onRequest` is installed.
*/
export interface WidgetMediaDto {
  /**
  zlib-compressed mini-HTML, base64-encoded.
  */
  payload: string;
  /**
  Logical CSS pixels; `0` means auto on that axis.
  */
  width: number;
  height: number;
  /**
  Whether this message is a forwarded copy of the widget.
  */
  isCopy: boolean;
  /**
  Whether the bot allowed requests on a tap.
  */
  canQuery: boolean;
  /**
  Whether the bot allowed requests without a tap.
  */
  canQueryInBackground: boolean;
  /**
  The shared widget object's id, when the widget is a shared one.
  */
  widgetId: string | null;
  /**
  The shared state as of this message, at most 1024 UTF-8 bytes.
  */
  publicData: string | null;
  /**
  The per-message state, never carried by a forwarded copy.
  */
  chatData: string | null;
  /**
  Hash of `publicData`, for a future shared-state read.
  */
  publicDataHash: string | null;
}

/**
One streamable variant of a video. `index` is the selector for `/user/file`
(`quality=<index>`): `0` is the primary document, `1..n` are Telegram's
alternative qualities ordered from the highest resolution down, with
same-resolution codecs collapsed to one. Telegram's non-video alt documents
(HLS manifests, storyboards) are not variants. The engine resolves it
server-side; the client never carries file references.
*/
export interface VideoQualityDto {
  index: number;
  width: number | null;
  height: number | null;
  /**
  Byte size when known.
  */
  size: number | null;
  /**
  Codec hint (e.g. `avc1`, `vp9`/`av01` via the container), when Telegram
  reports it.
  */
  codec: string | null;
}

export interface MessageMediaDto {
  /**
  The media kind. `unsupported` carries every field null: there is nothing to
  download, and the UI shows the placeholder card instead.
  */
  kind: MessageMediaKind;
  /**
  Original file name for documents; null for photos.
  */
  fileName: string | null;
  /**
  MIME type as sent by the uploader, when known.
  */
  mime: string | null;
  /**
  Size in bytes, when known.
  */
  size: number | null;
  width: number | null;
  height: number | null;
  /**
  Duration in seconds for videos/audio/voice.
  */
  duration: number | null;
  /**
  The emoji Telegram associates with a sticker, used for the chat list's
  preview line. Absent for every other media kind.
  */
  emoji?: string;
  /**
  Streamable video variants, primary first, when the video has alternatives.
  Present only for non-animation videos with at least two variants; omitted
  otherwise, so the UI shows no quality selector and playback behaves as before.
  */
  qualities?: VideoQualityDto[];
  /**
  The widget document and the flags the server sent with it. Present only
  when `kind === 'widget'`; the SPA inflates the payload in the browser
  rather than asking the engine for the HTML.
  */
  widget?: WidgetMediaDto;
  /**
  The geo point. Present only when `kind === 'location'`.
  */
  location?: LocationMediaDto;
  /**
  The live geo point and its expiry. Present only when
  `kind === 'live_location'`.
  */
  liveLocation?: LiveLocationMediaDto;
  /**
  The named place. Present only when `kind === 'venue'`.
  */
  venue?: VenueMediaDto;
  /**
  The shared contact card. Present only when `kind === 'contact'`.
  */
  contact?: ContactMediaDto;
  /**
  The dice roll. Present only when `kind === 'dice'`.
  */
  dice?: DiceMediaDto;
  /**
  The game card. Present only when `kind === 'game'`.
  */
  game?: GameMediaDto;
  /**
  The invoice product card. Present only when `kind === 'invoice'`.
  */
  invoice?: InvoiceMediaDto;
  /**
  The to-do list at its sent state. Present only when `kind === 'todo'`.
  */
  todo?: TodoMediaDto;
  /**
  The paid-media price card. Present only when `kind === 'paid'`.
  */
  paid?: PaidMediaDto;
  /**
  The story carried inside a message. Present only when `kind === 'story'`.
  */
  story?: CarriedStoryMediaDto;
}

/**
A link preview: the page Telegram resolved for a URL in a message.

The card is Telegram's own copy of the page — the browser never fetches the
page or its image, so opening a chat leaks nothing to the linked site until the
card is opened. `photo` is the preview image; its `id` is only the
cache-busting token for `/user/file`.
*/
export interface MessageWebPageDto {
  /**
  The page URL the card opens; only `http(s)` URLs are carried.
  */
  url: string;
  /**
  The shortened URL Telegram displays, e.g. `example.com/article`.
  */
  displayUrl: string;
  /**
  The site's name (`og:site_name` or the domain), when Telegram sent one.
  */
  siteName: string | null;
  /**
  The page title (`og:title` or `<title>`), when Telegram resolved one.
  */
  title: string | null;
  /**
  The page description, or the author Telegram supplies as its fallback.
  */
  description: string | null;
  /**
  Telegram's layout hint: `small` keeps the thumbnail beside the text,
  `large` puts it above; `default` leaves it to the client.
  */
  displaySize: 'small' | 'large' | 'default';
  /**
  The preview photo's dimensions and cache-busting id, or null when the page
  has no photo (or only a stripped thumbnail).
  */
  photo: {
    /**
    The photo's Telegram id; `/user/file` ignores it and it only changes the
    browser's cache key when the preview photo changes.
    */
    id: string;
    width: number;
    height: number;
  } | null;
}

/**
Media kinds `POST /user/upload` accepts. The SPA maps the file's MIME onto one
of these; the engine never guesses from bytes.
*/
export type UploadKind = 'photo' | 'video' | 'animation' | 'voice' | 'document';

/**
The longest voice message the client records and the bridge accepts, in
seconds. The recorder stops at it, and `parseUploadSpec` refuses a declared
duration beyond it, so neither side can spend an upload on a note that will
not be sent.
*/
export const VOICE_MAX_SECONDS = 300;

export interface DialogDto {
  chat: ChatDto;
  lastMessage: DialogMessageDto | null;
  unread: number;
  /**
  Id of the last read incoming message; incoming messages after it are the
  unread ones. The SPA opens a chat at this watermark instead of the bottom.
  */
  readInboxMaxId: number;
  /**
  Id of the last outgoing message the peer has read. The SPA shows a single
  check for sent messages and a double check up to this watermark.
  */
  readOutboxMaxId: number;
  pinned: boolean;
  muted: boolean;
  /**
  When a timed mute expires, in unix seconds, or null when the mute is
  permanent (or there is none). Optional because a cached chat-list paint
  from before timed mutes existed carries no field; absence then reads
  through `muted` alone, as a permanent mute.
  */
  muteUntil?: number | null;
  /**
  Whether the reader manually marked this chat as unread: Telegram's own
  `unread_mark`, which stands beside a genuine unread count rather than
  inside it. A marked chat has nothing unread, so the badge shows one
  message for it. Optional because a cached chat-list paint from before
  the mark existed carries no field; absence then reads as unmarked.
  */
  unreadMarked?: boolean;
  /**
  The unsent draft Telegram holds for this chat, or null when there is none.
  The list renders it as the row's preview; the thread restores it into the
  composer. A draft on a peer the list does not carry (a comment in progress
  in a discussion group) rides `getDrafts` instead. Optional because a
  cached chat-list snapshot from before drafts existed carries no field.
  */
  draft?: DraftDto | null;
  /**
  Whether the chat sits in the account's archive — Telegram's peer folder 1.
  The main list holds the chats in folder 0, and the archive the ones in
  folder 1; a chat is in exactly one of them.
  */
  archived: boolean;
  /**
  Auto-delete period for new messages in this chat, in seconds: `0` when the
  timer is off, or null when the dialog read did not carry one (a freshly
  cached paint from an older bridge, or a chat whose timer was never set
  explicitly).
  */
  autoDeletePeriodSeconds: number | null;
}

/**
The chat list's view of a dialog's last message.

A trimmed {@link MessageDto}: the list renders a preview, a timestamp and a
media or poll label, and nothing else. Carrying the full message would put
every dialog's entities, reactions, inline markup and nested reply quote into
the chat-list payload — for a hundred dialogs, that is the bulk of the
response and the bulk of the browser's parse.
*/
export interface DialogMessageDto {
  id: number;
  /**
  Unix milliseconds.
  */
  date: number;
  text: string;
  media: MessageMediaDto | null;
  poll: MessagePollDto | null;
  outgoing: boolean;
  service: boolean;
  /**
  The service action, when the previewed message is a service message, so the chat list can preview it localised. Optional like the full message's.
  */
  serviceAction?: MessageServiceDto | null;
  /**
  Album membership: messages sharing a non-null `groupedId` are one album and count once towards the unread badge. Decimal string of Telegram's 64-bit group id.
  */
  groupedId: string | null;
  /**
  The forum topic this message belongs to: null outside a forum supergroup,
  `1` for the General topic, and the topic's opening-message id above that.
  Optional like the full message's, for the same cached paints.
  */
  topicId?: number | null;
}

/**
A sticker the picker can show and send.

`id` is the decimal document id, and it is the only name the SPA uses: the
engine keeps the document itself — access hash and file reference included — in
a memory registry, so the browser never carries a file reference and the bytes
route resolves server-side. `version` busts the preview cache when Telegram
replaces the document.
*/
export interface StickerDto {
  /**
  Decimal document id of the sticker.
  */
  id: string;
  /**
  The sticker's alt emoji, or null when Telegram sent none.
  */
  emoji: string | null;
  kind: 'static' | 'animated' | 'video';
  width: number;
  height: number;
  /**
  Opaque token identifying this document revision; the preview URL's cache
  buster.
  */
  version: string;
}

/**
One sticker pack.

A brief set (`stickers` empty) is what the library lists; opening a pack reads
it in full. `accessHash` is the other half of Telegram's `inputStickerSetID`,
and it lets a send recover a document after the engine's registry went cold.
*/
export interface StickerSetDto {
  /**
  Decimal id of the sticker set.
  */
  id: string;
  /**
  Decimal access hash, as Telegram's `inputStickerSetID` expects it.
  */
  accessHash: string;
  shortName: string;
  title: string;
  kind: 'sticker' | 'emoji' | 'mask';
  /**
  How many stickers the pack holds, from Telegram's own count.
  */
  count: number;
  /**
  Whether the account has the pack installed.
  */
  installed: boolean;
  /**
  The pack's cover sticker, or null when Telegram sent none.
  */
  thumb: StickerDto | null;
  /**
  The stickers themselves, in Telegram's order; empty for a brief set.
  */
  stickers: StickerDto[];
}

/**
What the picker opens with: the account's recent and saved stickers, and the
installed packs as brief sets.
*/
export interface StickerLibraryDto {
  recent: StickerDto[];
  faved: StickerDto[];
  sets: StickerSetDto[];
}

export type { UpdateEvent } from './update-types';

/**
Messages the SPA sends over the updates socket.
*/
export type ClientSocketMessage =
  | { type: 'hello' }
  | { type: 'ping' }
  | {
      type: 'call_signaling';
      /**
      The call the packet belongs to, as its decimal id.
      */
      callId: string;
      /**
      The opaque packet, base64.
      */
      data: string;
    };

/**
Messages the session engine sends over the updates socket.
*/
export type ServerSocketMessage =
  | { type: 'ready' }
  | { type: 'pong' }
  | {
      type: 'error';
      /**
      A sentence the app shows as it arrived: the engine never puts a raw
      exception message in this frame.
      */
      message: string;
      /**
      The engine's coarse error code, when the failure carried one.
      */
      code?: string;
    }
  | { type: 'update'; update: UpdateEvent };

/**
Login phases of the session engine.

`scanned` is the window between the phone approving the QR code and the
server either completing the login or asking for the 2FA password.
`code` is the phone-number flow: a login code was sent and is awaited.
*/
export type LoginPhase = 'unauthorized' | 'qr' | 'scanned' | 'code' | 'password' | 'authorized' | 'error';

export interface EngineStateDto {
  phase: LoginPhase;
  authorized: boolean;
  me: MeDto | null;
  /**
  Present while `phase` is `qr`/`scanned`.
  */
  qrUrl?: string;
  /**
  Unix milliseconds at which `qrUrl` stops being valid.
  */
  qrExpires?: number;
  /**
  The phone number the `code`/`password` phases belong to.
  */
  phone?: string;
  /**
  How the login code was delivered on `phase: 'code'` — `app`, `sms`, `call`, …
  */
  codeType?: string;
  /**
  Set after the server rejected a login code.
  */
  codeInvalid?: boolean;
  /**
  Set after the server rejected a 2FA password.
  */
  passwordInvalid?: boolean;
  /**
  Present when `phase` is `error`.
  */
  error?: string;
}
