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
Deletes a private chat's history on this account and removes the dialog.

`revoke` is Telegram's own flag on the one `messages.deleteHistory` call:
false deletes for this account only, true deletes the messages for both
parties. It is a flag, not a second call — there is no history left to
revoke after the first one has run.
*/
export interface DeleteChatParams {
  chatId: PeerId;
  revoke: boolean;
}

/**
Blocks a user after their chat has been deleted. A separate call on purpose:
it has its own outcome, and a refusal must not undo the delete.
*/
export interface BlockUserParams {
  chatId: PeerId;
}

/**
The chat whose history was deleted. The flag names this write to the echo
builder without matching on prose; `revoke` reports which mode Telegram
actually applied.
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

The mute is permanent in this pass: Telegram's `muteUntil` carries the
far-future sentinel, and the unmute clears it. A timed mute would need the
expiry on the dialog DTO, which carries the boolean only.
*/
export interface SetMutedParams {
  chatId: PeerId;
  muted: boolean;
}

/**
The chat whose notification state was set. The flag names this write to the
echo builder without matching on prose, and reports the state applied.
*/
export interface SetMutedResult {
  chatId: PeerId;
  muted: boolean;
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
