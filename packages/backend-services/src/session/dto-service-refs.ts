import type { Message, Peer, tl } from '@mtcute/core';
import type { StarGift } from '@mtcute/core';
import type { StarGiftUnique } from '@mtcute/core';
import type { MessageEntityDto, MessageServiceDto, ServiceActionKind, ServiceAttachedTextDto, ServicePeerRefDto } from '../types';

/**
Peer resolution and raw-action fallback for `dto-service.ts`.

Names resolve through the message's own `PeersIndex` — the context mtcute
parsed the message with — and a peer it no longer knows keeps `name: null`
for the SPA to word around. The raw fallback covers the constructors
mtcute's mapper answers `null` for, so every service message ends up with a
DTO (`unsupported` at worst, never nothing).
*/

export function base(kind: ServiceActionKind, actor: ServicePeerRefDto | null): MessageServiceDto {
  return {
    kind,
    actor,
    peers: [],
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
  };
}

/**
The constructors mtcute's mapper answers `null` for, read off the raw
message: empty actions, secure values, conference calls, and the
conditional cases (a suggested photo Telegram already dropped, a gift
variant this layer cannot read). Anything else is named `unsupported` with
its TL constructor kept in `text` for the fallback label.
*/
export function fromRawAction(message: Message, actor: ServicePeerRefDto | null): MessageServiceDto {
  const raw = message.raw;
  if (raw._ !== 'messageService') return base('unsupported', actor);
  const act = raw.action;
  switch (act._) {
    case 'messageActionEmpty': {
      return base('empty', actor);
    }
    case 'messageActionSecureValuesSent': {
      const dto = base('secure_values_sent', actor);
      dto.count = act.types.length;
      return dto;
    }
    case 'messageActionSecureValuesSentMe': {
      const dto = base('secure_values_sent_me', actor);
      dto.count = act.values.length;
      return dto;
    }
    case 'messageActionConferenceCall': {
      const dto = base('conference_call', actor);
      dto.isVideo = act.video ?? false;
      dto.duration = act.duration ?? null;
      dto.declined = act.missed ?? null;
      dto.peers = (act.otherParticipants ?? []).map((peer) => rawPeerRef(message, peer));
      return dto;
    }
    case 'messageActionSuggestProfilePhoto': {
      return base('photo_suggested', actor);
    }
    case 'messageActionGeoProximityReached': {
      const dto = base('geo_proximity', actor);
      dto.distance = act.distance;
      dto.peers = [rawPeerRef(message, act.fromId), rawPeerRef(message, act.toId)];
      return dto;
    }
    case 'messageActionSetChatTheme': {
      return base('theme_changed_unique', actor);
    }
    case 'messageActionStarGift': {
      return base('star_gift_sent', actor);
    }
    case 'messageActionStarGiftUnique': {
      return base('star_gift_transferred', actor);
    }
    case 'messageActionStarGiftPurchaseOffer': {
      const dto = base('star_gift_purchase_offer', actor);
      dto.date = act.expiresAt * 1000;
      fillStarsAmount(dto, act.price);
      return dto;
    }
    case 'messageActionStarGiftPurchaseOfferDeclined': {
      const dto = base('star_gift_purchase_offer_declined', actor);
      dto.expired = act.expired ?? null;
      return dto;
    }
    default: {
      const dto = base('unsupported', actor);
      dto.text = act._;
      return dto;
    }
  }
}

export function isChannelChat(message: Message): boolean {
  const chat = message.chat;
  return chat.type === 'chat' && (chat.chatType === 'channel' || chat.chatType === 'monoforum');
}

export function actorRef(message: Message, senderName: string | null): ServicePeerRefDto | null {
  const sender = message.sender as Peer | null;
  if (sender === null || sender.id === 0) return null;
  return { id: sender.id, name: senderName ?? sender.displayName ?? null };
}

export function peerRef(peer: Peer): ServicePeerRefDto {
  return { id: peer.id, name: peer.displayName ?? null };
}

export function userRef(message: Message, id: number): ServicePeerRefDto {
  const raw = message._peers.users.get(id);
  return { id, name: raw ? usernameOf(raw) : null };
}

export function chatRef(message: Message, id: number): ServicePeerRefDto {
  const raw = message._peers.chats.get(id);
  return { id, name: raw ? chatName(raw) : null };
}

export function channelRef(message: Message, id: number): ServicePeerRefDto {
  return { id: -1_000_000_000_000 - id, name: chatRef(message, id).name };
}

export function markedRef(message: Message, id: number): ServicePeerRefDto {
  if (id > 0) return userRef(message, id);
  if (id <= -1_000_000_000_000) return channelRef(message, -(id + 1_000_000_000_000));
  return chatRef(message, -id);
}

export function rawPeerRef(message: Message, peer: tl.TypePeer): ServicePeerRefDto {
  switch (peer._) {
    case 'peerUser': {
      return userRef(message, peer.userId);
    }
    case 'peerChat': {
      return chatRef(message, peer.chatId);
    }
    case 'peerChannel': {
      return channelRef(message, peer.channelId);
    }
    default: {
      return { id: 0, name: null };
    }
  }
}

export function requestedPeerRef(message: Message, peer: tl.TypeRequestedPeer): ServicePeerRefDto {
  switch (peer._) {
    case 'requestedPeerUser': {
      return userRef(message, peer.userId);
    }
    case 'requestedPeerChat': {
      return chatRef(message, peer.chatId);
    }
    case 'requestedPeerChannel': {
      return channelRef(message, peer.channelId);
    }
    default: {
      return { id: 0, name: null };
    }
  }
}

function usernameOf(raw: tl.TypeUser): string | null {
  if (raw._ !== 'user') return null;
  const name = [raw.firstName ?? '', raw.lastName ?? '']
    .filter((part) => part.length > 0)
    .join(' ')
    .trim();
  return name.length > 0 ? name : null;
}

function chatName(raw: tl.TypeChat): string | null {
  if (raw._ === 'chat' || raw._ === 'channel') return raw.title;
  return null;
}

export function fillStarGift(dto: MessageServiceDto, gift: StarGift): void {
  dto.giftTitle = gift.title;
  dto.documentId = gift.sticker.raw.id.toString();
}

export function fillUniqueGift(dto: MessageServiceDto, gift: StarGiftUnique): void {
  dto.giftTitle = gift.title;
}

export function fillStarsAmount(dto: MessageServiceDto, price: tl.TypeStarsAmount): void {
  dto.amount = price.amount.toString();
  if (price._ === 'starsTonAmount') {
    dto.currency = 'TON';
  } else {
    dto.currency = 'XTR';
    dto.stars = price.amount.toString();
  }
}

export function attachedText(
  input: { text: string; entities?: readonly tl.TypeMessageEntity[] } | null | undefined,
): ServiceAttachedTextDto | null {
  if (!input) return null;
  return { text: input.text, entities: (input.entities ?? []).map(rawEntityDto) };
}

const ENTITY_KINDS: Record<string, MessageEntityDto['kind']> = {
  messageEntityBold: 'bold',
  messageEntityItalic: 'italic',
  messageEntityUnderline: 'underline',
  messageEntityStrikethrough: 'strikethrough',
  messageEntitySpoiler: 'spoiler',
  messageEntityCode: 'code',
  messageEntityPre: 'pre',
  messageEntityBlockquote: 'blockquote',
  messageEntityTextUrl: 'text_link',
  messageEntityUrl: 'url',
  messageEntityEmail: 'email',
  messageEntityPhoneNumber: 'phone_number',
  messageEntityMention: 'mention',
  messageEntityHashtag: 'hashtag',
  messageEntityCashtag: 'cashtag',
  messageEntityBotCommand: 'bot_command',
  messageEntityMentionName: 'text_mention',
  messageEntityCustomEmoji: 'emoji',
  messageEntityDate: 'date_time',
  messageEntityBankCard: 'bank_card',
  messageEntityTonAddress: 'ton_address',
  messageEntitySubscript: 'subscript',
  messageEntitySuperscript: 'superscript',
  messageEntityMarked: 'marked',
};

/**
A raw TL entity onto the wire shape. Attached texts arrive as raw TL (mtcute
only parses the entities of ordinary message text), so the kind comes from
the constructor name and the three parameterised kinds the SPA styles keep
their parameter.
*/
function rawEntityDto(entity: tl.TypeMessageEntity): MessageEntityDto {
  const shaped = entity as unknown as { offset?: number; length?: number; url?: string; language?: string; userId?: number };
  const dto: MessageEntityDto = {
    offset: shaped.offset ?? 0,
    length: shaped.length ?? 0,
    kind: ENTITY_KINDS[entity._] ?? 'unknown',
  };
  if (dto.kind === 'text_link' && shaped.url !== undefined) dto.url = shaped.url;
  if (dto.kind === 'pre' && shaped.language !== undefined) dto.language = shaped.language;
  if (dto.kind === 'text_mention' && shaped.userId !== undefined) dto.userId = shaped.userId;
  return dto;
}
