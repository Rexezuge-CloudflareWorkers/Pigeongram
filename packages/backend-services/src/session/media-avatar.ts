import type { TelegramClient } from '@mtcute/core/client.js';
import { EngineError } from './errors';

/**
Profile-photo reads, split from `media.ts` so that module stays under the
god-file cap. Avatars are small, so they are buffered rather than streamed:
the engine keeps the bytes, and a repeat request never reaches Telegram
again. `media.ts` re-exports this surface.
*/

/**
Which of a peer's two profile-photo sizes a read asks for.
*/
export type AvatarSize = 'small' | 'big';

/**
A profile photo, whole. `version` is the token that identifies the photo —
Telegram changes it when the photo changes, so it is the cache key, and it
comes from the engine, never from the caller.
*/
export interface AvatarImage {
  mime: string;
  bytes: Uint8Array;
  version: string;
}

/**
Reads a peer's profile photo whole, with its version token.
*/
export async function readAvatar(client: TelegramClient, chatId: number, size: AvatarSize): Promise<AvatarImage> {
  const peer = await client.getPeer(chatId).catch(() => null);
  if (!peer) throw new EngineError('Peer not found', 404);
  const photo = peer.photo;
  if (!photo) throw new EngineError('Peer has no profile photo', 404);
  const chosen = photo[size];
  return { mime: 'image/jpeg', bytes: await collect(client.downloadAsIterable(chosen, {})), version: chosen.uniqueFileId };
}

/**
The version token of a peer's profile photo, or null when it has none. It
identifies the bytes without reading them, so the engine can answer from
its cache without asking Telegram.
*/
export async function readAvatarVersion(client: TelegramClient, chatId: number, size: AvatarSize): Promise<string | null> {
  const peer = await client.getPeer(chatId).catch(() => null);
  if (!peer?.photo) return null;
  return peer.photo[size].uniqueFileId;
}

/**
Collects a chunk stream into one buffer.
*/
async function collect(chunks: AsyncIterable<Uint8Array>): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  let total = 0;
  for await (const chunk of chunks) {
    parts.push(chunk);
    total += chunk.length;
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  return bytes;
}
