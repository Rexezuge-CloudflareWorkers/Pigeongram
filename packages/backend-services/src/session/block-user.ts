import type { TelegramClient } from '@mtcute/core/client.js';
import { blockUser as blockUserOnTelegram } from '@mtcute/core/methods.js';
import { EngineError } from './errors';
import { log } from './log';

/**
Blocks the bot whose chat was just deleted.

Deliberately its own bridge method rather than a flag on `deleteChat`: the
two Telegram calls have separate outcomes, and a failed `contacts.block`
must not make a successful history deletion look like a failure. The SPA
keeps the deletion and toasts the refusal on its own.
*/
export async function blockUserFromTelegram(client: TelegramClient, chatId: number): Promise<void> {
  const peer = await client.resolvePeer(chatId);
  if (peer._ !== 'inputPeerUser' && peer._ !== 'inputPeerUserFromMessage' && peer._ !== 'inputPeerSelf') {
    throw new EngineError('Only users can be blocked', 400);
  }
  log.info('user.block', { chatId });
  // Passing the resolved peer keeps this to one resolution and one Telegram
  // call: mtcute's helper accepts an input peer object as is.
  await blockUserOnTelegram(client, peer);
}
