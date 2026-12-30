import type { InputMediaLike } from '@mtcute/core';
import type { TelegramClient } from '@mtcute/core/client.js';
import { EngineError } from './errors';

/**
Whether an `editMessage` call replaces a message's text or its media
caption, decided from the message Telegram actually holds — the SPA's
gate is advisory, this is the backstop.

A plain text message (and one this read cannot fetch, which Telegram
then refuses as before) answers `undefined`: the caller edits the text.
A single photo, video, animation, document, audio or voice message
answers that media as an `inputMedia` reference, so the edit passes the
existing file back with the new caption and uploads nothing. Everything
else carrying media is refused before Telegram is touched: an album
member (Telegram may caption a whole group, which this client does not
offer yet), a poll, a sticker, a link preview and the read-only payload
media ride their own slices.

One `getMessages` round trip per edit, paid only here — edits are rare
interactive writes, unlike the read paths that must stay write-free.
Whether the fetch sees a queued (scheduled) message is unverified live
until M1; a miss falls back to the text branch, whose refusal Telegram
owns.
*/
export async function captionInputMedia(client: TelegramClient, chatId: number, messageId: number): Promise<InputMediaLike | undefined> {
  const [target] = await client.getMessages(chatId, [messageId]);
  if (!target) return undefined;
  const media = target.media;
  if (!media) return undefined;
  if (target.groupedId !== null) {
    throw new EngineError('an album message cannot be edited', 400);
  }
  if (media.type === 'photo' || media.type === 'video' || media.type === 'audio' || media.type === 'voice' || media.type === 'document') {
    return media.inputMedia;
  }
  throw new EngineError('this message type cannot be edited', 400);
}
