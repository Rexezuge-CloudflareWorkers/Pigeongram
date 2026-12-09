import { getMarkedPeerId, Message, MessageReactions, Poll } from '@mtcute/core';
import type { RawUpdateInfo } from '@mtcute/core';
import type { MessageDto, UpdateEvent } from '../types';
import { encodeBase64 } from './base64';
import { toCallDto } from './call-dto';
import type { CallRegistry } from './call-registry';
import { toMessageDto, toMessageReactionDtos, toPollDto } from './dto';
import { draftFromRaw } from './draft';
import { autoDeleteEvent, blockedEvent, chatProfileEvent, draftEvent, meEvent, mutedEvent } from './echo-events';
import { presenceOf } from './presence';
import { chatTypingEvent, userTypingEvent } from './typing';

/**
Maps the raw updates the engine cares about onto bridge events.
Everything else returns `null` (and is only counted for the soak stats).

The registry is what remembers a call's access hash: the browser names a
call by its id, and the engine keeps the hash that addresses it. It is
optional because the mapping is also used on its own, where the caller only
wants the event.
*/
export function mapRawUpdate(info: RawUpdateInfo, calls?: CallRegistry): UpdateEvent | null {
  const update = info.update;
  switch (update._) {
    case 'updateNewMessage':
    case 'updateNewChannelMessage': {
      return { type: 'new_message', message: toMessageDto(new Message(update.message, info.peers)) };
    }
    case 'updateNewScheduledMessage': {
      return { type: 'scheduled_new', message: toMessageDto(new Message(update.message, info.peers)) };
    }
    case 'updateEditMessage':
    case 'updateEditChannelMessage': {
      return {
        type: 'edit_message',
        message: toMessageDto(new Message(update.message, info.peers)),
      };
    }
    case 'updateDeleteChannelMessages': {
      // A channel's delete names the channel: supergroups and channels carry
      // their own pts sequence, so the id is exact.
      return {
        type: 'deleted',
        chatId: getMarkedPeerId(update.channelId, 'channel'),
        messageIds: update.messages,
      };
    }
    case 'updateDeleteMessages': {
      // The non-channel update carries no peer: every private chat and basic
      // group shares the account-level pts, and the engine keeps no per-chat
      // pts map to resolve which one it belongs to. The SPA folds a null chat
      // by matching the ids against the window it has loaded, and the next
      // read settles anything outside it.
      return { type: 'deleted', chatId: null, messageIds: update.messages };
    }
    case 'updateDeleteScheduledMessages': {
      // Telegram names the chat here: the queue is per peer. `sentMessages`
      // means the slot was fulfilled rather than cancelled; the live copies
      // arrive through the ordinary new-message update, so only the ids are
      // needed to retire the row in the queue.
      return {
        type: 'scheduled_deleted',
        chatId: getMarkedPeerId(update.peer),
        messageIds: update.messages,
      };
    }
    case 'updateMessageReactions': {
      const chatId = getMarkedPeerId(update.peer);
      const reactions = new MessageReactions(update.msgId, chatId, update.reactions, info.peers);
      return {
        type: 'reactions',
        chatId,
        messageId: update.msgId,
        reactions: toMessageReactionDtos(reactions.reactions),
      };
    }
    case 'updateChannelMessageViews': {
      // Telegram pushes a fresh count to the post's viewers; only channel
      // posts carry views, so the update itself names no peer.
      return {
        type: 'views',
        chatId: getMarkedPeerId(update.channelId, 'channel'),
        messageId: update.id,
        views: update.views,
      };
    }
    case 'updateMessagePoll': {
      return {
        type: 'poll',
        chatId: update.peer ? getMarkedPeerId(update.peer) : null,
        messageId: update.msgId ?? null,
        pollId: update.pollId.toString(),
        // A short update omits the poll body, and mtcute's stand-in for it
        // carries an empty question and no answers; the SPA refetches instead.
        poll: update.poll ? toPollDto(new Poll(update.poll, info.peers, update.results)) : null,
      };
    }
    case 'updateMessagePollVote': {
      // A public poll the account created got a new vote. Telegram names the
      // chat but not the message, so the SPA matches on the poll id.
      return {
        type: 'poll',
        chatId: getMarkedPeerId(update.peer),
        messageId: null,
        pollId: update.pollId.toString(),
        poll: null,
      };
    }
    case 'updateReadHistoryInbox': {
      const peer = info.peers.get(update.peer);
      return {
        type: 'read',
        chatId: peer.id,
        maxId: update.maxId,
        unread: update.stillUnreadCount,
        inbox: true,
      };
    }
    case 'updateReadHistoryOutbox': {
      const peer = info.peers.get(update.peer);
      return { type: 'read', chatId: peer.id, maxId: update.maxId, unread: 0, inbox: false };
    }
    case 'updateReadChannelInbox': {
      return {
        type: 'read',
        chatId: getMarkedPeerId(update.channelId, 'channel'),
        maxId: update.maxId,
        unread: update.stillUnreadCount,
        inbox: true,
      };
    }
    case 'updateReadChannelOutbox': {
      return {
        type: 'read',
        chatId: getMarkedPeerId(update.channelId, 'channel'),
        maxId: update.maxId,
        unread: 0,
        inbox: false,
      };
    }
    case 'updateDialogPinned': {
      // The update names a dialog peer, which wraps the actual peer. The
      // folder it was pinned in is the chat's own, so the SPA folds the state
      // into whichever list already holds it.
      if (update.peer._ !== 'dialogPeer') return null;
      return { type: 'pinned', chatId: getMarkedPeerId(update.peer.peer), pinned: update.pinned === true };
    }
    case 'updateNotifySettings': {
      // Only a single peer's settings name a chat the list can fold: the
      // account-wide scopes (all users, all chats, all broadcasts) say
      // nothing about one row. The muted reading mirrors mtcute's own
      // `Dialog.isMuted`: a `muteUntil` in the future mutes, and without one
      // the `silent` flag decides.
      if (update.peer._ !== 'notifyPeer') return null;
      return { type: 'muted', chatId: getMarkedPeerId(update.peer.peer), muted: isMutedSettings(update.notifySettings) };
    }
    case 'updatePeerHistoryTTL': {
      // A chat's auto-delete timer changed — here or on another device. The
      // optional flag carries the new period; absent means the timer was
      // cleared, which the bridge reads as `0` (off), never as "unknown":
      // this update only arrives when the value actually changed.
      return {
        type: 'auto_delete',
        chatId: getMarkedPeerId(update.peer),
        periodSeconds: update.ttlPeriod ?? 0,
      };
    }
    case 'updateDraftMessage': {
      // Forum-topic and monoforum drafts name a topic beside the peer; this
      // client has no topic surface, so they are not folded under the parent
      // peer the way a plain draft is. An empty draft is a deletion.
      if (update.topMsgId !== undefined || update.savedPeerId !== undefined) return null;
      const chatId = getMarkedPeerId(update.peer);
      const draft = draftFromRaw(chatId, update.draft);
      return {
        type: 'draft',
        chatId,
        text: draft?.text ?? null,
        replyToMsgId: draft?.replyToMsgId ?? null,
        date: draft?.date ?? 0,
      };
    }
    case 'updatePinnedMessages': {
      // The account-level pin step: private chats and basic groups share it, so
      // the SPA folds a null chat by matching the ids against what it shows.
      return {
        type: 'message_pinned',
        chatId: getMarkedPeerId(update.peer),
        messageIds: update.messages,
        pinned: update.pinned === true,
      };
    }
    case 'updatePinnedChannelMessages': {
      return {
        type: 'message_pinned',
        chatId: getMarkedPeerId(update.channelId, 'channel'),
        messageIds: update.messages,
        pinned: update.pinned === true,
      };
    }
    case 'updateUserStatus': {
      // A peer came online or went offline. The id is the user's plain id,
      // which is also the marked peer id of a user chat.
      return {
        type: 'user_status',
        userId: update.userId,
        presence: presenceOf(update.status),
      };
    }
    case 'updateUserTyping': {
      // A peer composing in a private chat: the user is the chat.
      return userTypingEvent(info, update);
    }
    case 'updateChatUserTyping': {
      // A member composing in a basic group, named by the group-wide envelope.
      return chatTypingEvent(info, getMarkedPeerId(update.chatId, 'chat'), update.fromId, update.action);
    }
    case 'updateChannelUserTyping': {
      // A member composing in a supergroup or channel. A topic envelope names
      // the forum thread beside the channel; this client has no topic
      // surface, so it is not folded under the parent channel.
      if (update.topMsgId !== undefined) return null;
      return chatTypingEvent(info, getMarkedPeerId(update.channelId, 'channel'), update.fromId, update.action);
    }
    case 'updatePhoneCall': {
      // A call moved on: it was requested, accepted, confirmed or discarded.
      // The engine remembers the access hash, so the browser can answer the
      // call by its id alone.
      calls?.remember(update.phoneCall);
      return { type: 'call', call: toCallDto(update.phoneCall) };
    }
    case 'updatePhoneCallSignalingData': {
      // An opaque packet on its way from the other peer. The engine relays it
      // without reading it: it belongs to the two peers, not to the bridge.
      return { type: 'call_signaling', callId: update.phoneCallId.toString(), data: encodeBase64(update.data) };
    }
    default: {
      return null;
    }
  }
}

/**
Whether peer notification settings read as muted, the same reading mtcute's
`Dialog.isMuted` applies: `muteUntil` wins when present, else `silent`.
*/
function isMutedSettings(settings: { _: string; muteUntil?: number; silent?: boolean }): boolean {
  if (settings._ !== 'peerNotifySettings') return false;
  if (settings.muteUntil !== undefined) return settings.muteUntil > Date.now() / 1000;
  return settings.silent === true;
}

/**
The `deleted` event a successful `deleteMessages` RPC implies.

mtcute answers the call with a quiet pts step instead of the update Telegram
would send, so this event never reaches the engine's raw-update listener on
its own: a second tab would keep showing the deleted messages. The engine
broadcasts it, and the tab that asked folds it again — both folds are keyed by
id, so the repetition is free.
*/
export function deletedEvent(result: unknown): UpdateEvent | null {
  if (typeof result !== 'object' || result === null) return null;
  const { chatId, messageIds } = result as { chatId?: unknown; messageIds?: unknown };
  if (typeof chatId !== 'number' || !Array.isArray(messageIds)) return null;
  const ids = messageIds.filter((id): id is number => typeof id === 'number');
  return ids.length === 0 ? null : { type: 'deleted', chatId, messageIds: ids };
}

/**
The `left` event a successful `leaveChat` RPC implies.

mtcute feeds the leave's own update back through `handleClientUpdate`, so no
raw update reaches the engine's listener. The echo is what lets another tab
drop the chat at once; the tab that asked folds it a second time, and a
repeated drop by id is free.
*/
function leftEvent(result: unknown): UpdateEvent | null {
  if (typeof result !== 'object' || result === null) return null;
  const { chatId, left } = result as { chatId?: unknown; left?: unknown };
  if (typeof chatId !== 'number' || left !== true) return null;
  return { type: 'left', chatId };
}

/**
The `chat_deleted` event a successful `deleteChat` RPC implies.

`messages.deleteHistory` answers with a quiet pts step, so the raw-update
listener never sees a deletion the account's other tabs could fold. The
requesting tab folds the same echo again, and dropping a row by id twice is
free.
*/
function chatDeletedEvent(result: unknown): UpdateEvent | null {
  if (typeof result !== 'object' || result === null) return null;
  const { chatId, deleted } = result as { chatId?: unknown; deleted?: unknown };
  if (typeof chatId !== 'number' || deleted !== true) return null;
  return { type: 'chat_deleted', chatId };
}

/**
The `edit_message` event a successful `editMessage` RPC implies.

Whether mtcute dispatches the edit's own update depends on the quiet pts path
the call takes, so the engine does not leave it to chance: it broadcasts the
message the call returned, and the tab that asked folds it a second time. Both
folds are keyed by id, so the repetition is free, and the chat list's preview
is repaired by the same event a second device sees.
*/
export function editedEvent(result: unknown): UpdateEvent | null {
  if (typeof result !== 'object' || result === null) return null;
  const { message } = result as { message?: unknown };
  if (typeof message !== 'object' || message === null) return null;
  return { type: 'edit_message', message: message as MessageDto };
}

/**
The `message_pinned` event a successful `setMessagePinned` RPC implies.

Telegram can answer the call with a quiet pts step instead of
`updatePinnedMessages`, and another tab would otherwise keep the old banner, so
the engine broadcasts the state change itself. The event names ids only, which
is enough: a tab that shows the chat re-reads the first pinned page for the
body.
*/
export function messagePinnedEvent(result: unknown): UpdateEvent | null {
  if (typeof result !== 'object' || result === null) return null;
  const { chatId, messageId, pinned } = result as { chatId?: unknown; messageId?: unknown; pinned?: unknown };
  if (typeof chatId !== 'number' || typeof messageId !== 'number' || typeof pinned !== 'boolean') return null;
  return { type: 'message_pinned', chatId, messageIds: [messageId], pinned };
}

/**
The `scheduled_new` event a successful scheduled send implies. The result
carries the flag because a plain send's message can also carry a future date
when Telegram's clock is ahead of the worker's.
*/
function scheduledMessageOf(result: unknown): MessageDto | null {
  if (typeof result !== 'object' || result === null) return null;
  const { message, scheduled } = result as { message?: unknown; scheduled?: unknown };
  if (scheduled !== true || typeof message !== 'object' || message === null) return null;
  return message as MessageDto;
}

function scheduledNewEvent(result: unknown): UpdateEvent | null {
  const message = scheduledMessageOf(result);
  return message === null ? null : { type: 'scheduled_new', message };
}

/**
The `scheduled_edit` event a successful edit of a queued message implies. A
plain edit must keep its own `edit_message` event: the folds are different.
*/
function scheduledEditEvent(result: unknown): UpdateEvent | null {
  const message = scheduledMessageOf(result);
  return message === null ? null : { type: 'scheduled_edit', message };
}

/**
The queue change a successful scheduled write implies. A `sendScheduled`
answer carries the live copies as well as the ids, so other tabs can fold the
sent messages even when Telegram answered this call with a quiet pts step.
*/
function scheduledDeletedEvent(result: unknown): UpdateEvent | null {
  if (typeof result !== 'object' || result === null) return null;
  const { chatId, messageIds, messages } = result as { chatId?: unknown; messageIds?: unknown; messages?: unknown };
  if (typeof chatId !== 'number' || !Array.isArray(messageIds)) return null;
  const ids = messageIds.filter((id): id is number => typeof id === 'number');
  if (ids.length === 0) return null;
  const sentMessages = Array.isArray(messages)
    ? messages.filter(
        (message): message is MessageDto =>
          typeof message === 'object' && message !== null && typeof (message as MessageDto).id === 'number',
      )
    : [];
  return {
    type: 'scheduled_deleted',
    chatId,
    messageIds: ids,
    ...(sentMessages.length > 0 && { sentMessages }),
  };
}

/**
The event a successful write implies when mtcute swallowed Telegram's own
update for it. The dispatcher names the method, so the driver does not have to
remember which writes need the echo.
*/

export function echoEvent(method: string, result: unknown): UpdateEvent | null {
  if (method === 'deleteMessages') return deletedEvent(result);
  if (method === 'sendMessage') return scheduledNewEvent(result);
  if (method === 'editMessage') return scheduledEditEvent(result) ?? editedEvent(result);
  if (method === 'setMessagePinned') return messagePinnedEvent(result);
  if (method === 'setMuted') return mutedEvent(result);
  if (method === 'setBlocked') return blockedEvent(result);
  if (method === 'setAutoDelete') return autoDeleteEvent(result);
  if (method === 'saveDraft') return draftEvent(result);
  if (method === 'updateMyProfile' || method === 'setMyUsername' || method === 'deleteMyProfilePhoto') return meEvent(result);
  if (method === 'updateChatProfile' || method === 'deleteChatProfilePhoto') return chatProfileEvent(result);
  if (method === 'leaveChat') return leftEvent(result);
  if (method === 'deleteChat') return chatDeletedEvent(result);
  if (method === 'deleteScheduledMessages' || method === 'sendScheduled') return scheduledDeletedEvent(result);
  return null;
}
