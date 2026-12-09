/**
The chat-removal half of the RPC contract, split from `rpc-types.ts` so the
contract module stays under the god-file cap. `rpc-types.ts` re-exports it, so
the method union and its parameters and results still come from one place.
*/

import type { PeerId } from './types';

/**
Leaves a group or channel the account has joined.
*/
export interface LeaveChatParams {
  chatId: PeerId;
}

/**
The chat the account left. The flag lets the engine's echo builder and the SPA
tell this result apart from the other chat writes without matching prose.
*/
export interface LeaveChatResult {
  chatId: PeerId;
  left: true;
}

/**
Deletes a chat and removes its dialog. One method, two Telegram shapes,
chosen by the engine from the peer it resolves itself:

- a private chat: its history for this account (`revoke` deletes it for
  both parties on the same `messages.deleteHistory` call — a flag, not a
  second call, because there is no history left to revoke afterwards);
- a group or channel the account created: the chat itself, for everyone
  (`channels.deleteChannel`, or mtcute's legacy-group deletion). A creator
  cannot leave their own chat, so this is their only way out; `revoke` is
  meaningless there and ignored, and the engine refuses a non-creator
  before Telegram is touched.
*/
export interface DeleteChatParams {
  chatId: PeerId;
  /**
  Private chats only: also delete the messages for the other party.
  Absent reads as false.
  */
  revoke?: boolean;
}

/**
Blocks a user after their chat has been deleted. A separate call on purpose:
it has its own outcome, and a refusal must not undo the delete.
*/
export interface BlockUserParams {
  chatId: PeerId;
}

/**
The chat that was deleted. The flag names this write to the echo
builder without matching on prose; `revoke` reports which mode Telegram
actually applied — for a creator's own group or channel that is always
true, because the chat itself is gone for everyone.
*/
export interface DeleteChatResult {
  chatId: PeerId;
  deleted: true;
  revoke: boolean;
}

export interface BlockUserResult {
  chatId: PeerId;
  blocked: true;
}

/**
Blocks or unblocks a user.

The standalone form of {@link BlockUserParams}: `blockUser` stays the delete
flow's follow-up, while this write is the chat-action the menus ask for. Like
`setMuted`, it names the flag, so a retried call is a set rather than a
toggle.
*/
export interface SetBlockedParams {
  chatId: PeerId;
  blocked: boolean;
}

/**
The chat whose blocked state was set. The flag names this write to the echo
builder without matching on prose, and reports the state applied.
*/
export interface SetBlockedResult {
  chatId: PeerId;
  blocked: boolean;
}

/**
Mutes or unmutes a chat's notifications.

`muteUntil` is Telegram's own clock, in unix seconds: a future time mutes
until then, and its absence mutes permanently (the far-future sentinel the
official clients send for "forever"). The unmute clears it whatever was
there. The picker offers only the official presets, but any in-bounds
future time the bridge accepts is forwarded.
*/
export interface SetMutedParams {
  chatId: PeerId;
  muted: boolean;
  /**
  The timed mute's expiry in unix seconds. Absent mutes permanently;
  ignored when unmuting, but validated whenever it is present.
  */
  muteUntil?: number;
}

/**
The chat whose notification state was set. The flag names this write to the
echo builder without matching on prose, and reports the state applied:
`muteUntil` is the timed expiry when there is one, and null for a permanent
mute or an unmute.
*/
export interface SetMutedResult {
  chatId: PeerId;
  muted: boolean;
  muteUntil: number | null;
}

/**
Sets (or with `0`, clears) a chat's auto-delete timer.

`periodSeconds` is Telegram's history TTL: new messages in the chat are
deleted by the server once they are that many seconds old. The picker offers
the official presets; any in-bounds value the bridge accepts is forwarded.
*/
export interface SetAutoDeleteParams {
  chatId: PeerId;
  periodSeconds: number;
}

/**
The chat whose auto-delete timer was set, and the period applied. The flag
names this write to the echo builder without matching prose, as `left` and
`deleted` do for their writes.
*/
export interface SetAutoDeleteResult {
  chatId: PeerId;
  periodSeconds: number;
  autoDelete: true;
}

/**
Moves a chat into the archive, or back out of it.
*/
export interface SetArchivedParams {
  chatId: PeerId;
  /**
  `true` archives the chat, `false` brings it back into the main list.
  */
  archived: boolean;
}

/**
Pins a chat in its list, or unpins it.
*/
export interface SetPinnedParams {
  chatId: PeerId;
  /**
  `true` pins the chat, `false` unpins it.
  */
  pinned: boolean;
}

/**
The state a chat was left in: `true` when it is in the archive.
*/
export interface SetArchivedResult {
  chatId: PeerId;
  archived: boolean;
}

/**
The state a chat was left in: `true` when it is pinned in its list.
*/
export interface SetPinnedResult {
  chatId: PeerId;
  pinned: boolean;
}

/**
Marks a chat as unread, or clears the manual mark.

`marked` is the state being asked for, so a retry is a set rather than a
toggle. Marking a chat that already has genuinely unread messages is the
caller's concern — the menus only offer it for a read chat — and the mark
means nothing while a real unread count stands beside it. Opening the
chat clears the mark on Telegram's side, as it clears the count.
*/
export interface SetUnreadMarkedParams {
  chatId: PeerId;
  marked: boolean;
}

/**
The chat whose manual unread mark was set. The flag names this write to the
echo builder without matching on prose, and reports the state applied.
*/
export interface SetUnreadMarkedResult {
  chatId: PeerId;
  unreadMarked: boolean;
}
