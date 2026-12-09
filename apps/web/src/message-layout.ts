import type { MessageDto, MessageMediaDto, MessageMediaKind } from './types';

/**
Display rules for one message bubble that depend on more than the media kind:
whether a media item is an inline player, and whether the row renders without
the bubble chrome. Kept pure and away from `MessageRow` so the row stays under
the god-file cap and each rule can be read on its own.
*/

/**
Whether a media kind is an inline player: a voice note or an audio file keeps
the bubble and its own controls instead of rendering as bare media, because
the player is the message.
*/
function isAudioMedia(media: MessageMediaDto | null): boolean {
  return media?.kind === 'audio' || media?.kind === 'voice';
}

/**
The non-file media kinds. They render as labelled cards inside the bubble
(`NonFileMedia`), so they are never bare media — a card with no bubble
chrome around it would read as a loose fragment, and the card's own chrome
is the bubble's job.
*/
const CARD_MEDIA_KINDS: ReadonlySet<MessageMediaKind> = new Set([
  'location',
  'live_location',
  'venue',
  'contact',
  'dice',
  'game',
  'invoice',
  'todo',
  'paid',
  'story',
]);

/**
Whether a message renders as bare media: one plain media item with no caption,
no extra chrome and no player. A missing media field never counts as media, so
such a message falls to the unsupported card rather than an empty bare row.
*/
export interface MessageBubbleLayout {
  /**
  Whether the row renders without bubble chrome.
  */
  bare: boolean;
  /**
  Whether the payload is a media type this client cannot read.
  */
  unsupported: boolean;
  /**
  Whether there is nothing to draw but the unsupported card.
  */
  emptyBody: boolean;
}

/**
The bubble layout of one display group: bare or bubbled, and the two holes
that fall back to the labelled card. A plain single media/file message renders
without the bubble chrome (its time/read check is revealed on hover/focus);
anything that adds context — caption, reply, forward, sender, reactions,
buttons, page preview — or needs the avatar gutter keeps the bubble, and polls
and albums stay bubbled. A payload the engine could not read has no bytes or
caption, so the card keeps the message visible; a message with nothing at all
to draw is the same hole without a media DTO.
*/
export function messageBubbleLayout(
  message: MessageDto,
  options: { album: boolean; showSender: boolean; showQuote: boolean; hasAvatar: boolean; hasButtons: boolean },
): MessageBubbleLayout {
  const unsupported = message.media?.kind === 'unsupported';
  const hasCaption = !options.album && message.text.length > 0;
  const hasExtras =
    message.forward !== null ||
    (options.showSender && message.senderName !== null) ||
    (options.showQuote && message.reply !== null) ||
    options.hasAvatar ||
    message.reactions.length > 0 ||
    options.hasButtons ||
    message.webPage !== null;
  return {
    bare: isBareMediaMessage(message, { album: options.album, unsupported, hasCaption, hasExtras }),
    unsupported,
    emptyBody:
      !message.service &&
      !options.album &&
      message.poll === null &&
      message.media == null &&
      message.webPage === null &&
      message.text.length === 0 &&
      (message.rich ?? null) === null &&
      !options.hasButtons,
  };
}

function isBareMediaMessage(
  message: MessageDto,
  options: { album: boolean; unsupported: boolean; hasCaption: boolean; hasExtras: boolean },
): boolean {
  return (
    !options.album &&
    message.media != null &&
    !isAudioMedia(message.media) &&
    !CARD_MEDIA_KINDS.has(message.media.kind) &&
    !options.unsupported &&
    message.poll === null &&
    !message.service &&
    !options.hasCaption &&
    !options.hasExtras
  );
}
