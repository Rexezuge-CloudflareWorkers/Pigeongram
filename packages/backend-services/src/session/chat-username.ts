import type { TelegramClient } from '@mtcute/core/client.js';
import { setChatUsername as setChatUsernameOnTelegram } from '@mtcute/core/methods.js';
import { EngineError } from './errors';
import { log } from './log';

/**
A supergroup's or channel's public username: `channels.updateUsername`
behind mtcute's helper, or its removal when `username` is null.

Its own bridge method beside the title and description edit, exactly like
`setMyUsername` beside `updateMyProfile`: the Telegram call is separate and
its refusals (taken, invalid) are its own, so they must never fail a title
change that already landed. The peer is resolved server-side — the bridge's
rule for every peer — and refused unless it is a channel: a basic group has
no public link to set and a person's username is their own to edit, never a
chat setting. The `canEditUsername` capability already gated the field in
the SPA; Telegram's change-info right is the backstop and its refusal
surfaces as an access error through the shared mapping. Validation of the
handle itself happened in `profile-params`.
*/
export async function setChatUsername(client: TelegramClient, chatId: number, username: string | null): Promise<void> {
  const peer = await client.resolvePeer(chatId);
  if (peer._ !== 'inputPeerChannel' && peer._ !== 'inputPeerChannelFromMessage') {
    throw new EngineError('Only a supergroup or channel has a public username', 400);
  }
  log.info('chat_profile.set_username', { chatId, removed: username === null });
  await setChatUsernameOnTelegram(client, peer, username);
}
