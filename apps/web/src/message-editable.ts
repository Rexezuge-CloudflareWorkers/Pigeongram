import type { MessageDto } from './types';

/**
Whether a message's own body can be edited in the composer: its text, or
the caption of a single file media message (photo, video, animation,
document, audio, voice). A poll, a sticker and the read-only payload
media have no editable body here, and rich posts are not editable, so
both stay out whatever they carry. The caller still decides the
account's-own, service and album gates; the engine re-checks server-side.
*/
export function isEditableMessage(message: MessageDto): boolean {
  if (message.poll !== null || (message.rich ?? null) !== null) return false;
  if (message.media === null || message.media === undefined) return message.text.length > 0;
  return EDITABLE_CAPTION_KINDS.has(message.media.kind);
}

/**
Whether editing this message replaces a media caption — the branch where
an empty draft clears the caption instead of cancelling the edit.
*/
export function hasEditableCaption(message: MessageDto): boolean {
  return message.media != null && EDITABLE_CAPTION_KINDS.has(message.media.kind);
}

const EDITABLE_CAPTION_KINDS: ReadonlySet<string> = new Set(['photo', 'video', 'animation', 'document', 'audio', 'voice']);
