import type { MessageMedia } from '@mtcute/core';
import type { MessageMediaDto } from '../types';
import { toChatDto } from './dto-chat';

/**
Maps mtcute's non-file media onto the bridge's shapes.

Geo points, contacts, dice, games, invoices, to-do lists, paid media and
carried stories are data, not files: there is nothing for `/user/file` to
stream, so the DTO carries the payload itself (see `nonfile-media-types`)
and every other field the null base. `dto.ts` delegates here from its
default branch, keeping the file-media switch and this one apart so each
stays readable — and under the god-file cap.

Anything mtcute parses into neither list (a giveaway post, say) answers
null, and the message keeps the labelled unsupported card it had before.
*/

function base(kind: MessageMediaDto['kind']): MessageMediaDto {
  return { kind, fileName: null, mime: null, size: null, width: null, height: null, duration: null };
}

/**
Telegram sends a zero accuracy radius when it sent none; the DTO says null
so the SPA never renders a spurious "0 m" ring.
*/
function radiusOf(radius: number): number | null {
  return radius > 0 ? radius : null;
}

/**
`dateMs` is the message's own date (Unix milliseconds) when the caller has
it — a live location's expiry counts from the send. The reply-header caller
may not, and then the expiry stays null rather than guessed.
*/
export function toNonFileMediaDto(media: MessageMedia, dateMs: number | null): MessageMediaDto | null {
  if (!media) return null;
  switch (media.type) {
    case 'location': {
      return {
        ...base('location'),
        location: { latitude: media.latitude, longitude: media.longitude, radius: radiusOf(media.radius) },
      };
    }
    case 'live_location': {
      return {
        ...base('live_location'),
        liveLocation: {
          latitude: media.latitude,
          longitude: media.longitude,
          radius: radiusOf(media.radius),
          heading: media.heading,
          period: media.period,
          expiresAt: dateMs === null ? null : dateMs + media.period * 1000,
        },
      };
    }
    case 'venue': {
      return {
        ...base('venue'),
        venue: {
          title: media.title,
          address: media.address,
          latitude: media.location.latitude,
          longitude: media.location.longitude,
        },
      };
    }
    case 'contact': {
      return {
        ...base('contact'),
        contact: { phoneNumber: media.phoneNumber, firstName: media.firstName, lastName: media.lastName },
      };
    }
    case 'dice': {
      return { ...base('dice'), dice: { emoji: media.emoji, value: media.value } };
    }
    case 'game': {
      return { ...base('game'), game: { title: media.title, description: media.description, shortName: media.shortName } };
    }
    case 'invoice': {
      return {
        ...base('invoice'),
        invoice: {
          title: media.title,
          description: media.description,
          currency: media.currency,
          // A Long has no JSON form; amounts cross as decimal strings in the
          // currency's smallest unit, like the service-action money.
          amount: media.amount.toString(),
          // The getter passes the raw optional flag through; an invoice sent
          // without it must cross as plain false, not undefined.
          test: media.isTest() ?? false,
        },
      };
    }
    case 'todo': {
      return {
        ...base('todo'),
        todo: {
          // Entities on the title and items are not carried in this pass;
          // the card shows plain text.
          title: media.title.text,
          items: media.items.map((item) => ({ id: item.id, text: item.text.text, completed: item.isCompleted })),
        },
      };
    }
    case 'paid': {
      return { ...base('paid'), paid: { stars: media.price.toString(), paid: media.isPaid } };
    }
    case 'story': {
      // `peer` is typed non-null, but mtcute's parse answers null for a peer
      // its index has not seen; without a peer there is no card to draw, so
      // the message keeps the fallback it had before this mapping existed.
      const peer = media.peer;
      if (!peer) return null;
      return {
        ...base('story'),
        // Same absent-flag care as the invoice above.
        story: { peer: toChatDto(peer), storyId: media.storyId, mention: media.isMention ?? false },
      };
    }
    default: {
      return null;
    }
  }
}
