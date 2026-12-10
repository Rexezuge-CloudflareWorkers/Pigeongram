import type { TelegramClient } from '@mtcute/core/client.js';

/**
A chat's manual unread mark.

`messages.markDialogUnread` is the API the official clients use to mark a
dialog as unread without touching its read watermark: the flag asks for the
mark, its absence clears it, and the answer is a bare boolean. The peer is
resolved server-side, so the browser only ever names a marked peer id; the
state change reaches other tabs through the engine's `unread_marked` echo.

The mark stands beside the genuine unread count rather than inside it: a
marked chat has nothing unread, and the album ledger — which subtracts
album surplus from the count — is untouched by it. Monoforum topics ride
the same call behind `parentPeer`, which this client does not send: it has
no monoforum surface, and their updates name a `savedPeerId` the mapping
drops.
*/
export async function setChatUnreadMarked(client: TelegramClient, chatId: number, marked: boolean): Promise<void> {
  const peer = await client.resolvePeer(chatId);
  await client.call({
    _: 'messages.markDialogUnread',
    ...(marked && { unread: true }),
    peer: { _: 'inputDialogPeer', peer },
  });
}
