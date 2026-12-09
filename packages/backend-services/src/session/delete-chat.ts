import type { TelegramClient } from '@mtcute/core/client.js';
import type { tl } from '@mtcute/core';
import { deleteGroup, deleteHistory } from '@mtcute/core/methods.js';
import { EngineError } from './errors';
import { log } from './log';

/**
Deletes a chat: a private chat's history for this account, or a group or
channel the account created — the chat itself, for everyone.

The browser only ever names a marked peer id; the engine resolves the peer
and picks the Telegram call from what it resolved, never from what the
caller claimed:

- a user (or the account itself, for Saved Messages): mtcute's
  `deleteHistory`, whose `mode: 'revoke'` puts the both-parties flag on
  the one `messages.deleteHistory` call — a flag, not a second call,
  because once the first delete has run there is no history left to
  revoke;
- a basic group: mtcute's `deleteGroup` (leave with revoke, then
  `messages.deleteChat`);
- a channel or supergroup: `channels.deleteChannel`.

The two chat shapes are the creator's only way out: Telegram does not let
a creator leave their own chat, and the SPA's `ChatDto.canDeleteChat`
already gates the affordance on being the creator. The engine re-checks
here — a resolved chat whose creator flag is the account's, it is a
member for, and not a `min` peer — because Telegram's refusal alone would
arrive one destructive call too late to be a gate. A non-creator is a 403
before Telegram is touched.

The answer reports the mode actually applied: for a chat the account
created that is always `revoke: true`, because the chat is gone for
everyone. Every path answers as a quiet pts step, so like `deleteMessages`
the engine broadcasts an explicit `chat_deleted` echo for the account's
other tabs. Blocking a bot is a separate RPC after a private delete
succeeds; a refusal there must never undo a delete that already happened.
*/
export async function deleteChatHistory(client: TelegramClient, chatId: number, revoke: boolean): Promise<{ revoke: boolean }> {
  const peer = await client.resolvePeer(chatId);
  if (peer._ === 'inputPeerUser' || peer._ === 'inputPeerUserFromMessage' || peer._ === 'inputPeerSelf') {
    log.info('chat.delete', { chatId, revoke });
    // mtcute's helper resolves an object peer without touching storage again,
    // so the peer validated here is the one the call actually uses.
    await deleteHistory(client, peer, { mode: revoke ? 'revoke' : 'delete' });
    return { revoke };
  }
  if (peer._ !== 'inputPeerChat' && peer._ !== 'inputPeerChannel' && peer._ !== 'inputPeerChannelFromMessage') {
    throw new EngineError('Only a private chat or a group or channel can be deleted', 400);
  }
  const chat = await client.getChat(peer);
  if (!chat.isCreator || chat.isMin || chat.chatType === 'monoforum') {
    throw new EngineError('Only the creator of this group or channel can delete it', 403, 'access');
  }
  log.info('chat.delete_owned', { chatId, basic: peer._ === 'inputPeerChat' });
  if (peer._ === 'inputPeerChat') {
    await deleteGroup(client, peer);
  } else {
    await client.call({ _: 'channels.deleteChannel', channel: toInputChannel(peer) });
  }
  return { revoke: true };
}

/**
The `inputChannel` form `channels.deleteChannel` takes, from the input
peer the engine resolved — including the from-message shape, whose peer
and message id name the channel inside the group it was seen in.
*/
function toInputChannel(peer: tl.RawInputPeerChannel | tl.RawInputPeerChannelFromMessage): tl.TypeInputChannel {
  return peer._ === 'inputPeerChannelFromMessage'
    ? { _: 'inputChannelFromMessage', channelId: peer.channelId, msgId: peer.msgId, peer: peer.peer }
    : { _: 'inputChannel', channelId: peer.channelId, accessHash: peer.accessHash };
}
