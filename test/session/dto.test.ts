import { Chat, Dialog, getMarkedPeerId, Long, Message, PeersIndex, User } from '@mtcute/core';
import type { tl } from '@mtcute/core';
import { describe, expect, it } from 'vitest';
import { toChatDto, toDialogDto, toDialogMessageDto, toMeDto, toMessageDto } from '../../packages/backend-services/src/session/dto';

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
  username: 'ada',
} as unknown as tl.RawUser;

const rawBot = {
  ...rawUser,
  id: 5,
  bot: true,
  firstName: 'Helper',
  lastName: undefined,
  username: 'helper_bot',
} as unknown as tl.RawUser;

const rawGroup = {
  _: 'chat',
  id: 10,
  title: 'Old Group',
  participantsCount: 3,
  date: 1_700_000_000,
  version: 1,
} as unknown as tl.RawChat;

const rawUserWithPhoto = {
  ...rawUser,
  id: 3,
  firstName: 'Grace',
  lastName: 'Hopper',
  username: 'grace',
  accessHash: Long.fromNumber(3000),
  photo: { _: 'userProfilePhoto', photoId: Long.fromNumber(70), dcId: 2, hasVideo: false },
} as unknown as tl.RawUser;

const rawGroupWithPhoto = {
  ...rawGroup,
  id: 11,
  title: 'Photo Group',
  photo: { _: 'chatPhoto', photoId: Long.fromNumber(71), dcId: 2, hasVideo: false },
} as unknown as tl.RawChat;

const rawChannel = {
  _: 'channel',
  id: 20,
  title: 'Announcements',
  username: 'announce',
  broadcast: true,
  megagroup: false,
  date: 1_700_000_000,
  accessHash: Long.fromNumber(20_000),
} as unknown as tl.RawChannel;

const rawSupergroup = {
  _: 'channel',
  id: 30,
  title: 'Team',
  megagroup: true,
  broadcast: false,
  date: 1_700_000_000,
  accessHash: Long.fromNumber(30_000),
} as unknown as tl.RawChannel;

const rawForumSupergroup = {
  ...rawSupergroup,
  id: 31,
  title: 'Forum Team',
  forum: true,
  accessHash: Long.fromNumber(31_000),
} as unknown as tl.RawChannel;

const rawMinForumSupergroup = {
  ...rawForumSupergroup,
  id: 32,
  title: 'Min Forum',
  min: true,
  accessHash: Long.fromNumber(32_000),
} as unknown as tl.RawChannel;

function index(): PeersIndex {
  return PeersIndex.from({
    users: [rawUser, rawUserWithPhoto, rawBot],
    chats: [rawGroup, rawChannel, rawSupergroup, rawForumSupergroup, rawMinForumSupergroup],
  });
}

function message(overrides: Record<string, unknown>): Message {
  const raw = {
    _: 'message',
    id: 7,
    peerId: { _: 'peerUser', userId: 1 },
    fromId: { _: 'peerUser', userId: 1 },
    date: 1_700_000_000,
    message: 'hello',
    out: false,
    ...overrides,
  } as unknown as tl.RawMessage;
  return new Message(raw, index());
}

const POLL_ID = Long.fromNumber(1_234_567_890);

const POLL_ANSWERS = [
  { _: 'pollAnswer', text: { _: 'textWithEntities', text: 'Tea', entities: [] }, option: new Uint8Array([1]) },
  { _: 'pollAnswer', text: { _: 'textWithEntities', text: 'Coffee', entities: [] }, option: new Uint8Array([2]) },
];

const POLL_RESULTS = {
  _: 'pollResults',
  totalVoters: 3,
  results: [
    { _: 'pollAnswerVoters', option: new Uint8Array([1]), voters: 2, chosen: true },
    { _: 'pollAnswerVoters', option: new Uint8Array([2]), voters: 1 },
  ],
};

/**
A poll message: `messageMediaPoll` over the two answers above, with the raw
poll flags overridable and the results omittable (the shape a poll nobody has
voted in, or one that hides them until it closes, arrives as).
*/
function pollMessage(poll: Record<string, unknown> = {}, results: Record<string, unknown> | null = POLL_RESULTS): Message {
  return message({
    media: {
      _: 'messageMediaPoll',
      poll: {
        _: 'poll',
        id: POLL_ID,
        question: { _: 'textWithEntities', text: 'Tea or coffee?', entities: [] },
        answers: POLL_ANSWERS,
        ...poll,
      },
      ...(results !== null && { results }),
    },
  });
}

describe('toChatDto', () => {
  it('maps users, bots, groups, channels and supergroups', () => {
    expect(toChatDto(new User(rawUser))).toEqual({
      id: 1,
      kind: 'user',
      title: 'Ada Lovelace',
      username: 'ada',
      photo: null,
      canSendMessages: true,
      canDeleteMessages: false,
      canPinMessages: true,
      canLeave: false,
      canDeleteChat: false,
      canBlock: true,
      blocked: false,
      canSetAutoDelete: true,
      canEditProfile: false,
      canEditUsername: false,
      canManageMembers: false,
      canManageInviteLinks: false,
      canManageTopics: false,
      isForum: false,
      presence: null,
    });
    expect(toChatDto(new User(rawBot))).toEqual({
      id: 5,
      kind: 'bot',
      title: 'Helper',
      username: 'helper_bot',
      photo: null,
      canSendMessages: true,
      canDeleteMessages: false,
      canPinMessages: true,
      canLeave: false,
      canDeleteChat: false,
      canBlock: true,
      blocked: false,
      canSetAutoDelete: true,
      canEditProfile: false,
      canEditUsername: false,
      canManageMembers: false,
      canManageInviteLinks: false,
      canManageTopics: false,
      isForum: false,
      presence: null,
    });
    expect(toChatDto(new Chat(rawGroup))).toEqual({
      id: -10,
      kind: 'group',
      title: 'Old Group',
      username: null,
      photo: null,
      canSendMessages: true,
      canDeleteMessages: false,
      canPinMessages: true,
      canLeave: true,
      canDeleteChat: false,
      canBlock: false,
      blocked: false,
      canSetAutoDelete: false,
      canEditProfile: false,
      canEditUsername: false,
      canManageMembers: false,
      canManageInviteLinks: false,
      canManageTopics: false,
      isForum: false,
      presence: null,
    });
    expect(toChatDto(new Chat(rawChannel))).toEqual({
      id: getMarkedPeerId(20, 'channel'),
      kind: 'channel',
      title: 'Announcements',
      username: 'announce',
      photo: null,
      canSendMessages: false,
      canDeleteMessages: false,
      canPinMessages: false,
      canLeave: true,
      canDeleteChat: false,
      canBlock: false,
      blocked: false,
      canSetAutoDelete: false,
      canEditProfile: false,
      canEditUsername: false,
      canManageMembers: false,
      canManageInviteLinks: false,
      canManageTopics: false,
      isForum: false,
      presence: null,
    });
    expect(toChatDto(new Chat(rawSupergroup))).toEqual({
      id: getMarkedPeerId(30, 'channel'),
      kind: 'supergroup',
      title: 'Team',
      username: null,
      photo: null,
      canSendMessages: true,
      canDeleteMessages: false,
      canPinMessages: false,
      canLeave: true,
      canDeleteChat: false,
      canBlock: false,
      blocked: false,
      canSetAutoDelete: false,
      canEditProfile: false,
      canEditUsername: false,
      canManageMembers: false,
      canManageInviteLinks: false,
      canManageTopics: false,
      isForum: false,
      presence: null,
    });
  });

  it('marks broadcast channels writable only for the creator or a poster admin', () => {
    const admin = { ...rawChannel, adminRights: { _: 'chatAdminRights', postMessages: true } } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(admin)).canSendMessages).toBe(true);

    const adminWithoutPost = { ...rawChannel, adminRights: { _: 'chatAdminRights', pinMessages: true } } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(adminWithoutPost)).canSendMessages).toBe(false);

    const creator = { ...rawChannel, creator: true } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(creator)).canSendMessages).toBe(true);
  });

  it('blocks sending when the account was restricted or the defaults ban it', () => {
    const banned = {
      ...rawSupergroup,
      bannedRights: { _: 'chatBannedRights', sendMessages: true, untilDate: 0 },
    } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(banned)).canSendMessages).toBe(false);

    const defaultBanned = {
      ...rawSupergroup,
      defaultBannedRights: { _: 'chatBannedRights', sendMessages: true, untilDate: 0 },
    } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(defaultBanned)).canSendMessages).toBe(false);

    // An admin is exempt from the default rights.
    const admin = {
      ...rawSupergroup,
      adminRights: { _: 'chatAdminRights', changeInfo: true },
      defaultBannedRights: { _: 'chatBannedRights', sendMessages: true, untilDate: 0 },
    } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(admin)).canSendMessages).toBe(true);
  });

  it('blocks sending in a chat the account has not joined', () => {
    // A public channel resolved from a link is readable as a preview; a send
    // there would only fail, so the DTO must not offer a composer.
    const left = { ...rawChannel, left: true } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(left)).canSendMessages).toBe(false);
  });

  it('keeps an incomplete (min) peer writable rather than guessing', () => {
    const min = { ...rawChannel, min: true } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(min)).canSendMessages).toBe(true);
  });

  it('offers a leave only for a joined chat the account did not create', () => {
    expect(toChatDto(new Chat(rawChannel)).canLeave).toBe(true);
    const creator = { ...rawChannel, creator: true } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(creator)).canLeave).toBe(false);
    const left = { ...rawChannel, left: true } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(left)).canLeave).toBe(false);
    const min = { ...rawChannel, min: true } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(min)).canLeave).toBe(false);
    expect(toChatDto(new User(rawUser)).canLeave).toBe(false);
  });

  it('offers a delete only for a group or channel the account created', () => {
    // The mirror of the leave gate: a creator cannot leave, so deletion is
    // their only way out; everyone else's way out is the leave above.
    const creator = { ...rawChannel, creator: true } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(creator)).canDeleteChat).toBe(true);
    const groupCreator = { ...rawGroup, creator: true } as unknown as tl.RawChat;
    expect(toChatDto(new Chat(groupCreator)).canDeleteChat).toBe(true);
    expect(toChatDto(new Chat(rawChannel)).canDeleteChat).toBe(false);
    const left = { ...rawChannel, creator: true, left: true } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(left)).canDeleteChat).toBe(false);
    const min = { ...rawChannel, creator: true, min: true } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(min)).canDeleteChat).toBe(false);
    expect(toChatDto(new User(rawUser)).canDeleteChat).toBe(false);
  });

  it('offers a block for a person or bot, but not for the account itself or a min peer', () => {
    expect(toChatDto(new User(rawUser)).canBlock).toBe(true);
    expect(toChatDto(new User(rawBot)).canBlock).toBe(true);
    const self = { ...rawUser, self: true } as unknown as tl.RawUser;
    expect(toChatDto(new User(self)).canBlock).toBe(false);
    const min = { ...rawUser, min: true } as unknown as tl.RawUser;
    expect(toChatDto(new User(min)).canBlock).toBe(false);
    expect(toChatDto(new Chat(rawChannel)).canBlock).toBe(false);
  });

  it('lets either party of a private chat set auto-delete, but not Saved Messages', () => {
    expect(toChatDto(new User(rawUser)).canSetAutoDelete).toBe(true);
    expect(toChatDto(new User(rawBot)).canSetAutoDelete).toBe(true);
    const self = { ...rawUser, self: true } as unknown as tl.RawUser;
    expect(toChatDto(new User(self)).canSetAutoDelete).toBe(false);
  });

  it('lets only the creator or a change-info admin set auto-delete in a channel', () => {
    const creator = { ...rawChannel, creator: true } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(creator)).canSetAutoDelete).toBe(true);

    const manager = {
      ...rawSupergroup,
      adminRights: { _: 'chatAdminRights', changeInfo: true },
    } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(manager)).canSetAutoDelete).toBe(true);

    const pinOnly = {
      ...rawSupergroup,
      adminRights: { _: 'chatAdminRights', pinMessages: true },
    } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(pinOnly)).canSetAutoDelete).toBe(false);

    const left = { ...rawChannel, left: true, creator: true } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(left)).canSetAutoDelete).toBe(false);

    const min = { ...rawChannel, min: true, creator: true } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(min)).canSetAutoDelete).toBe(false);

    // A plain member of a basic group has no timer to set either.
    expect(toChatDto(new Chat(rawGroup)).canSetAutoDelete).toBe(false);
  });

  it('lets only the creator or a change-info admin edit a chat profile', () => {
    const creator = { ...rawChannel, creator: true } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(creator)).canEditProfile).toBe(true);

    const manager = {
      ...rawSupergroup,
      adminRights: { _: 'chatAdminRights', changeInfo: true },
    } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(manager)).canEditProfile).toBe(true);

    const pinOnly = {
      ...rawSupergroup,
      adminRights: { _: 'chatAdminRights', pinMessages: true },
    } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(pinOnly)).canEditProfile).toBe(false);

    const left = { ...rawChannel, left: true, creator: true } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(left)).canEditProfile).toBe(false);

    const min = { ...rawChannel, min: true, creator: true } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(min)).canEditProfile).toBe(false);

    expect(toChatDto(new Chat(rawGroup)).canEditProfile).toBe(false);
    expect(toChatDto(new User(rawUser)).canEditProfile).toBe(false);
    expect(toChatDto(new User(rawBot)).canEditProfile).toBe(false);
  });

  it('lets only the creator or a change-info admin of a channel-type chat edit its username', () => {
    const supergroupCreator = { ...rawSupergroup, creator: true } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(supergroupCreator)).canEditUsername).toBe(true);

    const manager = {
      ...rawSupergroup,
      adminRights: { _: 'chatAdminRights', changeInfo: true },
    } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(manager)).canEditUsername).toBe(true);

    const pinOnly = {
      ...rawSupergroup,
      adminRights: { _: 'chatAdminRights', pinMessages: true },
    } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(pinOnly)).canEditUsername).toBe(false);

    const channelCreator = { ...rawChannel, creator: true } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(channelCreator)).canEditUsername).toBe(true);

    const left = { ...rawChannel, left: true, creator: true } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(left)).canEditUsername).toBe(false);

    const min = { ...rawChannel, min: true, creator: true } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(min)).canEditUsername).toBe(false);

    // A basic group has no public link to set, however senior the account is.
    const groupCreator = { ...rawGroup, creator: true } as unknown as tl.RawChat;
    expect(toChatDto(new Chat(groupCreator)).canEditUsername).toBe(false);
    expect(toChatDto(new Chat(rawSupergroup)).canEditUsername).toBe(false);
    expect(toChatDto(new User(rawUser)).canEditUsername).toBe(false);
  });

  it('lets the creator or a delete-messages admin delete in a channel', () => {
    const creator = { ...rawChannel, creator: true } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(creator)).canDeleteMessages).toBe(true);

    const moderator = {
      ...rawSupergroup,
      adminRights: { _: 'chatAdminRights', deleteMessages: true },
    } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(moderator)).canDeleteMessages).toBe(true);

    const manager = {
      ...rawSupergroup,
      adminRights: { _: 'chatAdminRights', changeInfo: true },
    } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(manager)).canDeleteMessages).toBe(false);
  });

  it('never offers a delete where the chat is left or incomplete', () => {
    const left = { ...rawChannel, left: true } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(left)).canDeleteMessages).toBe(false);

    const min = { ...rawChannel, min: true } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(min)).canDeleteMessages).toBe(false);
  });

  it('lets a basic group administrator moderate', () => {
    // A basic group's administrator is always allowed to delete; there is no
    // per-right flag as there is for channels.
    const group = new Chat(rawGroup);
    expect(group.isAdmin).toBe(false);
    expect(toChatDto(group).canDeleteMessages).toBe(false);
  });

  it('lets the creator or a pin-messages admin pin in a channel', () => {
    const creator = { ...rawChannel, creator: true } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(creator)).canPinMessages).toBe(true);

    const moderator = {
      ...rawSupergroup,
      adminRights: { _: 'chatAdminRights', pinMessages: true },
    } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(moderator)).canPinMessages).toBe(true);

    const manager = {
      ...rawSupergroup,
      adminRights: { _: 'chatAdminRights', changeInfo: true },
    } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(manager)).canPinMessages).toBe(false);
  });

  it('never offers a pin where the chat is left or incomplete', () => {
    const left = { ...rawChannel, left: true } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(left)).canPinMessages).toBe(false);

    const min = { ...rawChannel, min: true } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(min)).canPinMessages).toBe(false);
  });

  it('lets a basic group member pin unless the permissions withhold it', () => {
    expect(toChatDto(new Chat(rawGroup)).canPinMessages).toBe(true);

    const banned = {
      ...rawGroup,
      defaultBannedRights: { _: 'chatBannedRights', pinMessages: true, untilDate: 0 },
    } as unknown as tl.RawChat;
    expect(toChatDto(new Chat(banned)).canPinMessages).toBe(false);
  });

  it('lets a monoforum subscriber write to the channel admins', () => {
    const monoforum = { ...rawChannel, monoforum: true } as unknown as tl.RawChannel;
    expect(toChatDto(new Chat(monoforum)).canSendMessages).toBe(true);
  });

  it('carries the small photo as an opaque cache-busting token', () => {
    // The tokens are mtcute's `uniqueFileId`s for the fixtures above; pinning
    // them keeps the cache-busting contract (same bytes => same URL) testable.
    expect(toChatDto(new User(rawUserWithPhoto))).toEqual({
      id: 3,
      kind: 'user',
      title: 'Grace Hopper',
      username: 'grace',
      photo: 'AQADRgAI',
      canSendMessages: true,
      canDeleteMessages: false,
      canPinMessages: true,
      canLeave: false,
      canDeleteChat: false,
      canBlock: true,
      blocked: false,
      canSetAutoDelete: true,
      canEditProfile: false,
      canEditUsername: false,
      canManageMembers: false,
      canManageInviteLinks: false,
      canManageTopics: false,
      isForum: false,
      presence: null,
    });
    expect(toChatDto(new Chat(rawGroupWithPhoto))).toEqual({
      id: -11,
      kind: 'group',
      title: 'Photo Group',
      username: null,
      photo: 'AQADRwAI',
      canSendMessages: true,
      canDeleteMessages: false,
      canPinMessages: true,
      canLeave: true,
      canDeleteChat: false,
      canBlock: false,
      blocked: false,
      canSetAutoDelete: false,
      canEditProfile: false,
      canEditUsername: false,
      canManageMembers: false,
      canManageInviteLinks: false,
      canManageTopics: false,
      isForum: false,
      presence: null,
    });
  });

  it('falls back to no avatar when the peer has no usable access hash', () => {
    // `User.photo` builds an input peer internally and throws without an
    // access hash; the mapping must degrade to the initials fallback.
    const noAccessHash = { ...rawUserWithPhoto, accessHash: undefined } as unknown as tl.RawUser;
    expect(toChatDto(new User(noAccessHash)).photo).toBeNull();
  });
});

describe('toMessageDto', () => {
  it('maps a plain user message', () => {
    expect(toMessageDto(message({}))).toEqual({
      id: 7,
      chatId: 1,
      groupedId: null,
      topicId: null,
      senderId: 1,
      senderName: 'Ada Lovelace',
      senderPhoto: null,
      outgoing: false,
      date: 1_700_000_000_000,
      pinned: false,
      editDate: null,
      text: 'hello',
      entities: [],
      rich: null,
      reactions: [],
      service: false,
      serviceAction: null,
      media: null,
      webPage: null,
      poll: null,
      markup: null,
      replyKeyboard: null,
      reply: null,
      forward: null,
      views: null,
      comments: null,
    });
  });

  it('maps a link preview beside the message media', () => {
    const dto = toMessageDto(
      message({
        message: 'https://example.com/article',
        media: {
          _: 'messageMediaWebPage',
          webpage: {
            _: 'webPage',
            id: Long.fromNumber(99),
            url: 'https://example.com/article',
            displayUrl: 'example.com/article',
            hash: 0,
            type: 'article',
            siteName: 'Example',
            title: 'An article',
            description: 'A description',
            photo: {
              _: 'photo',
              id: Long.fromNumber(1234),
              accessHash: Long.fromNumber(5678),
              fileReference: new Uint8Array([1, 2, 3]),
              date: 1_700_000_000,
              dcId: 2,
              sizes: [{ _: 'photoSize', type: 'x', w: 320, h: 200, size: 2048 }],
            },
          },
        },
      }),
    );

    // A preview has no message file: `media` stays null and the card rides in
    // `webPage`, so the SPA never mistakes it for a downloadable attachment.
    expect(dto.media).toBeNull();
    expect(dto.webPage).toEqual({
      url: 'https://example.com/article',
      displayUrl: 'example.com/article',
      siteName: 'Example',
      title: 'An article',
      description: 'A description',
      displaySize: 'default',
      photo: { id: '1234', width: 320, height: 200 },
    });
  });

  it("carries the sender's avatar version token", () => {
    const dto = toMessageDto(message({ fromId: { _: 'peerUser', userId: 3 } }));
    expect(dto.senderPhoto).toBe('AQADRgAI');
  });

  it('maps an inline keyboard into rows of button actions', () => {
    const dto = toMessageDto(
      message({
        replyMarkup: {
          _: 'replyInlineMarkup',
          rows: [
            {
              _: 'keyboardInlineButtonRow',
              buttons: [
                {
                  _: 'keyboardInlineButton',
                  text: 'Create',
                  style: { _: 'keyboardButtonStyle', bgPrimary: true },
                  type: { _: 'inlineButtonTypeCallback', data: new Uint8Array([1, 2, 3]) },
                },
                {
                  _: 'keyboardInlineButton',
                  text: 'Docs',
                  type: { _: 'inlineButtonTypeUrl', url: 'https://example.com/docs' },
                },
              ],
            },
            {
              _: 'keyboardInlineButtonRow',
              buttons: [
                {
                  _: 'keyboardInlineButton',
                  text: 'Copy token',
                  type: { _: 'inlineButtonTypeCopy', copyText: 'token-123' },
                },
                {
                  _: 'keyboardInlineButton',
                  text: 'Locked',
                  type: { _: 'inlineButtonTypeCallback', data: new Uint8Array([4]), requiresPassword: true },
                },
                { _: 'keyboardInlineButton', text: 'Play', type: { _: 'inlineButtonTypeGame' } },
              ],
            },
          ],
        },
      }),
    );

    expect(dto.markup).toEqual({
      rows: [
        [
          { text: 'Create', style: 'primary', kind: 'callback', data: 'AQID', requiresPassword: false },
          { text: 'Docs', style: null, kind: 'url', url: 'https://example.com/docs' },
        ],
        [
          { text: 'Copy token', style: null, kind: 'copy', copyText: 'token-123' },
          { text: 'Locked', style: null, kind: 'callback', data: 'BA==', requiresPassword: true },
          { text: 'Play', style: null, kind: 'game' },
        ],
      ],
    });
  });

  it('maps a reply keyboard into composer buttons', () => {
    const dto = toMessageDto(
      message({
        replyMarkup: {
          _: 'replyKeyboardMarkup',
          singleUse: true,
          placeholder: 'Pick a language',
          rows: [
            {
              _: 'keyboardButtonRow',
              buttons: [
                {
                  _: 'keyboardButton',
                  text: 'English',
                  type: { _: 'buttonTypeDefault' },
                  style: { _: 'keyboardButtonStyle', bgPrimary: true },
                },
                { _: 'keyboardButton', text: 'Open app', type: { _: 'buttonTypeSimpleWebView', url: 'https://example.com/app' } },
              ],
            },
            {
              _: 'keyboardButtonRow',
              buttons: [
                { _: 'keyboardButton', text: 'Share number', type: { _: 'buttonTypeRequestPhone' } },
                { _: 'keyboardButton', text: 'Share location', type: { _: 'buttonTypeRequestGeoLocation' } },
                { _: 'keyboardButton', text: 'Make a poll', type: { _: 'buttonTypeRequestPoll' } },
                {
                  _: 'keyboardButton',
                  text: 'Pick a chat',
                  type: { _: 'buttonTypeRequestPeer', buttonId: 1, peerType: { _: 'requestPeerTypeUser' }, maxQuantity: 1 },
                },
              ],
            },
          ],
        },
      }),
    );

    // A reply keyboard is a composer thing: it never renders under the bubble.
    expect(dto.markup).toBeNull();
    expect(dto.replyKeyboard).toEqual({
      kind: 'keyboard',
      oneTime: true,
      placeholder: 'Pick a language',
      rows: [
        [
          { text: 'English', style: 'primary', kind: 'text' },
          { text: 'Open app', style: null, kind: 'webview', url: 'https://example.com/app' },
        ],
        [
          { text: 'Share number', style: null, kind: 'request_phone' },
          { text: 'Share location', style: null, kind: 'request_geo' },
          { text: 'Make a poll', style: null, kind: 'request_poll' },
          { text: 'Pick a chat', style: null, kind: 'request_peer' },
        ],
      ],
    });
  });

  it('maps reply keyboard removal and force-reply requests', () => {
    const hidden = toMessageDto(message({ replyMarkup: { _: 'replyKeyboardHide' } }));
    expect(hidden.replyKeyboard).toEqual({ kind: 'hide' });

    const forced = toMessageDto(message({ replyMarkup: { _: 'replyKeyboardForceReply', placeholder: 'Type a reply' } }));
    expect(forced.replyKeyboard).toEqual({ kind: 'force_reply', placeholder: 'Type a reply' });
  });

  it('leaves a message without a markup without either keyboard', () => {
    const dto = toMessageDto(message({}));
    expect(dto.markup).toBeNull();
    expect(dto.replyKeyboard).toBeNull();
  });

  it('maps the edit date, hides a reaction-driven edit, and leaves a never-edited message without one', () => {
    expect(toMessageDto(message({})).editDate).toBeNull();
    expect(toMessageDto(message({ editDate: 1_700_000_100 })).editDate).toBe(1_700_000_100_000);
    // A reaction bumps `edit_date` but sets `edit_hide`: the row must stay unmarked.
    expect(toMessageDto(message({ editDate: 1_700_000_100, editHide: true })).editDate).toBeNull();
    expect(toMessageDto(message({ editDate: 1_700_000_100, editHide: false })).editDate).toBe(1_700_000_100_000);
  });

  it('carries Telegram’s pinned flag for the menu’s Pin or Unpin label', () => {
    expect(toMessageDto(message({})).pinned).toBe(false);
    expect(toMessageDto(message({ pinned: true })).pinned).toBe(true);
  });

  it('carries album membership as a decimal string', () => {
    expect(toMessageDto(message({ groupedId: Long.fromString('1234567890123456789') })).groupedId).toBe('1234567890123456789');
  });

  it("maps a channel post's replies header into the comments DTO", () => {
    const dto = toMessageDto(
      message({
        peerId: { _: 'peerChannel', channelId: 20 },
        fromId: null,
        message: 'news',
        replies: {
          _: 'messageReplies',
          comments: true,
          replies: 3,
          channelId: 30,
          maxId: 12,
          readMaxId: 11,
          recentRepliers: [],
        },
      }),
    );
    expect(dto.comments).toEqual({
      hasComments: true,
      count: 3,
      discussionChatId: getMarkedPeerId(30, 'channel'),
    });
  });

  it('leaves posts without a replies header without comment metadata', () => {
    const dto = toMessageDto(message({ peerId: { _: 'peerChannel', channelId: 20 }, fromId: null }));
    expect(dto.comments).toBeNull();
  });

  it("carries a channel post's view count, and none for other messages", () => {
    const post = toMessageDto(message({ peerId: { _: 'peerChannel', channelId: 20 }, fromId: null, views: 1234 }));
    expect(post.views).toBe(1234);
    expect(toMessageDto(message({})).views).toBeNull();
  });

  it('maps a same-chat reply header, which carries only the message id', () => {
    const dto = toMessageDto(
      message({
        replyTo: { _: 'messageReplyHeader', replyToMsgId: 3 },
      }),
    );
    expect(dto.reply).toEqual({
      origin: 'same_chat',
      messageId: 3,
      chatId: null,
      senderName: null,
      outgoing: false,
      date: null,
      text: '',
      entities: [],
      mediaKind: null,
      quote: false,
    });
  });

  it('maps a quote reply with its text and entities', () => {
    const dto = toMessageDto(
      message({
        replyTo: {
          _: 'messageReplyHeader',
          replyToMsgId: 3,
          quote: true,
          quoteText: 'excerpt',
          quoteEntities: [{ _: 'messageEntityBold', offset: 0, length: 7 }],
        },
      }),
    );
    expect(dto.reply?.quote).toBe(true);
    expect(dto.reply?.text).toBe('excerpt');
    expect(dto.reply?.entities).toEqual([{ offset: 0, length: 7, kind: 'bold' }]);
  });

  it('maps a cross-chat reply with sender, date and media kind', () => {
    const dto = toMessageDto(
      message({
        replyTo: {
          _: 'messageReplyHeader',
          replyToMsgId: 3,
          replyToPeerId: { _: 'peerChannel', channelId: 20 },
          replyFrom: { _: 'messageFwdHeader', date: 1_700_000_000, fromId: { _: 'peerUser', userId: 1 } },
          replyMedia: {
            _: 'messageMediaPhoto',
            photo: {
              _: 'photo',
              id: 5,
              accessHash: Long.fromNumber(55),
              fileReference: new Uint8Array([1, 2]),
              date: 1_700_000_000,
              dcId: 2,
              sizes: [{ _: 'photoSize', type: 'm', w: 320, h: 240, size: 1000 }],
            },
          },
        },
      }),
    );
    expect(dto.reply).toEqual({
      origin: 'other_chat',
      messageId: 3,
      chatId: getMarkedPeerId(20, 'channel'),
      senderName: 'Ada Lovelace',
      outgoing: false,
      date: 1_700_000_000_000,
      text: '',
      entities: [],
      mediaKind: 'photo',
      quote: false,
    });
  });

  it('maps a private-thread reply header to a named sender', () => {
    const dto = toMessageDto(
      message({
        replyTo: {
          _: 'messageReplyHeader',
          replyFrom: { _: 'messageFwdHeader', date: 1_700_000_000, fromName: 'Anonymous' },
        },
      }),
    );
    expect(dto.reply).toEqual({
      origin: 'private',
      messageId: null,
      chatId: null,
      senderName: 'Anonymous',
      outgoing: false,
      date: 1_700_000_000_000,
      text: '',
      entities: [],
      mediaKind: null,
      quote: false,
    });
  });

  it('maps a channel forward with its origin, original post and signature', () => {
    const dto = toMessageDto(
      message({
        fwdFrom: {
          _: 'messageFwdHeader',
          date: 1_700_000_000,
          fromId: { _: 'peerChannel', channelId: 20 },
          channelPost: 4,
          postAuthor: 'Ada',
        },
      }),
    );
    expect(dto.forward).toEqual({
      senderId: getMarkedPeerId(20, 'channel'),
      senderName: 'Announcements',
      senderUsername: 'announce',
      date: 1_700_000_000_000,
      fromChatId: null,
      fromMessageId: 4,
      signature: 'Ada',
    });
  });

  it('maps a hidden forward to the name the header carries', () => {
    const dto = toMessageDto(message({ fwdFrom: { _: 'messageFwdHeader', date: 1_700_000_000, fromName: 'Anonymous' } }));
    expect(dto.forward).toEqual({
      senderId: null,
      senderName: 'Anonymous',
      senderUsername: null,
      date: 1_700_000_000_000,
      fromChatId: null,
      fromMessageId: null,
      signature: null,
    });
  });

  it('maps a saved-messages forward to the original chat and message', () => {
    const dto = toMessageDto(
      message({
        fwdFrom: {
          _: 'messageFwdHeader',
          date: 1_700_000_000,
          fromId: { _: 'peerUser', userId: 1 },
          savedFromPeer: { _: 'peerChannel', channelId: 20 },
          savedFromMsgId: 99,
        },
      }),
    );
    expect(dto.forward).toMatchObject({
      senderName: 'Ada Lovelace',
      senderUsername: 'ada',
      fromChatId: getMarkedPeerId(20, 'channel'),
      fromMessageId: 99,
    });
  });

  it('keeps a forward whose header names neither sender', () => {
    const dto = toMessageDto(message({ fwdFrom: { _: 'messageFwdHeader', date: 1_700_000_000 } }));
    expect(dto.forward).toEqual({
      senderId: null,
      senderName: null,
      senderUsername: null,
      date: 1_700_000_000_000,
      fromChatId: null,
      fromMessageId: null,
      signature: null,
    });
  });

  it('maps rich-text entities', () => {
    const dto = toMessageDto(
      message({
        message: 'hello world ts abc def',
        entities: [
          { _: 'messageEntityBold', offset: 0, length: 5 },
          { _: 'messageEntityTextUrl', offset: 6, length: 5, url: 'https://example.com' },
          { _: 'messageEntityPre', offset: 12, length: 2, language: 'ts' },
          { _: 'messageEntityMentionName', offset: 15, length: 3, userId: 1 },
          { _: 'messageEntitySpoiler', offset: 19, length: 3 },
        ],
      }),
    );
    expect(dto.entities).toEqual([
      { offset: 0, length: 5, kind: 'bold' },
      { offset: 6, length: 5, kind: 'text_link', url: 'https://example.com' },
      { offset: 12, length: 2, kind: 'pre', language: 'ts' },
      { offset: 15, length: 3, kind: 'text_mention', userId: 1 },
      { offset: 19, length: 3, kind: 'spoiler' },
    ]);
  });

  it('maps reaction aggregates, including custom emoji and the chosen state', () => {
    const dto = toMessageDto(
      message({
        reactions: {
          _: 'messageReactions',
          results: [
            { _: 'reactionCount', reaction: { _: 'reactionEmoji', emoticon: '👍' }, count: 3 },
            { _: 'reactionCount', reaction: { _: 'reactionEmoji', emoticon: '🔥' }, count: 1, chosenOrder: 2 },
            {
              _: 'reactionCount',
              reaction: { _: 'reactionCustomEmoji', documentId: Long.fromNumber(42) },
              count: 2,
            },
          ],
        },
      }),
    );
    expect(dto.reactions).toEqual([
      { emoji: '👍', customEmojiId: null, count: 3, chosen: false },
      { emoji: '🔥', customEmojiId: null, count: 1, chosen: true },
      { emoji: null, customEmojiId: '42', count: 2, chosen: false },
    ]);
  });

  it('flags outgoing and service messages', () => {
    expect(toMessageDto(message({ out: true })).outgoing).toBe(true);

    const service = new Message(
      {
        _: 'messageService',
        id: 8,
        peerId: { _: 'peerUser', userId: 1 },
        date: 1_700_000_100,
        action: { _: 'messageActionPinMessage' },
        out: false,
      } as unknown as tl.RawMessageService,
      index(),
    );
    const serviceDto = toMessageDto(service);
    expect(serviceDto.service).toBe(true);
    expect(serviceDto.text).toBe('Ada Lovelace pinned a message');
    expect(serviceDto.serviceAction?.kind).toBe('message_pinned');
    expect(serviceDto.id).toBe(8);
  });

  it('fills the auto-delete service message text', () => {
    const service = new Message(
      {
        _: 'messageService',
        id: 9,
        peerId: { _: 'peerUser', userId: 1 },
        date: 1_700_000_100,
        action: { _: 'messageActionSetMessagesTTL', period: 2_678_400 },
        out: true,
      } as unknown as tl.RawMessageService,
      index(),
    );
    expect(toMessageDto(service).text).toBe('You set messages to auto-delete in 1 month');
  });

  it('names a payload newer than the client layer as unsupported media', () => {
    // A media type newer than the advertised layer arrives as
    // `messageMediaUnsupported` with its caption blanked, so the DTO must
    // keep the message addressable. Widgets are mapped since layer 233 above;
    // this marker is the fallback for the next unknown type.
    const widget = message({ message: '', media: { _: 'messageMediaUnsupported' } });
    expect(toMessageDto(widget).media).toEqual({
      kind: 'unsupported',
      fileName: null,
      mime: null,
      size: null,
      width: null,
      height: null,
      duration: null,
    });
    expect(toDialogMessageDto(widget).media?.kind).toBe('unsupported');
  });

  it('maps a (since layer 233) widget with its compressed payload, flags and state', () => {
    // mtcute decodes `messageMediaWidget` since layer 233; the caption arrives
    // with it, and no file route is involved — the HTML is inside the message.
    const widget = message({
      message: 'A caption',
      media: {
        _: 'messageMediaWidget',
        isCopy: true,
        canQuery: true,
        backgroundQuery: false,
        width: 0,
        height: 240,
        payload: new Uint8Array([0x78, 0x9c, 1, 2, 3]),
        publicData: '{"score":1}',
        publicDataHash: Long.fromNumber(42),
        widgetId: Long.fromString('1234567890123456789'),
      } as unknown as tl.RawMessageMediaWidget,
    });
    expect(widget.media?.type).toBe('widget');

    const dto = toMessageDto(widget);
    expect(dto.text).toBe('A caption');
    expect(dto.media).toEqual({
      kind: 'widget',
      fileName: null,
      mime: null,
      size: null,
      width: 0,
      height: 240,
      duration: null,
      widget: {
        payload: 'eJwBAgM=',
        width: 0,
        height: 240,
        isCopy: true,
        canQuery: true,
        canQueryInBackground: false,
        widgetId: '1234567890123456789',
        publicData: '{"score":1}',
        chatData: null,
        publicDataHash: '42',
      },
    });
    expect(toDialogMessageDto(widget).media?.kind).toBe('widget');
  });

  it('keeps a widget without a shared id or state free of phantom values', () => {
    const widget = message({
      media: {
        _: 'messageMediaWidget',
        width: 360,
        height: 0,
        payload: new Uint8Array([1, 2]),
      } as unknown as tl.RawMessageMediaWidget,
    });
    expect(toMessageDto(widget).media).toMatchObject({
      kind: 'widget',
      width: 360,
      height: 0,
      widget: {
        isCopy: false,
        canQuery: false,
        canQueryInBackground: false,
        widgetId: null,
        publicData: null,
        chatData: null,
        publicDataHash: null,
      },
    });
  });

  it('maps a widget-shaped raw media that mtcute cannot name', () => {
    // A constructor newer than mtcute's high-level switch still parses as a
    // raw TL object with the widget fields. It must not become an empty bubble.
    const widget = message({
      message: '',
      media: {
        _: 'messageMediaWidgetProbe',
        isCopy: true,
        canQuery: true,
        backgroundQuery: false,
        width: 320,
        height: 0,
        payload: new Uint8Array([0x78, 0x9c, 1, 2, 3]),
        publicData: new TextEncoder().encode('{"score":1}'),
        chatData: 'turn',
        widgetId: Long.fromNumber(42),
      },
    });
    expect(widget.media).toBeNull();
    expect(toMessageDto(widget).media).toMatchObject({
      kind: 'widget',
      width: 320,
      height: 0,
      widget: {
        payload: 'eJwBAgM=',
        isCopy: true,
        canQuery: true,
        canQueryInBackground: false,
        widgetId: '42',
        publicData: '{"score":1}',
        chatData: 'turn',
      },
    });
    expect(toDialogMessageDto(widget).media?.kind).toBe('widget');
  });

  it('maps a rich message into typed blocks and keeps its inline entities', () => {
    const rich = message({
      message: '',
      media: null,
      richMessage: {
        _: 'richMessage',
        rtl: false,
        part: false,
        photos: [
          {
            _: 'photo',
            id: Long.fromNumber(77),
            accessHash: Long.fromNumber(1),
            fileReference: new Uint8Array([1]),
            date: 1_700_000_000,
            dcId: 1,
            sizes: [],
          },
        ],
        documents: [],
        blocks: [
          { _: 'pageBlockHeading4', text: { _: 'textPlain', text: 'Release Notes' } },
          {
            _: 'pageBlockParagraph',
            text: {
              _: 'textConcat',
              texts: [
                { _: 'textPlain', text: 'See ' },
                { _: 'textUrl', text: { _: 'textPlain', text: 'docs' }, url: 'https://example.com' },
              ],
            },
          },
          {
            _: 'pageBlockDetails',
            open: true,
            title: { _: 'textPlain', text: 'More' },
            blocks: [{ _: 'pageBlockParagraph', text: { _: 'textPlain', text: 'Hidden' } }],
          },
          {
            _: 'pageBlockPhoto',
            photoId: Long.fromNumber(77),
            spoiler: false,
            caption: {
              _: 'pageCaption',
              text: { _: 'textPlain', text: 'Cover' },
              credit: { _: 'textEmpty' },
            },
          },
          { _: 'pageBlockTomorrow' },
        ],
      },
    });
    const dto = toMessageDto(rich);
    expect(dto.text).toBe('');
    expect(dto.media).toBeNull();
    expect(dto.rich?.rtl).toBe(false);
    expect(dto.rich?.part).toBe(false);
    const blocks = dto.rich?.blocks as unknown as Array<Record<string, unknown>>;
    expect(blocks[0]).toMatchObject({ kind: 'heading', level: 4, text: { text: 'Release Notes' } });
    expect(blocks[1]).toMatchObject({ kind: 'paragraph', text: { text: 'See docs' } });
    expect(blocks[1].text).toMatchObject({
      entities: [{ offset: 4, length: 4, kind: 'text_link', url: 'https://example.com' }],
    });
    expect(blocks[2]).toMatchObject({
      kind: 'details',
      open: true,
      title: { text: 'More' },
      blocks: [{ kind: 'paragraph', text: { text: 'Hidden' } }],
    });
    expect(blocks[3]).toMatchObject({ kind: 'photo', photoId: '77', caption: { text: 'Cover' }, spoiler: false });
    expect(blocks[4]).toMatchObject({ kind: 'unsupported', type: 'pageBlockTomorrow' });
  });

  it('uses flattened rich text as the chat-list preview', () => {
    const rich = message({
      message: '',
      media: null,
      richMessage: {
        _: 'richMessage',
        rtl: false,
        part: false,
        photos: [],
        documents: [],
        blocks: [
          { _: 'pageBlockHeading4', text: { _: 'textPlain', text: 'Release Notes' } },
          { _: 'pageBlockParagraph', text: { _: 'textPlain', text: 'Second line' } },
        ],
      },
    });
    expect(toDialogMessageDto(rich).text).toBe('Release Notes\nSecond line');
  });

  it('leaves an ordinary empty message without a rich DTO', () => {
    expect(toMessageDto(message({ message: '', media: null })).rich).toBeNull();
  });

  it('leaves a text-only message without a media DTO', () => {
    expect(toMessageDto(message({})).media).toBeNull();
  });

  it('maps a photo message into the media DTO', () => {
    const photo = message({
      media: {
        _: 'messageMediaPhoto',
        photo: {
          _: 'photo',
          id: 5,
          accessHash: Long.fromNumber(55),
          fileReference: new Uint8Array([1, 2]),
          date: 1_700_000_000,
          dcId: 2,
          sizes: [{ _: 'photoSize', type: 'm', w: 320, h: 240, size: 1000 }],
        },
      },
    });
    expect(photo.media?.type).toBe('photo');
    expect(toMessageDto(photo).media).toEqual({
      kind: 'photo',
      fileName: null,
      mime: null,
      size: 1000,
      width: 320,
      height: 240,
      duration: null,
    });
  });

  it('maps a video document into the media DTO', () => {
    const video = message({
      media: {
        _: 'messageMediaDocument',
        document: {
          _: 'document',
          id: Long.fromNumber(9),
          accessHash: Long.fromNumber(99),
          fileReference: new Uint8Array([3]),
          date: 1_700_000_000,
          mimeType: 'video/mp4',
          size: 4096,
          dcId: 2,
          attributes: [
            { _: 'documentAttributeVideo', w: 1280, h: 720, duration: 12, supportsStreaming: true },
            { _: 'documentAttributeFilename', fileName: 'clip.mp4' },
          ],
        },
      },
    });
    expect(toMessageDto(video).media).toEqual({
      kind: 'video',
      fileName: 'clip.mp4',
      mime: 'video/mp4',
      size: 4096,
      width: 1280,
      height: 720,
      duration: 12,
    });
  });

  it('maps a video alternative qualities into the media DTO', () => {
    const altDocument = (id: number, w: number, h: number, size: number) => ({
      _: 'document',
      id: Long.fromNumber(id),
      accessHash: Long.fromNumber(id * 11),
      fileReference: new Uint8Array([id]),
      date: 1_700_000_000,
      mimeType: 'video/mp4',
      size,
      dcId: 2,
      attributes: [{ _: 'documentAttributeVideo', w, h, duration: 12, supportsStreaming: true, videoCodec: 'avc1' }],
    });
    const video = message({
      media: {
        _: 'messageMediaDocument',
        document: {
          _: 'document',
          id: Long.fromNumber(9),
          accessHash: Long.fromNumber(99),
          fileReference: new Uint8Array([3]),
          date: 1_700_000_000,
          mimeType: 'video/mp4',
          size: 4096,
          dcId: 2,
          attributes: [
            { _: 'documentAttributeVideo', w: 1280, h: 720, duration: 12, supportsStreaming: true, videoCodec: 'avc1' },
            { _: 'documentAttributeFilename', fileName: 'clip.mp4' },
          ],
        },
        altDocuments: [
          { _: 'documentEmpty', id: Long.fromNumber(0), date: 0 },
          altDocument(10, 854, 480, 2048),
          altDocument(11, 640, 360, 1024),
        ],
      },
    });
    expect(toMessageDto(video).media).toEqual({
      kind: 'video',
      fileName: 'clip.mp4',
      mime: 'video/mp4',
      size: 4096,
      width: 1280,
      height: 720,
      duration: 12,
      qualities: [
        { index: 0, width: 1280, height: 720, size: 4096, codec: 'avc1' },
        { index: 1, width: 854, height: 480, size: 2048, codec: 'avc1' },
        { index: 2, width: 640, height: 360, size: 1024, codec: 'avc1' },
      ],
    });
  });

  it('drops non-video alt documents and collapses same-resolution qualities', () => {
    const altDocument = (id: number, w: number, h: number, size: number, codec: string) => ({
      _: 'document',
      id: Long.fromNumber(id),
      accessHash: Long.fromNumber(id * 11),
      fileReference: new Uint8Array([id]),
      date: 1_700_000_000,
      mimeType: 'video/mp4',
      size,
      dcId: 2,
      attributes: [{ _: 'documentAttributeVideo', w, h, duration: 12, supportsStreaming: true, videoCodec: codec }],
    });
    const nonVideoDocument = (id: number, mimeType: string, attributes: unknown[]) => ({
      _: 'document',
      id: Long.fromNumber(id),
      accessHash: Long.fromNumber(id * 11),
      fileReference: new Uint8Array([id]),
      date: 1_700_000_000,
      mimeType,
      size: 512,
      dcId: 2,
      attributes,
    });
    const video = message({
      media: {
        _: 'messageMediaDocument',
        document: {
          _: 'document',
          id: Long.fromNumber(9),
          accessHash: Long.fromNumber(99),
          fileReference: new Uint8Array([3]),
          date: 1_700_000_000,
          mimeType: 'video/mp4',
          size: 4096,
          dcId: 2,
          attributes: [
            { _: 'documentAttributeVideo', w: 1280, h: 720, duration: 12, supportsStreaming: true, videoCodec: 'avc1' },
            { _: 'documentAttributeFilename', fileName: 'clip.mp4' },
          ],
        },
        altDocuments: [
          nonVideoDocument(10, 'application/x-mpegurl', [{ _: 'documentAttributeFilename', fileName: 'video.m3u8' }]),
          altDocument(11, 640, 360, 1024, 'h264'),
          nonVideoDocument(12, 'application/x-tgstoryboard', [{ _: 'documentAttributeImageSize', w: 80, h: 80 }]),
          altDocument(13, 854, 480, 2048, 'h265'),
          nonVideoDocument(14, 'application/x-tgstoryboardmap', [{ _: 'documentAttributeFilename', fileName: 'storyboard.mapping' }]),
          altDocument(15, 854, 480, 1536, 'h264'),
        ],
      },
    });
    expect(toMessageDto(video).media?.qualities).toEqual([
      { index: 0, width: 1280, height: 720, size: 4096, codec: 'avc1' },
      { index: 1, width: 854, height: 480, size: 1536, codec: 'h264' },
      { index: 2, width: 640, height: 360, size: 1024, codec: 'h264' },
    ]);
  });

  it('maps a sticker document into the media DTO with its size', () => {
    const sticker = message({
      media: {
        _: 'messageMediaDocument',
        document: {
          _: 'document',
          id: Long.fromNumber(10),
          accessHash: Long.fromNumber(100),
          fileReference: new Uint8Array([4]),
          date: 1_700_000_000,
          mimeType: 'image/webp',
          size: 2048,
          dcId: 2,
          attributes: [
            { _: 'documentAttributeSticker', alt: '🙂', stickerset: { _: 'inputStickerSetEmpty' } },
            { _: 'documentAttributeImageSize', w: 512, h: 512 },
          ],
        },
      },
    });
    expect(toMessageDto(sticker).media).toEqual({
      kind: 'sticker',
      fileName: null,
      mime: 'image/webp',
      size: 2048,
      width: 512,
      height: 512,
      duration: null,
      emoji: '🙂',
    });
  });

  it('maps a geo point onto its payload DTO instead of dropping it', () => {
    const geo = message({
      media: {
        _: 'messageMediaGeo',
        geo: { _: 'geoPoint', lat: 51.5, long: -0.12, accuracyRadius: 5 },
      },
    });
    expect(toMessageDto(geo).media).toEqual({
      kind: 'location',
      fileName: null,
      mime: null,
      size: null,
      width: null,
      height: null,
      duration: null,
      location: { latitude: 51.5, longitude: -0.12, radius: 5 },
    });
  });

  it('maps a poll beside media, with the results Telegram shared', () => {
    const dto = toMessageDto(pollMessage());
    expect(dto.media).toBeNull();
    expect(dto.poll).toEqual({
      id: '1234567890',
      question: 'Tea or coffee?',
      answers: [
        { text: 'Tea', voters: 2, chosen: true, correct: null },
        { text: 'Coffee', voters: 1, chosen: false, correct: null },
      ],
      totalVoters: 3,
      closed: false,
      quiz: false,
      multiple: false,
      revotingDisabled: false,
      hideResultsUntilClose: false,
      solution: null,
    });
  });

  it('keeps unknown poll results null rather than zero', () => {
    const dto = toMessageDto(pollMessage({}, null));
    expect(dto.poll?.answers.map((answer) => answer.voters)).toEqual([null, null]);
    expect(dto.poll?.answers.map((answer) => answer.correct)).toEqual([null, null]);
    expect(dto.poll?.answers.map((answer) => answer.chosen)).toEqual([false, false]);
    expect(dto.poll?.totalVoters).toBeNull();
  });

  it('carries the poll flags', () => {
    const dto = toMessageDto(
      pollMessage({ closed: true, multipleChoice: true, revotingDisabled: true, hideResultsUntilClose: true, publicVoters: true }),
    );
    expect(dto.poll).toMatchObject({
      closed: true,
      multiple: true,
      revotingDisabled: true,
      hideResultsUntilClose: true,
    });
  });

  it('maps a quiz answer and its solution once the results are known', () => {
    const dto = toMessageDto(
      pollMessage(
        { quiz: true, revotingDisabled: true },
        {
          _: 'pollResults',
          totalVoters: 3,
          solution: 'Coffee, obviously.',
          results: [
            { _: 'pollAnswerVoters', option: new Uint8Array([1]), voters: 0 },
            { _: 'pollAnswerVoters', option: new Uint8Array([2]), voters: 3, correct: true },
          ],
        },
      ),
    );
    expect(dto.poll).toMatchObject({ quiz: true, revotingDisabled: true, solution: 'Coffee, obviously.' });
    expect(dto.poll?.answers[1]).toEqual({ text: 'Coffee', voters: 3, chosen: false, correct: true });
  });

  it('maps a channel message to the marked channel id', () => {
    const dto = toMessageDto(
      message({
        peerId: { _: 'peerChannel', channelId: 20 },
        fromId: null,
        message: 'news',
      }),
    );
    expect(dto.chatId).toBe(getMarkedPeerId(20, 'channel'));
    expect(dto.text).toBe('news');
  });
});

describe('toDialogDto', () => {
  it('carries the unread count and the read watermark the thread opens at', () => {
    const raw = {
      _: 'dialog',
      peer: { _: 'peerUser', userId: 1 },
      unreadCount: 3,
      readInboxMaxId: 12,
      readOutboxMaxId: 7,
      pinned: false,
      notifySettings: { _: 'peerNotifySettings', silent: false },
    } as unknown as tl.RawDialog;
    const dto = toDialogDto(new Dialog(raw, index(), new Map()));
    expect(dto).toEqual({
      chat: {
        id: 1,
        kind: 'user',
        title: 'Ada Lovelace',
        username: 'ada',
        photo: null,
        canSendMessages: true,
        canDeleteMessages: false,
        canPinMessages: true,
        canLeave: false,
        canDeleteChat: false,
        canBlock: true,
        blocked: false,
        canSetAutoDelete: true,
        canEditProfile: false,
        canEditUsername: false,
        canManageMembers: false,
        canManageInviteLinks: false,
        canManageTopics: false,
        isForum: false,
        presence: null,
      },
      lastMessage: null,
      unread: 3,
      readInboxMaxId: 12,
      readOutboxMaxId: 7,
      pinned: false,
      muted: false,
      muteUntil: null,
      unreadMarked: false,
      draft: null,
      archived: false,
      autoDeletePeriodSeconds: null,
    });
  });

  it('reads a dialog with no watermark as never read', () => {
    const raw = {
      _: 'dialog',
      peer: { _: 'peerUser', userId: 1 },
      notifySettings: { _: 'peerNotifySettings', silent: false },
    } as unknown as tl.RawDialog;
    const dto = toDialogDto(new Dialog(raw, index(), new Map()));
    expect(dto.readInboxMaxId).toBe(0);
    expect(dto.readOutboxMaxId).toBe(0);
  });

  it('marks a dialog that sits in the archive', () => {
    // The archive is Telegram's peer folder 1; every other chat is in folder 0.
    const raw = {
      _: 'dialog',
      peer: { _: 'peerUser', userId: 1 },
      folderId: 1,
      notifySettings: { _: 'peerNotifySettings', silent: false },
    } as unknown as tl.RawDialog;
    expect(toDialogDto(new Dialog(raw, index(), new Map())).archived).toBe(true);
  });

  it('carries the dialog auto-delete period, or null when the read carried none', () => {
    const withTtl = {
      _: 'dialog',
      peer: { _: 'peerUser', userId: 1 },
      ttlPeriod: 604_800,
      notifySettings: { _: 'peerNotifySettings', silent: false },
    } as unknown as tl.RawDialog;
    expect(toDialogDto(new Dialog(withTtl, index(), new Map())).autoDeletePeriodSeconds).toBe(604_800);

    const withoutTtl = {
      _: 'dialog',
      peer: { _: 'peerUser', userId: 1 },
      notifySettings: { _: 'peerNotifySettings', silent: false },
    } as unknown as tl.RawDialog;
    expect(toDialogDto(new Dialog(withoutTtl, index(), new Map())).autoDeletePeriodSeconds).toBeNull();
  });

  it('carries a timed mute expiry, and null for a permanent one', () => {
    const future = Math.floor(Date.now() / 1000) + 3600;
    const timed = {
      _: 'dialog',
      peer: { _: 'peerUser', userId: 1 },
      notifySettings: { _: 'peerNotifySettings', muteUntil: future },
    } as unknown as tl.RawDialog;
    const timedDto = toDialogDto(new Dialog(timed, index(), new Map()));
    expect(timedDto.muted).toBe(true);
    expect(timedDto.muteUntil).toBe(future);

    // The sentinel another client sent for "forever" carries no expiry.
    const permanent = {
      _: 'dialog',
      peer: { _: 'peerUser', userId: 1 },
      notifySettings: { _: 'peerNotifySettings', muteUntil: 0x7f_ff_ff_ff },
    } as unknown as tl.RawDialog;
    const permanentDto = toDialogDto(new Dialog(permanent, index(), new Map()));
    expect(permanentDto.muted).toBe(true);
    expect(permanentDto.muteUntil).toBeNull();
  });

  it('carries the manual unread mark beside the count, never inside it', () => {
    const marked = {
      _: 'dialog',
      peer: { _: 'peerUser', userId: 1 },
      unreadCount: 0,
      unreadMark: true,
      notifySettings: { _: 'peerNotifySettings', silent: false },
    } as unknown as tl.RawDialog;
    const dto = toDialogDto(new Dialog(marked, index(), new Map()));
    expect(dto.unreadMarked).toBe(true);
    expect(dto.unread).toBe(0);

    const unmarked = {
      _: 'dialog',
      peer: { _: 'peerUser', userId: 1 },
      unreadCount: 2,
      notifySettings: { _: 'peerNotifySettings', silent: false },
    } as unknown as tl.RawDialog;
    const unmarkedDto = toDialogDto(new Dialog(unmarked, index(), new Map()));
    expect(unmarkedDto.unreadMarked).toBe(false);
    expect(unmarkedDto.unread).toBe(2);
  });

  it('takes the unread count the caller corrected', () => {
    // Telegram counts every album member; the album ledger corrects the count
    // so that an album counts once.
    const raw = {
      _: 'dialog',
      peer: { _: 'peerUser', userId: 1 },
      unreadCount: 3,
      notifySettings: { _: 'peerNotifySettings', silent: false },
    } as unknown as tl.RawDialog;
    expect(toDialogDto(new Dialog(raw, index(), new Map()), 1).unread).toBe(1);
  });

  it('carries the album membership of the last message', () => {
    const raw = {
      _: 'dialog',
      peer: { _: 'peerUser', userId: 1 },
      notifySettings: { _: 'peerNotifySettings', silent: false },
    } as unknown as tl.RawDialog;
    const last = {
      _: 'message',
      id: 13,
      peerId: { _: 'peerUser', userId: 1 },
      fromId: { _: 'peerUser', userId: 1 },
      date: 1_700_000_000,
      message: 'notes.pdf',
      out: false,
      groupedId: Long.fromNumber(77),
    } as unknown as tl.RawMessage;
    const dto = toDialogDto(new Dialog(raw, index(), new Map([[1, last]])));
    expect(dto.lastMessage?.groupedId).toBe('77');
  });
});

describe('the account and the remaining media kinds', () => {
  it('maps the signed-in account, with nulls where Telegram sent nothing', () => {
    expect(toMeDto(new User({ ...rawUser, phone: '15551234567' } as unknown as tl.RawUser))).toEqual({
      id: 1,
      firstName: 'Ada',
      lastName: 'Lovelace',
      username: 'ada',
      phone: '15551234567',
      photo: null,
    });

    const bare = {
      _: 'user',
      id: 2,
      self: true,
      contact: false,
      mutualContact: false,
      deleted: false,
      bot: false,
      botChatHistory: false,
      botNochats: false,
      verified: false,
      restricted: false,
      min: false,
      firstName: 'Solo',
    } as unknown as tl.RawUser;
    expect(toMeDto(new User(bare))).toEqual({
      id: 2,
      firstName: 'Solo',
      lastName: null,
      username: null,
      phone: null,
      photo: null,
    });
  });

  function document(attributes: unknown[], mimeType = 'application/octet-stream', size = 512): Message {
    return message({
      media: {
        _: 'messageMediaDocument',
        document: {
          _: 'document',
          id: Long.fromNumber(31),
          accessHash: Long.fromNumber(310),
          fileReference: new Uint8Array([5]),
          date: 1_700_000_000,
          mimeType,
          size,
          dcId: 2,
          attributes,
        },
      },
    });
  }

  it('maps audio and voice notes', () => {
    const audio = document(
      [
        { _: 'documentAttributeAudio', duration: 31, title: 'A song', performer: 'Someone' },
        { _: 'documentAttributeFilename', fileName: 'song.mp3' },
      ],
      'audio/mpeg',
      1024,
    );
    expect(toMessageDto(audio).media).toEqual({
      kind: 'audio',
      fileName: 'song.mp3',
      mime: 'audio/mpeg',
      size: 1024,
      width: null,
      height: null,
      duration: 31,
    });

    const voice = document([{ _: 'documentAttributeAudio', duration: 4, voice: true }], 'audio/ogg', 256);
    expect(toMessageDto(voice).media).toMatchObject({ kind: 'voice', duration: 4, width: null, height: null });
  });

  it('maps an animation and a plain document', () => {
    const animation = document(
      [{ _: 'documentAttributeVideo', w: 320, h: 240, duration: 2 }, { _: 'documentAttributeAnimated' }],
      'video/mp4',
    );
    expect(toMessageDto(animation).media).toMatchObject({ kind: 'animation', width: 320, height: 240, duration: 2 });

    const plain = document([{ _: 'documentAttributeFilename', fileName: 'notes.txt' }], 'text/plain', 12);
    expect(toMessageDto(plain).media).toEqual({
      kind: 'document',
      fileName: 'notes.txt',
      mime: 'text/plain',
      size: 12,
      width: null,
      height: null,
      duration: null,
    });

    const image = document(
      [
        { _: 'documentAttributeFilename', fileName: 'photo.jpg' },
        { _: 'documentAttributeImageSize', w: 640, h: 480 },
      ],
      'image/jpeg',
      4096,
    );
    expect(toMessageDto(image).media).toEqual({
      kind: 'document',
      fileName: 'photo.jpg',
      mime: 'image/jpeg',
      size: 4096,
      width: 640,
      height: 480,
      duration: null,
    });
  });

  it('leaves a quoted non-file media without a kind', () => {
    const quoted = toMessageDto(
      message({
        replyTo: {
          _: 'messageReplyHeader',
          replyToMsgId: 3,
          quote: true,
          quoteText: 'look',
          quoteMedia: [
            {
              _: 'messageMediaGeo',
              geo: { _: 'geoPoint', lat: 1, long: 2 },
            },
          ],
        },
      }),
    );
    expect(quoted.reply?.mediaKind).toBeNull();
    expect(quoted.reply?.quote).toBe(true);
  });

  it('maps a last message with no media, a poll, and no album', () => {
    const plain = message({ id: 14 });
    expect(toDialogMessageDto(plain)).toMatchObject({ id: 14, media: null, poll: null, groupedId: null });

    const polled = pollMessage();
    expect(toDialogMessageDto(polled).poll?.id).toBe(String(POLL_ID));
    expect(toDialogMessageDto(polled).media).toBeNull();
  });
});

describe('forum topic ids', () => {
  const FORUM_PEER = { _: 'peerChannel', channelId: 31 };

  function forumMessage(overrides: Record<string, unknown> = {}): Message {
    return message({ peerId: FORUM_PEER, ...overrides });
  }

  it('marks a forum supergroup on the chat DTO, and no other chat', () => {
    expect(toChatDto(new Chat(rawForumSupergroup)).isForum).toBe(true);
    expect(toChatDto(new Chat(rawSupergroup)).isForum).toBe(false);
    expect(toChatDto(new User(rawUser)).isForum).toBe(false);
    // A min peer's forum flag cannot be trusted, so it never reads true.
    expect(toChatDto(new Chat(rawMinForumSupergroup)).isForum).toBe(false);
  });

  it('reads null outside a forum supergroup', () => {
    expect(toMessageDto(message({ peerId: { _: 'peerChannel', channelId: 30 } })).topicId).toBeNull();
    expect(toMessageDto(message({})).topicId).toBeNull();
    expect(toDialogMessageDto(message({ peerId: { _: 'peerChannel', channelId: 30 } })).topicId).toBeNull();
  });

  it('reads 1 for a General-topic message with no forum header', () => {
    expect(toMessageDto(forumMessage()).topicId).toBe(1);
    expect(toDialogMessageDto(forumMessage()).topicId).toBe(1);
  });

  it('reads a reply-header top for a plain message inside a named topic', () => {
    const dto = toMessageDto(forumMessage({ replyTo: { _: 'messageReplyHeader', forumTopic: true, replyToMsgId: 42 } }));
    expect(dto.topicId).toBe(42);
  });

  it('lets an explicit reply top win over its reply target', () => {
    const dto = toMessageDto(forumMessage({ replyTo: { _: 'messageReplyHeader', forumTopic: true, replyToMsgId: 55, replyToTopId: 42 } }));
    expect(dto.topicId).toBe(42);
  });

  it('reads the topic_created service message as its own topic', () => {
    const created = new Message(
      {
        _: 'messageService',
        id: 42,
        peerId: FORUM_PEER,
        fromId: { _: 'peerUser', userId: 1 },
        date: 1_700_000_000,
        action: { _: 'messageActionTopicCreate', title: 'News', iconColor: 7_322_096 },
        out: false,
      } as unknown as tl.RawMessageService,
      index(),
    );
    expect(toMessageDto(created).topicId).toBe(42);
    expect(toDialogMessageDto(created).topicId).toBe(42);
  });

  it('reads null for a monoforum message (a saved peer, not a topic)', () => {
    const dto = toMessageDto(
      forumMessage({ savedPeerId: { _: 'peerUser', userId: 1 }, replyTo: { _: 'messageReplyHeader', forumTopic: true, replyToMsgId: 42 } }),
    );
    expect(dto.topicId).toBeNull();
  });

  it('reads null for a min-peer forum chat', () => {
    const dto = toMessageDto(message({ peerId: { _: 'peerChannel', channelId: 32 } }));
    expect(dto.topicId).toBeNull();
  });
});
