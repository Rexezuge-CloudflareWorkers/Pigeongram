import { getMarkedPeerId, Long, PeersIndex, RawUpdateInfo } from '@mtcute/core';
import type { tl } from '@mtcute/core';
import { describe, expect, it } from 'vitest';
import { encodeBase64 } from '../../packages/backend-services/src/session/base64';
import { CallRegistry } from '../../packages/backend-services/src/session/call-registry';
import { chatProfileEvent, meEvent } from '../../packages/backend-services/src/session/echo-events';
import {
  deletedEvent,
  echoEvent,
  editedEvent,
  mapRawUpdate,
  messagePinnedEvent,
} from '../../packages/backend-services/src/session/updates';

const rawUser = {
  _: 'user',
  id: 1,
  self: false,
  contact: false,
  mutualContact: false,
  deleted: false,
  bot: false,
  botChatHistory: false,
  botNochats: false,
  verified: false,
  restricted: false,
  min: false,
  firstName: 'Ada',
  lastName: 'Lovelace',
} as unknown as tl.RawUser;

const rawChannel = {
  _: 'channel',
  id: 20,
  title: 'Announcements',
  broadcast: true,
  megagroup: false,
  date: 1_700_000_000,
  accessHash: Long.fromNumber(20_000),
} as unknown as tl.RawChannel;

const peers = PeersIndex.from({ users: [rawUser], chats: [rawChannel] });

const callProtocol: tl.TypePhoneCallProtocol = {
  _: 'phoneCallProtocol',
  udpP2p: true,
  udpReflector: true,
  minLayer: 65,
  maxLayer: 92,
  libraryVersions: ['13.0.0'],
};

function info(update: Record<string, unknown>): RawUpdateInfo {
  return new RawUpdateInfo(update as unknown as tl.TypeUpdate, peers);
}

function rawMessage(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    _: 'message',
    id: 7,
    peerId: { _: 'peerUser', userId: 1 },
    fromId: { _: 'peerUser', userId: 1 },
    date: 1_700_000_000,
    message: 'hi',
    out: false,
    ...overrides,
  };
}

describe('mapRawUpdate', () => {
  it('turns new messages into new_message events', () => {
    const event = mapRawUpdate(info({ _: 'updateNewMessage', message: rawMessage(), pts: 1, ptsCount: 1 }));
    expect(event).toMatchObject({
      type: 'new_message',
      message: { id: 7, chatId: 1, text: 'hi' },
    });
  });

  it('handles channel messages with the marked channel id', () => {
    const event = mapRawUpdate(
      info({
        _: 'updateNewChannelMessage',
        message: rawMessage({ peerId: { _: 'peerChannel', channelId: 20 }, fromId: null }),
        pts: 2,
        ptsCount: 1,
      }),
    );
    expect(event).toMatchObject({
      type: 'new_message',
      message: { chatId: getMarkedPeerId(20, 'channel') },
    });
  });

  it('turns edit updates into edit_message events', () => {
    const event = mapRawUpdate(info({ _: 'updateEditMessage', message: rawMessage({ message: 'edited' }), pts: 3, ptsCount: 1 }));
    expect(event).toMatchObject({ type: 'edit_message', message: { text: 'edited' } });
  });

  it('keeps a reaction-driven hidden edit from marking the message as edited', () => {
    const event = mapRawUpdate(
      info({
        _: 'updateEditMessage',
        message: rawMessage({
          editDate: 1_700_000_100,
          editHide: true,
          reactions: {
            _: 'messageReactions',
            results: [{ _: 'reactionCount', reaction: { _: 'reactionEmoji', emoticon: '🔥' }, count: 1, chosenOrder: 1 }],
          },
        }),
        pts: 4,
        ptsCount: 1,
      }),
    );
    expect(event).toMatchObject({
      type: 'edit_message',
      message: {
        id: 7,
        editDate: null,
        reactions: [{ emoji: '🔥', customEmojiId: null, count: 1, chosen: true }],
      },
    });
  });

  it('maps reaction updates with the aggregate list', () => {
    const event = mapRawUpdate(
      info({
        _: 'updateMessageReactions',
        peer: { _: 'peerUser', userId: 1 },
        msgId: 7,
        reactions: {
          _: 'messageReactions',
          results: [{ _: 'reactionCount', reaction: { _: 'reactionEmoji', emoticon: '🔥' }, count: 2, chosenOrder: 1 }],
        },
        pts: 7,
        ptsCount: 1,
      }),
    );
    expect(event).toEqual({
      type: 'reactions',
      chatId: 1,
      messageId: 7,
      reactions: [{ emoji: '🔥', customEmojiId: null, count: 2, chosen: true }],
    });

    const channelEvent = mapRawUpdate(
      info({
        _: 'updateMessageReactions',
        peer: { _: 'peerChannel', channelId: 20 },
        msgId: 9,
        reactions: { _: 'messageReactions', results: [] },
        pts: 8,
        ptsCount: 1,
      }),
    );
    expect(channelEvent).toEqual({
      type: 'reactions',
      chatId: getMarkedPeerId(20, 'channel'),
      messageId: 9,
      reactions: [],
    });
  });

  it('maps a channel view update onto the marked chat id', () => {
    const event = mapRawUpdate(info({ _: 'updateChannelMessageViews', channelId: 20, id: 7, views: 1234 }));
    expect(event).toEqual({
      type: 'views',
      chatId: getMarkedPeerId(20, 'channel'),
      messageId: 7,
      views: 1234,
    });
  });

  it('maps a full poll update onto the poll DTO', () => {
    const event = mapRawUpdate(
      info({
        _: 'updateMessagePoll',
        peer: { _: 'peerUser', userId: 1 },
        msgId: 7,
        pollId: Long.fromNumber(1_234_567_890),
        poll: {
          _: 'poll',
          id: Long.fromNumber(1_234_567_890),
          question: { _: 'textWithEntities', text: 'Tea or coffee?', entities: [] },
          answers: [{ _: 'pollAnswer', text: { _: 'textWithEntities', text: 'Tea', entities: [] }, option: new Uint8Array([1]) }],
        },
        results: {
          _: 'pollResults',
          totalVoters: 1,
          results: [{ _: 'pollAnswerVoters', option: new Uint8Array([1]), voters: 1, chosen: true }],
        },
        pts: 9,
        ptsCount: 1,
      }),
    );
    expect(event).toMatchObject({
      type: 'poll',
      chatId: 1,
      messageId: 7,
      pollId: '1234567890',
      poll: {
        id: '1234567890',
        question: 'Tea or coffee?',
        totalVoters: 1,
        answers: [{ text: 'Tea', voters: 1, chosen: true, correct: null }],
      },
    });
  });

  it('passes a short poll update on as "recheck this poll"', () => {
    const event = mapRawUpdate(info({ _: 'updateMessagePoll', pollId: Long.fromNumber(1_234_567_890), pts: 10, ptsCount: 1 }));
    expect(event).toEqual({ type: 'poll', chatId: null, messageId: null, pollId: '1234567890', poll: null });
  });

  it('maps a public poll vote onto its poll id', () => {
    const event = mapRawUpdate(
      info({
        _: 'updateMessagePollVote',
        pollId: Long.fromNumber(1_234_567_890),
        peer: { _: 'peerChannel', channelId: 20 },
        options: [new Uint8Array([1])],
        pts: 11,
        ptsCount: 1,
      }),
    );
    expect(event).toEqual({
      type: 'poll',
      chatId: getMarkedPeerId(20, 'channel'),
      messageId: null,
      pollId: '1234567890',
      poll: null,
    });
  });

  it('maps inbox reads with the remaining unread count', () => {
    const event = mapRawUpdate(
      info({
        _: 'updateReadHistoryInbox',
        peer: { _: 'peerUser', userId: 1 },
        maxId: 12,
        stillUnreadCount: 3,
        pts: 4,
        ptsCount: 1,
      }),
    );
    expect(event).toEqual({ type: 'read', chatId: 1, maxId: 12, unread: 3, inbox: true });
  });

  it('maps outbox and channel reads onto marked ids', () => {
    expect(
      mapRawUpdate(
        info({
          _: 'updateReadHistoryOutbox',
          peer: { _: 'peerUser', userId: 1 },
          maxId: 9,
          pts: 5,
          ptsCount: 1,
        }),
      ),
    ).toEqual({ type: 'read', chatId: 1, maxId: 9, unread: 0, inbox: false });

    expect(
      mapRawUpdate(
        info({
          _: 'updateReadChannelInbox',
          channelId: 20,
          maxId: 99,
          stillUnreadCount: 0,
          pts: 6,
          ptsCount: 1,
        }),
      ),
    ).toEqual({ type: 'read', chatId: getMarkedPeerId(20, 'channel'), maxId: 99, unread: 0, inbox: true });

    expect(
      mapRawUpdate(
        info({
          _: 'updateReadChannelOutbox',
          channelId: 20,
          maxId: 98,
          pts: 7,
          ptsCount: 1,
        }),
      ),
    ).toEqual({ type: 'read', chatId: getMarkedPeerId(20, 'channel'), maxId: 98, unread: 0, inbox: false });
  });

  it('turns a presence change into a user_status event', () => {
    expect(mapRawUpdate(info({ _: 'updateUserStatus', userId: 1, status: { _: 'userStatusOnline' } }))).toEqual({
      type: 'user_status',
      userId: 1,
      presence: { status: 'online', lastSeenAt: null },
    });
    expect(mapRawUpdate(info({ _: 'updateUserStatus', userId: 1, status: { _: 'userStatusOffline', wasOnline: 1_700_000_000 } }))).toEqual({
      type: 'user_status',
      userId: 1,
      presence: { status: 'offline', lastSeenAt: 1_700_000_000_000 },
    });
  });

  it('reports an unknown status as no presence at all', () => {
    expect(mapRawUpdate(info({ _: 'updateUserStatus', userId: 1, status: { _: 'userStatusEmpty' } }))).toEqual({
      type: 'user_status',
      userId: 1,
      presence: null,
    });
  });

  it('turns a private typing update into a typing event with the resolved name', () => {
    expect(mapRawUpdate(info({ _: 'updateUserTyping', userId: 1, action: { _: 'sendMessageTypingAction' } }))).toEqual({
      type: 'typing',
      chatId: 1,
      userId: 1,
      userTitle: 'Ada Lovelace',
      action: 'typing',
    });
    expect(mapRawUpdate(info({ _: 'updateUserTyping', userId: 1, action: { _: 'sendMessageRecordAudioAction' } }))).toEqual({
      type: 'typing',
      chatId: 1,
      userId: 1,
      userTitle: 'Ada Lovelace',
      action: 'recording',
    });
    expect(mapRawUpdate(info({ _: 'updateUserTyping', userId: 1, action: { _: 'sendMessageCancelAction' } }))).toEqual({
      type: 'typing',
      chatId: 1,
      userId: 1,
      userTitle: 'Ada Lovelace',
      action: 'cancel',
    });
  });

  it('turns group and channel typing into typing events in their own chats', () => {
    expect(
      mapRawUpdate(
        info({
          _: 'updateChatUserTyping',
          chatId: 5,
          fromId: { _: 'peerUser', userId: 1 },
          action: { _: 'sendMessageTypingAction' },
        }),
      ),
    ).toEqual({
      type: 'typing',
      chatId: getMarkedPeerId(5, 'chat'),
      userId: 1,
      userTitle: 'Ada Lovelace',
      action: 'typing',
      topicId: null,
    });
    expect(
      mapRawUpdate(
        info({
          _: 'updateChannelUserTyping',
          channelId: 20,
          fromId: { _: 'peerUser', userId: 1 },
          action: { _: 'sendMessageRecordAudioAction' },
        }),
      ),
    ).toEqual({
      type: 'typing',
      chatId: getMarkedPeerId(20, 'channel'),
      userId: 1,
      userTitle: 'Ada Lovelace',
      action: 'recording',
      topicId: null,
    });
  });

  it('carries the forum topic of channel typing onto the event', () => {
    expect(
      mapRawUpdate(
        info({
          _: 'updateChannelUserTyping',
          channelId: 20,
          topMsgId: 9,
          fromId: { _: 'peerUser', userId: 1 },
          action: { _: 'sendMessageTypingAction' },
        }),
      ),
    ).toEqual({
      type: 'typing',
      chatId: getMarkedPeerId(20, 'channel'),
      userId: 1,
      userTitle: 'Ada Lovelace',
      action: 'typing',
      topicId: 9,
    });
  });

  it('leaves an anonymous admin unnamed, crediting the chat itself', () => {
    expect(
      mapRawUpdate(
        info({
          _: 'updateChannelUserTyping',
          channelId: 20,
          fromId: { _: 'peerChannel', channelId: 20 },
          action: { _: 'sendMessageTypingAction' },
        }),
      ),
    ).toEqual({
      type: 'typing',
      chatId: getMarkedPeerId(20, 'channel'),
      userId: getMarkedPeerId(20, 'channel'),
      userTitle: null,
      action: 'typing',
      topicId: null,
    });
  });

  it('does not surface typing actions this client does not show', () => {
    expect(
      mapRawUpdate(info({ _: 'updateUserTyping', userId: 1, action: { _: 'sendMessageUploadPhotoAction', progress: 40 } })),
    ).toBeNull();
    expect(
      mapRawUpdate(
        info({
          _: 'updateChannelUserTyping',
          channelId: 20,
          fromId: { _: 'peerUser', userId: 1 },
          action: { _: 'sendMessageGeoLocationAction' },
        }),
      ),
    ).toBeNull();
  });

  it('drops a private envelope that names a topic (a bot private forum)', () => {
    expect(mapRawUpdate(info({ _: 'updateUserTyping', userId: 1, topMsgId: 9, action: { _: 'sendMessageTypingAction' } }))).toBeNull();
  });

  it('turns a dialog pin update into a pinned event', () => {
    expect(
      mapRawUpdate(
        info({
          _: 'updateDialogPinned',
          pinned: true,
          folderId: 0,
          peer: { _: 'dialogPeer', peer: { _: 'peerUser', userId: 1 } },
        }),
      ),
    ).toEqual({ type: 'pinned', chatId: 1, pinned: true });

    expect(
      mapRawUpdate(
        info({
          _: 'updateDialogPinned',
          pinned: false,
          peer: { _: 'dialogPeer', peer: { _: 'peerChannel', channelId: 20 } },
        }),
      ),
    ).toEqual({ type: 'pinned', chatId: getMarkedPeerId(20, 'channel'), pinned: false });
  });

  it('reads a missing pinned flag as unpinned', () => {
    expect(
      mapRawUpdate(
        info({
          _: 'updateDialogPinned',
          peer: { _: 'dialogPeer', peer: { _: 'peerUser', userId: 1 } },
        }),
      ),
    ).toEqual({ type: 'pinned', chatId: 1, pinned: false });
  });

  it('turns a notify-settings update into a muted event', () => {
    const future = Math.floor(Date.now() / 1000) + 3600;
    expect(
      mapRawUpdate(
        info({
          _: 'updateNotifySettings',
          peer: { _: 'notifyPeer', peer: { _: 'peerUser', userId: 1 } },
          notifySettings: { _: 'peerNotifySettings', muteUntil: future },
        }),
      ),
    ).toEqual({ type: 'muted', chatId: 1, muted: true, muteUntil: future });

    // A `muteUntil` in the past reads as unmuted, whatever `silent` says:
    // the timestamp is the one mtcute's own dialog reading trusts.
    expect(
      mapRawUpdate(
        info({
          _: 'updateNotifySettings',
          peer: { _: 'notifyPeer', peer: { _: 'peerChannel', channelId: 20 } },
          notifySettings: { _: 'peerNotifySettings', muteUntil: 0, silent: true },
        }),
      ),
    ).toEqual({ type: 'muted', chatId: getMarkedPeerId(20, 'channel'), muted: false, muteUntil: null });

    // Without a timestamp, the silent flag decides.
    expect(
      mapRawUpdate(
        info({
          _: 'updateNotifySettings',
          peer: { _: 'notifyPeer', peer: { _: 'peerUser', userId: 1 } },
          notifySettings: { _: 'peerNotifySettings', silent: true },
        }),
      ),
    ).toEqual({ type: 'muted', chatId: 1, muted: true, muteUntil: null });

    // The forever sentinel another client sent is a permanent mute: no expiry.
    expect(
      mapRawUpdate(
        info({
          _: 'updateNotifySettings',
          peer: { _: 'notifyPeer', peer: { _: 'peerUser', userId: 1 } },
          notifySettings: { _: 'peerNotifySettings', muteUntil: 0x7f_ff_ff_ff },
        }),
      ),
    ).toEqual({ type: 'muted', chatId: 1, muted: true, muteUntil: null });
  });

  it('ignores account-wide notification scopes, which name no chat', () => {
    expect(
      mapRawUpdate(
        info({
          _: 'updateNotifySettings',
          peer: { _: 'notifyUsers' },
          notifySettings: { _: 'peerNotifySettings', silent: true },
        }),
      ),
    ).toBeNull();
    expect(
      mapRawUpdate(
        info({
          _: 'updateNotifySettings',
          peer: { _: 'notifyBroadcasts' },
          notifySettings: { _: 'peerNotifySettings', silent: true },
        }),
      ),
    ).toBeNull();
  });

  it('turns a dialog-unread-mark update into an unread_marked event', () => {
    expect(
      mapRawUpdate(
        info({
          _: 'updateDialogUnreadMark',
          unread: true,
          peer: { _: 'dialogPeer', peer: { _: 'peerUser', userId: 1 } },
        }),
      ),
    ).toEqual({ type: 'unread_marked', chatId: 1, marked: true });

    // The flag's absence is the cleared mark.
    expect(
      mapRawUpdate(
        info({
          _: 'updateDialogUnreadMark',
          peer: { _: 'dialogPeer', peer: { _: 'peerChannel', channelId: 20 } },
        }),
      ),
    ).toEqual({ type: 'unread_marked', chatId: getMarkedPeerId(20, 'channel'), marked: false });
  });

  it('ignores a monoforum topic mark and a non-dialog peer wrapper', () => {
    // A saved peer beside the mark names a monoforum topic, which this
    // client has no surface for.
    expect(
      mapRawUpdate(
        info({
          _: 'updateDialogUnreadMark',
          unread: true,
          peer: { _: 'dialogPeer', peer: { _: 'peerUser', userId: 1 } },
          savedPeerId: { _: 'peerUser', userId: 9 },
        }),
      ),
    ).toBeNull();
    expect(
      mapRawUpdate(
        info({
          _: 'updateDialogUnreadMark',
          unread: true,
          peer: { _: 'dialogPeerFolder', folderId: 1 },
        }),
      ),
    ).toBeNull();
  });

  it('turns a history-TTL update into an auto_delete event', () => {
    expect(
      mapRawUpdate(
        info({
          _: 'updatePeerHistoryTTL',
          peer: { _: 'peerUser', userId: 1 },
          ttlPeriod: 604_800,
        }),
      ),
    ).toEqual({ type: 'auto_delete', chatId: 1, periodSeconds: 604_800 });

    expect(
      mapRawUpdate(
        info({
          _: 'updatePeerHistoryTTL',
          peer: { _: 'peerChannel', channelId: 20 },
          ttlPeriod: 86_400,
        }),
      ),
    ).toEqual({ type: 'auto_delete', chatId: getMarkedPeerId(20, 'channel'), periodSeconds: 86_400 });
  });

  it('reads a missing TTL flag on the update as the timer being cleared', () => {
    expect(
      mapRawUpdate(
        info({
          _: 'updatePeerHistoryTTL',
          peer: { _: 'peerUser', userId: 1 },
        }),
      ),
    ).toEqual({ type: 'auto_delete', chatId: 1, periodSeconds: 0 });
  });

  it('turns a settled auto-delete RPC into the echo event a second tab needs', () => {
    expect(echoEvent('setAutoDelete', { chatId: 1, periodSeconds: 604_800, autoDelete: true })).toEqual({
      type: 'auto_delete',
      chatId: 1,
      periodSeconds: 604_800,
    });
    expect(echoEvent('setAutoDelete', { chatId: 1, periodSeconds: 0, autoDelete: true })).toEqual({
      type: 'auto_delete',
      chatId: 1,
      periodSeconds: 0,
    });
    expect(echoEvent('setAutoDelete', { chatId: 1, periodSeconds: 604_800 })).toBeNull();
    expect(echoEvent('setAutoDelete', null)).toBeNull();
  });

  it('turns a settled unread-mark RPC into the echo event a second tab needs', () => {
    expect(echoEvent('setUnreadMarked', { chatId: 1, unreadMarked: true })).toEqual({
      type: 'unread_marked',
      chatId: 1,
      marked: true,
    });
    expect(echoEvent('setUnreadMarked', { chatId: 1, unreadMarked: false })).toEqual({
      type: 'unread_marked',
      chatId: 1,
      marked: false,
    });
    expect(echoEvent('setUnreadMarked', { chatId: 1 })).toBeNull();
    expect(echoEvent('setUnreadMarked', null)).toBeNull();
  });

  it('ignores updates the bridge has no event for', () => {
    expect(mapRawUpdate(info({ _: 'updateBotCallbackQuery', queryId: 1 }))).toBeNull();
    // A typing envelope without its action names no state either.
    expect(mapRawUpdate(info({ _: 'updateUserTyping', userId: 1 }))).toBeNull();
  });

  it('turns a call update into a call event and remembers its access hash', () => {
    const calls = new CallRegistry();
    const event = mapRawUpdate(
      info({
        _: 'updatePhoneCall',
        phoneCall: {
          _: 'phoneCallRequested',
          id: Long.fromNumber(1000),
          accessHash: Long.fromNumber(555),
          date: 1_700_000_000,
          adminId: 1,
          participantId: 2,
          gAHash: new Uint8Array(32).fill(3),
          protocol: callProtocol,
        },
      }),
      calls,
    );

    expect(event?.type).toBe('call');
    const call = (event as { call: { id: string; state: string; gAHash: string | null } }).call;
    expect(call.id).toBe('1000');
    expect(call.state).toBe('requested');
    expect(call.gAHash).toBe(encodeBase64(new Uint8Array(32).fill(3)));
    // The hash never crosses the bridge, but the engine keeps it: the browser
    // names the call by its id alone.
    expect(calls.accessHash('1000')).toBe('555');
  });

  it('turns a signalling packet into an opaque call_signaling event', () => {
    const event = mapRawUpdate(
      info({
        _: 'updatePhoneCallSignalingData',
        phoneCallId: Long.fromNumber(1000),
        data: new Uint8Array([1, 2, 3]),
      }),
    );

    expect(event).toEqual({
      type: 'call_signaling',
      callId: '1000',
      data: encodeBase64(new Uint8Array([1, 2, 3])),
    });
  });
});

describe('chat participants', () => {
  it('turns a new channel participant into a chat_member event with the member whole', () => {
    const event = mapRawUpdate(
      info({
        _: 'updateChannelParticipant',
        channelId: 20,
        userId: 1,
        actorId: 1,
        date: 1_700_000_000,
        qts: 3,
        newParticipant: {
          _: 'channelParticipantAdmin',
          userId: 1,
          inviterId: 1,
          promotedBy: 1,
          date: 1_700_000_000,
          adminRights: { _: 'chatAdminRights', deleteMessages: true },
        },
      }),
    );

    expect(event).toMatchObject({
      type: 'chat_member',
      chatId: getMarkedPeerId(20, 'channel'),
      userId: 1,
      member: { role: 'admin', adminRights: { deleteMessages: true, pinMessages: false } },
    });
  });

  it('carries a restricted member banned rights as permissions', () => {
    const event = mapRawUpdate(
      info({
        _: 'updateChannelParticipant',
        channelId: 20,
        userId: 1,
        actorId: 1,
        date: 1_700_000_000,
        qts: 4,
        newParticipant: {
          _: 'channelParticipantBanned',
          peer: { _: 'peerUser', userId: 1 },
          kickedBy: 1,
          date: 1_700_000_000,
          bannedRights: { _: 'chatBannedRights', sendMessages: true, pinMessages: true },
        },
      }),
    );

    expect(event).toMatchObject({
      type: 'chat_member',
      member: { role: 'restricted', permissions: { sendMessages: false, pinMessages: false, sendMedia: true } },
    });
  });

  it('reads a departure — a left standing, or no new participant — as member null', () => {
    const base = { _: 'updateChannelParticipant', channelId: 20, userId: 1, actorId: 1, date: 1_700_000_000, qts: 5 };

    expect(mapRawUpdate(info({ ...base, newParticipant: { _: 'channelParticipantLeft', userId: 1 } }))).toMatchObject({
      type: 'chat_member',
      member: null,
    });
    expect(mapRawUpdate(info(base))).toMatchObject({ type: 'chat_member', member: null });
    // A user the peer index does not carry must not throw the mapping: the
    // event still names the change, with no row to fold.
    expect(
      mapRawUpdate(
        info({ ...base, userId: 999, newParticipant: { _: 'channelParticipant', userId: 999, inviterId: 1, date: 1_700_000_000 } }),
      ),
    ).toMatchObject({ type: 'chat_member', userId: 999, member: null });
  });

  it('echoes a member write only with its marker and a shapely member', () => {
    const member = { peer: { id: 1 }, role: 'admin' };

    expect(echoEvent('setChatMemberRole', { chatId: -100_020, userId: 1, member, chatMember: true })).toEqual({
      type: 'chat_member',
      chatId: -100_020,
      userId: 1,
      member,
    });
    expect(echoEvent('kickChatMember', { chatId: -100_020, userId: 1, member: null, chatMember: true })).toEqual({
      type: 'chat_member',
      chatId: -100_020,
      userId: 1,
      member: null,
    });
    expect(echoEvent('setChatMemberBanned', { chatId: -100_020, userId: 1, member })).toBeNull();
    expect(echoEvent('setChatMemberBanned', { chatId: -100_020, userId: 1, member: 7, chatMember: true })).toBeNull();
    expect(echoEvent('setChatMemberBanned', null)).toBeNull();
  });
});

describe('deletions', () => {
  it('names the chat a channel deletion belongs to', () => {
    const event = mapRawUpdate(info({ _: 'updateDeleteChannelMessages', channelId: 20, messages: [7, 9], pts: 4, ptsCount: 1 }));

    expect(event).toEqual({ type: 'deleted', chatId: getMarkedPeerId(20, 'channel'), messageIds: [7, 9] });
  });

  it('maps the peerless account deletion with a null chat', () => {
    const event = mapRawUpdate(info({ _: 'updateDeleteMessages', messages: [1, 2], pts: 5, ptsCount: 1 }));

    expect(event).toEqual({ type: 'deleted', chatId: null, messageIds: [1, 2] });
  });

  it('turns a settled delete RPC into the event a second tab needs', () => {
    expect(deletedEvent({ chatId: 1, messageIds: [8, 9] })).toEqual({ type: 'deleted', chatId: 1, messageIds: [8, 9] });
  });

  it('derives no event from a result that carries no ids', () => {
    expect(deletedEvent(null)).toBeNull();
    expect(deletedEvent({})).toBeNull();
    expect(deletedEvent({ chatId: 1, messageIds: [] })).toBeNull();
    expect(deletedEvent({ chatId: 'one', messageIds: [1] })).toBeNull();
    expect(deletedEvent({ chatId: 1, messageIds: ['one', 2] })).toEqual({ type: 'deleted', chatId: 1, messageIds: [2] });
  });
});

describe('message pins', () => {
  it('maps the account-level pin step for a private chat or basic group', () => {
    const event = mapRawUpdate(
      info({
        _: 'updatePinnedMessages',
        peer: { _: 'peerUser', userId: 1 },
        messages: [7, 9],
        pinned: true,
        pts: 10,
        ptsCount: 1,
      }),
    );
    expect(event).toEqual({ type: 'message_pinned', chatId: 1, messageIds: [7, 9], pinned: true });
  });

  it('maps a channel pin with the marked channel id', () => {
    const event = mapRawUpdate(
      info({
        _: 'updatePinnedChannelMessages',
        channelId: 20,
        messages: [12],
        pinned: false,
        pts: 11,
        ptsCount: 1,
      }),
    );
    expect(event).toEqual({
      type: 'message_pinned',
      chatId: getMarkedPeerId(20, 'channel'),
      messageIds: [12],
      pinned: false,
    });
  });

  it('turns a settled pin RPC into the event a second tab needs', () => {
    expect(messagePinnedEvent({ chatId: 1, messageId: 7, pinned: true })).toEqual({
      type: 'message_pinned',
      chatId: 1,
      messageIds: [7],
      pinned: true,
    });
  });

  it('derives no event from a result without the pin state', () => {
    expect(messagePinnedEvent(null)).toBeNull();
    expect(messagePinnedEvent({})).toBeNull();
    expect(messagePinnedEvent({ chatId: 1, messageId: 7 })).toBeNull();
  });
});

describe('edits', () => {
  it('turns a settled edit RPC into the event a second tab needs', () => {
    const message = { id: 7, chatId: 1, text: 'edited', editDate: 1_700_000_100_000 } as never;
    expect(editedEvent({ message })).toEqual({ type: 'edit_message', message });
  });

  it('derives no event from a result without a message', () => {
    expect(editedEvent(null)).toBeNull();
    expect(editedEvent({})).toBeNull();
    expect(editedEvent({ message: null })).toBeNull();
  });
});

describe('profile echoes', () => {
  const me = { id: 9, firstName: 'Ada', lastName: null, username: 'ada', phone: null, photo: null };

  it('turns an own-profile result into the me event', () => {
    expect(meEvent({ me })).toEqual({ type: 'me', me });
    expect(meEvent(null)).toBeNull();
    expect(meEvent({})).toBeNull();
    expect(echoEvent('updateMyProfile', { me })).toEqual({ type: 'me', me });
    expect(echoEvent('deleteMyProfilePhoto', { me })).toEqual({ type: 'me', me });
  });

  it('turns a chat profile result into an event with only the touched fields', () => {
    expect(chatProfileEvent({ chatId: -10_020, title: 'T', chatProfile: true })).toEqual({
      type: 'chat_profile',
      chatId: -10_020,
      title: 'T',
    });
    expect(chatProfileEvent({ chatId: -10_020, about: null, photo: null, chatProfile: true })).toEqual({
      type: 'chat_profile',
      chatId: -10_020,
      about: null,
      photo: null,
    });
    expect(chatProfileEvent({ chatId: -10_020, title: 'T' })).toBeNull();
    expect(chatProfileEvent(null)).toBeNull();
    expect(echoEvent('updateChatProfile', { chatId: -10_020, title: 'T', chatProfile: true })).toEqual({
      type: 'chat_profile',
      chatId: -10_020,
      title: 'T',
    });
  });
});
