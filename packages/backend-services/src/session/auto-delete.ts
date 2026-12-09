import type { TelegramClient } from '@mtcute/core/client.js';
import { log } from './log';

/**
A chat's auto-delete timer.

`messages.setHistoryTTL` is the API the official clients use for it: once a
message in the chat is `periodSeconds` old the server deletes it, and `0`
turns the timer off. The peer is resolved server-side, so the browser only
ever names a marked peer id. Telegram answers with the update set that
carries the change (plus the `ttl_changed` service message); the bridge does
not need it — the caller knows the period it asked for — but the engine maps
the same update for changes made on other devices.
*/
export async function setChatAutoDelete(client: TelegramClient, chatId: number, periodSeconds: number): Promise<void> {
  const peer = await client.resolvePeer(chatId);
  log.info('chat.auto_delete', { chatId, periodSeconds });
  await client.call({
    _: 'messages.setHistoryTTL',
    peer,
    period: periodSeconds,
  });
}
