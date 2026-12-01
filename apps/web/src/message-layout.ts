import type { MessageDto, MessageMediaDto } from './types';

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
Whether a message renders as bare media: one plain media item with no caption,
no extra chrome and no player. A missing media field never counts as media, so
such a message falls to the unsupported card rather than an empty bare row.
*/
export function isBareMediaMessage(
  message: MessageDto,
  options: { album: boolean; unsupported: boolean; hasCaption: boolean; hasExtras: boolean },
): boolean {
  return (
    !options.album &&
    message.media != null &&
    !isAudioMedia(message.media) &&
    !options.unsupported &&
    message.poll === null &&
    !message.service &&
    !options.hasCaption &&
    !options.hasExtras
  );
}
