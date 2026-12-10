import { getMarkedPeerId, User } from '@mtcute/core';
import type { RawUpdateInfo, tl } from '@mtcute/core';
import type { UpdateEvent } from '../types';

/**
The typing half of the raw-update mapping, split from `updates.ts` so that
module keeps its own shape.

Telegram reports a peer composing in three envelopes — a private chat
(`updateUserTyping`), a basic group (`updateChatUserTyping`) and a supergroup
or channel (`updateChannelUserTyping`) — and the state is valid for six
seconds, renewed by the peer's client while it lasts. The bridge forwards the
three as one `typing` event; everything past typing and recording a voice
message (uploads, locations, games…) is not a state the SPA shows, so those
actions map to `null` and are only counted for the soak stats, like every
other unmapped update.

The display name is resolved here, from the update's own peer index, because
the bridge resolves peers server-side: a group member the SPA has never loaded
a message from has no name there. An anonymous group admin is named by
Telegram only by the chat itself, so there is no name to resolve and the event
carries `null` — the SPA renders those generically rather than crediting the
chat's own title to a person. The account's own typing (another session of
this account composing) is dropped for the same reason a self peer carries no
presence: it is nobody else's state to show.
*/

/**
What a peer is doing, as the bridge names it.
*/
export type TypingAction = 'typing' | 'recording' | 'cancel';

/**
Maps Telegram's send-message action onto the bridge's three. Every other
action (an upload's progress, a chosen contact, a game) is a state this
client does not show, deliberately absent rather than approximated.
*/
export function typingActionOf(action: tl.TypeSendMessageAction | undefined): TypingAction | null {
  switch (action?._) {
    case 'sendMessageTypingAction': {
      return 'typing';
    }
    case 'sendMessageRecordAudioAction': {
      return 'recording';
    }
    case 'sendMessageCancelAction': {
      return 'cancel';
    }
    default: {
      return null;
    }
  }
}

/**
The one `typing` event for Telegram's three composing envelopes. A channel
envelope may name the forum topic the peer composes in (`topMsgId`); it
rides the event as `topicId` so the SPA can show it in that topic's header
and in the chat list alike. A private envelope that names a topic (a bot's
private forum) stays dropped: this client has no such surface. Basic
groups have no topics, so their envelope never carries one.
*/
export function typingEvent(
  info: RawUpdateInfo,
  update: tl.RawUpdateUserTyping | tl.RawUpdateChatUserTyping | tl.RawUpdateChannelUserTyping,
): UpdateEvent | null {
  switch (update._) {
    case 'updateUserTyping': {
      return userTypingEvent(info, update);
    }
    case 'updateChatUserTyping': {
      return chatTypingEvent(info, getMarkedPeerId(update.chatId, 'chat'), update.fromId, update.action, null);
    }
    case 'updateChannelUserTyping': {
      return chatTypingEvent(info, getMarkedPeerId(update.channelId, 'channel'), update.fromId, update.action, update.topMsgId ?? null);
    }
  }
}

/**
A private chat's typing: the user is the chat, so both ids are the plain user
id.
*/
function userTypingEvent(info: RawUpdateInfo, update: tl.RawUpdateUserTyping): UpdateEvent | null {
  const action = typingActionOf(update.action);
  // A topic on a private envelope is a bot's private forum: out of scope,
  // dropped rather than folded under the plain chat.
  if (update.topMsgId !== undefined || action === null || isSelf(info, update.userId)) return null;
  return {
    type: 'typing',
    chatId: update.userId,
    userId: update.userId,
    userTitle: userTitleOf(info, update.userId),
    action,
  };
}

/**
A group's or channel's typing. `chatId` arrives already marked by the caller,
which is the one place that knows whether the envelope named a basic group or
a channel; `topicId` is the forum topic the envelope named, or null.
*/
function chatTypingEvent(
  info: RawUpdateInfo,
  chatId: number,
  fromId: tl.TypePeer,
  action: tl.TypeSendMessageAction,
  topicId: number | null,
): UpdateEvent | null {
  const mapped = typingActionOf(action);
  if (mapped === null) return null;
  const userId = getMarkedPeerId(fromId);
  if (fromId._ !== 'peerUser') {
    // An anonymous admin: Telegram names the chat itself, so the marked chat
    // id stands in for the user and there is no name to show.
    return { type: 'typing', chatId, userId, userTitle: null, action: mapped, topicId };
  }
  if (isSelf(info, fromId.userId)) return null;
  return { type: 'typing', chatId, userId, userTitle: userTitleOf(info, fromId.userId), action: mapped, topicId };
}

/**
Whether the index's copy of a user is the account itself.
*/
function isSelf(info: RawUpdateInfo, userId: number): boolean {
  const raw = info.peers.users.get(userId);
  return !!raw && raw._ !== 'userEmpty' && raw.self === true;
}

/**
The display name the update's peer index carries for a user, or null when it
carries none (a peer Telegram has not introduced yet). Never throws: the
index's throwing accessors are not used on an update the soak depends on.
*/
function userTitleOf(info: RawUpdateInfo, userId: number): string | null {
  const raw = info.peers.users.get(userId);
  if (!raw || raw._ === 'userEmpty') return null;
  return new User(raw).displayName;
}
