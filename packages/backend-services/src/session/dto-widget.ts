import type { Message } from '@mtcute/core';
import type { MessageMediaDto } from '../types';
import { encodeBase64 } from './base64';
import { log } from './log';

/**
Widget-specific DTO fallbacks. mtcute names `messageMediaWidget` at layer
233, but a media constructor it cannot name still parses as a raw TL object;
keeping that shape handling here keeps `dto.ts` under the god-file cap.
*/

const UNMAPPED_MEDIA_LOG_LIMIT = 20;
const loggedMediaShapes = new Set<string>();

function sortedKeys(value: Record<string, unknown>): string[] {
  return Object.keys(value).sort((left, right) => left.localeCompare(right));
}

function asId(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'bigint') return String(value);
  if (typeof value === 'object' && 'toString' in value) return (value as { toString(): string }).toString();
  return null;
}

/**
A post whose media mtcute maps to null and whose caption Telegram blanked
used to reach the SPA as an empty bubble with no clue why. Name the raw
shape once per worker so a new media constructor is queryable in Workers
Logs rather than invisible. Bounded: the Free tier pays for every log line.
*/
export function logUnmappedMedia(message: Message): void {
  const raw = message.raw as unknown as Record<string, unknown>;
  if (raw._ !== 'message' || message.text.length > 0 || message.media !== null) return;
  const media = raw.media as Record<string, unknown> | null | undefined;
  if ((media === null || media === undefined) && raw.richMessage === undefined) return;
  const mediaKind = typeof media?._ === 'string' ? media._ : 'none';
  const shape = `${mediaKind}:${raw.richMessage === undefined ? 'plain' : 'rich'}`;
  if (loggedMediaShapes.has(shape) || loggedMediaShapes.size >= UNMAPPED_MEDIA_LOG_LIMIT) return;
  loggedMediaShapes.add(shape);
  log.warn('media.unmapped', {
    messageId: message.id,
    media: mediaKind === 'none' ? null : mediaKind,
    rich: raw.richMessage !== undefined,
    rawKeys: sortedKeys(raw),
    ...(media !== null && media !== undefined && { mediaKeys: sortedKeys(media) }),
  });
}

/**
A widget constructor the pinned MTProto layer can parse but mtcute's
high-level switch does not name still reaches us as a raw TL object. Map it
by shape when the high-level media and the unsupported marker both miss,
so the post is not blanked. The payload is zlib bytes and the state fields
are either text or bytes in the different revisions of the constructor.
*/
export function widgetFromRawMedia(message: Message): MessageMediaDto | null {
  const raw = message.raw as unknown as Record<string, unknown>;
  if (raw._ !== 'message') return null;
  const media = raw.media as Record<string, unknown> | null | undefined;
  if (
    media === null ||
    media === undefined ||
    !(media.payload instanceof Uint8Array) ||
    typeof media.width !== 'number' ||
    typeof media.height !== 'number'
  )
    return null;
  const text = (value: unknown): string | null => {
    if (value instanceof Uint8Array) return new TextDecoder().decode(value);
    return typeof value === 'string' ? value : null;
  };
  return {
    kind: 'widget',
    fileName: null,
    mime: null,
    size: null,
    width: media.width,
    height: media.height,
    duration: null,
    widget: {
      payload: encodeBase64(media.payload),
      width: media.width,
      height: media.height,
      isCopy: media.isCopy === true,
      canQuery: media.canQuery === true,
      canQueryInBackground: media.backgroundQuery === true,
      widgetId: asId(media.widgetId),
      publicData: text(media.publicData),
      chatData: text(media.chatData),
      publicDataHash: asId(media.publicDataHash),
    },
  };
}
