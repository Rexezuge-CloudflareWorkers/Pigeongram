import type { TelegramClient } from '@mtcute/core/client.js';
import { deleteHistory } from '@mtcute/core/methods.js';
import { EngineError } from './errors';
import { log } from './log';

/**
Deletes a private chat's history on this account and drops its dialog.

mtcute's `deleteHistory` resolves the peer server-side — the browser only
ever names a marked peer id — and sends one `messages.deleteHistory` call:
`mode: 'delete'` removes the history and the dialog for this account,
`mode: 'revoke'` additionally deletes the messages for the other party.
Revoke has to be a flag on that one call, not a second call afterwards: once
the first delete has run there is no history left to revoke.

The SPA shows this action for people and bots only, but the rule is enforced
here too: a group or channel would need a different Telegram call (and a
creator-owned one is deliberately out of scope), so a non-user peer is a
validation refusal rather than a surprising partial delete.

The answer comes back as a quiet pts step, so like `deleteMessages` the
engine broadcasts an explicit `chat_deleted` echo for the account's other
tabs. Blocking a bot is a separate RPC after this one succeeds; a refusal
there must never undo a delete that already happened.
*/
export async function deleteChatHistory(client: TelegramClient, chatId: number, revoke: boolean): Promise<void> {
  const peer = await client.resolvePeer(chatId);
  if (peer._ !== 'inputPeerUser' && peer._ !== 'inputPeerUserFromMessage' && peer._ !== 'inputPeerSelf') {
    throw new EngineError('Only private chats can be deleted', 400);
  }
  log.info('chat.delete', { chatId, revoke });
  // mtcute's helper resolves an object peer without touching storage again,
  // so the peer validated above is the one the call actually uses.
  await deleteHistory(client, peer, { mode: revoke ? 'revoke' : 'delete' });
}
