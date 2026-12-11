/**
The server→client update contract, split from `types.ts` so the mirrored
contract module stays under the god-file cap. `types.ts` re-exports it, so a
caller importing `UpdateEvent` from the shared barrel sees one contract.
*/

import type { CallDto } from './call-types';
import type { ChatMemberDto } from './member-types';
import type { MeDto, MessageDto, MessagePollDto, MessageReactionDto, PeerId, PresenceDto } from './types';

/**
Updates pushed over the `/user/updates` WebSocket.
*/
export type UpdateEvent =
  | { type: 'new_message'; message: MessageDto }
  | { type: 'edit_message'; message: MessageDto }
  | { type: 'scheduled_new'; message: MessageDto }
  | { type: 'scheduled_edit'; message: MessageDto }
  | {
      type: 'scheduled_deleted';
      chatId: PeerId;
      messageIds: number[];
      /**
      Live copies of messages that were sent, not merely dropped from the
      queue. Telegram includes them in a `sendScheduled` answer; a raw delete
      update names only ids, and the accompanying `new_message` carries the body.
      */
      sentMessages?: MessageDto[];
    }
  | {
      type: 'pinned';
      /**
      Marked id of the chat whose pin state changed.
      */
      chatId: PeerId;
      /**
      The chat's new state: `true` when it was pinned, `false` when unpinned.
      */
      pinned: boolean;
    }
  | {
      type: 'left';
      /**
      Marked id of the chat the account left. The engine echoes this because
      mtcute swallows the leave's own update, so another tab of the account
      would otherwise keep the chat until its next list read.
      */
      chatId: PeerId;
    }
  | {
      type: 'chat_deleted';
      /**
      Id of the private chat whose history was deleted. `deleteHistory` answers
      with a quiet pts step, so the engine echoes it: another tab would keep
      the row until its next list read otherwise.
      */
      chatId: PeerId;
    }
  | {
      type: 'muted';
      /**
      Marked id of the chat whose notification state changed.
      */
      chatId: PeerId;
      /**
      The chat's new state: `true` when muted, `false` when unmuted.
      */
      muted: boolean;
      /**
      When the timed mute expires, in unix seconds, or null for a permanent
      mute (and for an unmute). Optional because an event from before timed
      mutes existed carries no field; it then reads as permanent.
      */
      muteUntil?: number | null;
    }
  | {
      type: 'unread_marked';
      /**
      Marked id of the chat whose manual unread mark changed.
      */
      chatId: PeerId;
      /**
      The chat's new mark state: `true` when marked unread, `false` when the
      mark was cleared (by hand, or by opening the chat).
      */
      marked: boolean;
    }
  | {
      type: 'blocked';
      /**
      Marked id of the chat whose blocked state changed.
      */
      chatId: PeerId;
      /**
      The chat's new state: `true` when blocked, `false` when unblocked.
      */
      blocked: boolean;
    }
  | {
      type: 'auto_delete';
      /**
      Marked id of the chat whose auto-delete timer changed.
      */
      chatId: PeerId;
      /**
      The chat's new auto-delete period in seconds: `0` when the timer is off.
      */
      periodSeconds: number;
    }
  | {
      type: 'draft';
      /**
      Marked id of the chat whose draft changed.
      */
      chatId: PeerId;
      /**
      The draft's text, or null when the draft was deleted (sent or cleared).
      */
      text: string | null;
      /**
      Id of the message the draft replies to, or null for a plain draft.
      */
      replyToMsgId: number | null;
      /**
      The forum topic the draft belongs to (`1` is General), or null/absent
      for the peer's plain draft. Optional because an event from before
      topic drafts existed carries no field; it then reads as the plain
      draft.
      */
      topicId?: number | null;
      /**
      Unix milliseconds of the draft's last update.
      */
      date: number;
    }
  | {
      type: 'message_pinned';
      /**
      Marked id of the chat whose message pins changed, or null when Telegram's
      update names no peer (`updatePinnedMessages` is an account-level pts step
      for every private chat and basic group). A null chat is folded by
      matching the ids against the open window's loaded rows and its banner.
      */
      chatId: PeerId | null;
      /**
      Ids of the messages that were pinned or unpinned.
      */
      messageIds: number[];
      /**
      Whether the messages were pinned (`true`) or unpinned (`false`).
      */
      pinned: boolean;
    }
  | {
      type: 'deleted';
      /**
      Marked id of the chat the messages were deleted from, or null when
      Telegram's update names no peer (`updateDeleteMessages` is one
      account-level pts step for every private chat and basic group, and the
      engine has no per-chat pts map to resolve it). A null chat is folded by
      matching the ids against what the open window already holds.
      */
      chatId: PeerId | null;
      /**
      Ids of the deleted messages, in the chat above.
      */
      messageIds: number[];
    }
  | { type: 'reactions'; chatId: PeerId; messageId: number; reactions: MessageReactionDto[] }
  | { type: 'views'; chatId: PeerId; messageId: number; views: number }
  | {
      type: 'poll';
      /**
      Marked id of the chat holding the poll, when the update names one.
      */
      chatId: PeerId | null;
      /**
      Id of the message holding the poll, when the update names one.
      */
      messageId: number | null;
      /**
      Decimal string of the poll id: a short update names neither the chat nor
      the message, so this is what identifies the poll in the SPA.
      */
      pollId: string;
      /**
      The updated poll, or null for a short update that only says "recheck
      this poll" — the SPA refetches it with `getPollResults` then.
      */
      poll: MessagePollDto | null;
    }
  | {
      type: 'read';
      chatId: PeerId;
      maxId: number;
      /**
      Remaining unread count; only meaningful for inbox reads.
      */
      unread: number;
      /**
      Whether the account's own inbox was read (as opposed to the peer reading
      the account's messages); only inbox reads advance `readInboxMaxId`.
      */
      inbox: boolean;
    }
  | {
      type: 'user_status';
      /**
      The user's plain id, which is also the marked peer id of a user chat.
      */
      userId: PeerId;
      /**
      The new presence, or null when the status carries no state the UI can
      show (Telegram's "unknown" status).
      */
      presence: PresenceDto | null;
    }
  | {
      type: 'typing';
      /**
      Marked id of the chat the peer is typing in.
      */
      chatId: PeerId;
      /**
      Marked id of the peer typing: the user's plain id, or — for an
      anonymous group admin, whom Telegram names only by the chat itself —
      the chat's own marked id.
      */
      userId: PeerId;
      /**
      The typing peer's display name, resolved by the engine from the update's
      peer index; null for an anonymous admin or a peer the index does not
      carry.
      */
      userTitle: string | null;
      /**
      What the peer is doing. `cancel` ends the state at once; the others are
      valid for a few seconds and the peer's client renews them while it
      lasts, so the SPA also expires them on a timer.
      */
      action: 'typing' | 'recording' | 'cancel';
      /**
      The forum topic the peer is composing in (`1` is General), or
      null/absent for the plain chat. Optional because an event from before
      topic typing existed carries no field; it then reads as the plain
      chat.
      */
      topicId?: number | null;
    }
  | {
      type: 'call';
      /**
      The call, and where it stands.
      */
      call: CallDto;
    }
  | {
      type: 'me';
      /**
      The account's own profile after an edit made from this client. The
      engine echoes it after its own profile writes (whose answers carry the
      fresh profile) and folds it into its stored snapshot, so every tab's
      account menu shows the new name and handle without a reload.
      */
      me: MeDto;
    }
  | {
      type: 'chat_profile';
      /**
      Marked id of the chat whose profile changed.
      */
      chatId: PeerId;
      /**
      The chat's new title, when the title changed.
      */
      title?: string;
      /**
      The chat's new description: a string when set, `null` when cleared,
      absent when the description was not part of the change.
      */
      about?: string | null;
      /**
      The chat's new photo version token: a string when a photo was set,
      `null` when it was removed, absent when the photo did not change.
      */
      photo?: string | null;
      /**
      The chat's new public username: a string when one was set, `null` when
      it was removed, absent when the username was not part of the change.
      */
      username?: string | null;
    }
  | {
      type: 'chat_member';
      /**
      Marked id of the chat whose participant list changed.
      */
      chatId: PeerId;
      /**
      The affected member's user id.
      */
      userId: PeerId;
      /**
      The member as Telegram now holds them, or null when they have left
      (kicked, banned out of view, or departed on their own). The engine
      echoes this after its own member writes, whose answers carry the
      read-back member; a raw participant update carries the same shape.
      */
      member: ChatMemberDto | null;
    }
  | {
      type: 'call_signaling';
      /**
      The call the packet belongs to, as its decimal id.
      */
      callId: string;
      /**
      The opaque packet, base64. It belongs to the two peers: the engine
      relays it without reading it.
      */
      data: string;
    };
