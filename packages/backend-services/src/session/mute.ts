import type { TelegramClient } from '@mtcute/core/client.js';

/**
A chat's notification state.

`account.updateNotifySettings` is the API the official clients use to mute a
peer, and `muteUntil` is its clock: a future unix time mutes until then, and
the far-future sentinel mutes permanently — the value the official clients
send for "forever". `0` clears the mute. Only `muteUntil` is sent, so the
peer's other notification choices (previews, sounds) keep their values.

The peer is resolved server-side, so the browser only ever names a marked
peer id. The call answers a bare boolean; the state change reaches other tabs
through the engine's `muted` echo.
*/
const MUTE_FOREVER_UNTIL = 0x7f_ff_ff_ff;

export async function setChatMuted(client: TelegramClient, chatId: number, muted: boolean): Promise<void> {
  const peer = await client.resolvePeer(chatId);
  await client.call({
    _: 'account.updateNotifySettings',
    peer: { _: 'inputNotifyPeer', peer },
    settings: { _: 'inputPeerNotifySettings', muteUntil: muted ? MUTE_FOREVER_UNTIL : 0 },
  });
}
