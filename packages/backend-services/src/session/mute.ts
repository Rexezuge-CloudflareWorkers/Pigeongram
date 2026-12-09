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

On the bridge the sentinel never travels: a permanent mute's expiry is
`null` everywhere (the dialog DTO, the result, the event), and only a timed
mute carries its unix-seconds expiry. {@link timedMuteUntil} is that one
normalisation, shared by the dialog read, the raw-update mapping and the
write's own answer.
*/
export const MUTE_FOREVER_UNTIL = 0x7f_ff_ff_ff;

/**
The unix-seconds value the Telegram call carries for a requested state: the
timed expiry when the caller named one, the forever sentinel for a permanent
mute, and `0` for an unmute.
*/
export function effectiveMuteUntil(muted: boolean, muteUntil?: number): number {
  if (!muted) return 0;
  return muteUntil ?? MUTE_FOREVER_UNTIL;
}

/**
A raw `muteUntil` as the bridge carries it: the expiry itself while it is a
timed mute still in the future, and null for everything else — the forever
sentinel another client sent, a time already past, `0`, or no timestamp at
all (the legacy `silent` flag, which is a permanent mute).
*/
export function timedMuteUntil(muteUntil: number | undefined | null, nowSeconds = Math.floor(Date.now() / 1000)): number | null {
  if (muteUntil === undefined || muteUntil === null || muteUntil <= nowSeconds || muteUntil >= MUTE_FOREVER_UNTIL) return null;
  return muteUntil;
}

export async function setChatMuted(client: TelegramClient, chatId: number, muteUntil: number): Promise<void> {
  const peer = await client.resolvePeer(chatId);
  await client.call({
    _: 'account.updateNotifySettings',
    peer: { _: 'inputNotifyPeer', peer },
    settings: { _: 'inputPeerNotifySettings', muteUntil },
  });
}
