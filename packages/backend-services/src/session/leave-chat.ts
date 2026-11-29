import type { TelegramClient } from '@mtcute/core/client.js';
import { log } from './log';

/**
Leaves a group or channel the account has joined.

mtcute's high-level `leaveChat` resolves the peer server-side — the browser
only ever names a marked peer id — and dispatches to `channels.leaveChannel`
for a channel or supergroup and `messages.deleteChatUser` for a basic group.
It also feeds the answer back through `handleClientUpdate`, which is why the
engine echoes a `left` event for the account's other tabs: that update is
swallowed as a quiet pts step and never reaches the raw-update listener on
its own.

A creator cannot leave their own chat; Telegram refuses `USER_CREATOR` and
the boundary maps it to a 403. The SPA hides the action for creators, so the
refusal is a backstop rather than the normal path.
*/
export async function leaveChatFromTelegram(client: TelegramClient, chatId: number): Promise<void> {
  log.info('chat.leave', { chatId });
  await client.leaveChat(chatId);
}
