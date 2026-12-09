import type { TelegramClient } from '@mtcute/core/client.js';
import { blockUser as blockUserOnTelegram, unblockUser as unblockUserOnTelegram } from '@mtcute/core/methods.js';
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
  await setUserBlockedFromTelegram(client, chatId, true);
}

/**
Blocks or unblocks a user, by the marked id the SPA names.

The peer is resolved server-side, so no access hash crosses the bridge. The
account's own peer is refused: blocking Saved Messages would cut the account
off from itself, and the old delete-flow helper's tolerance for it never had
a caller that needed it. Telegram answers a bare boolean; the state change
reaches other tabs through the engine's `blocked` echo.
*/
export async function setUserBlockedFromTelegram(client: TelegramClient, chatId: number, blocked: boolean): Promise<void> {
  const peer = await client.resolvePeer(chatId);
  if (peer._ === 'inputPeerSelf') {
    throw new EngineError('The account itself cannot be blocked', 400);
  }
  if (peer._ !== 'inputPeerUser' && peer._ !== 'inputPeerUserFromMessage') {
    throw new EngineError('Only users can be blocked', 400);
  }
  log.info('user.block', { chatId, blocked });
  // Passing the resolved peer keeps this to one resolution and one Telegram
  // call: mtcute's helpers accept an input peer object as is.
  await (blocked ? blockUserOnTelegram(client, peer) : unblockUserOnTelegram(client, peer));
}

/**
The account's blocked user ids, from `contacts.getBlocked`.

A basic user object carries no blocked flag (it lives on the full user), so
the dialog list learns the state here instead: one read per engine session,
run beside the dialog read, never on a per-row basis. A failed read answers
`null` — the caller leaves its tracker unseeded and retries on the next list
read, the way the presence read degrades to no presences at all.
*/
export async function readBlockedUserIds(client: TelegramClient): Promise<number[] | null> {
  try {
    const blocked = await client.call({ _: 'contacts.getBlocked', offset: 0, limit: 100 });
    return blocked.users.map((user) => user.id);
  } catch {
    return null;
  }
}
