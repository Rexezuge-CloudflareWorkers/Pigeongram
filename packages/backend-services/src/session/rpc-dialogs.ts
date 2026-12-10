import type { TelegramClient } from '@mtcute/core/client.js';
import type { Dialog } from '@mtcute/core';
import type { DialogDto, PresenceDto } from '../types';
import { readChatMenu } from './bot-commands';
import { blockUserFromTelegram, readBlockedUserIds, setUserBlockedFromTelegram } from './block-user';
import { setChatArchived } from './archive';
import { setChatAutoDelete } from './auto-delete';
import { deleteChatHistory } from './delete-chat';
import { resolveDiscussion } from './comments';
import { draftTextOf, readAllDrafts, saveChatDraft } from './draft';
import { toDialogDto, toMeDto } from './dto';
import { setChatUsername } from './chat-username';
import { updateChatProfile } from './edit-chat-profile';
import { setMyUsername, updateMyProfile } from './my-profile';
import {
  clampInt,
  optionalBoolean,
  optionalMessageId,
  optionalMuteUntil,
  requireAutoDeletePeriod,
  requireBoolean,
  requirePeerId,
} from './params';
import { parseChatProfileFields, parseMyProfileFields, requireUsername } from './profile-params';
import { deleteChatProfilePhoto, deleteMyProfilePhoto } from './profile-photo';
import { joinInviteTarget, resolveInviteTarget } from './invites';
import { leaveChatFromTelegram } from './leave-chat';
import { searchContacts } from './contacts';
import { effectiveMuteUntil, setChatMuted, timedMuteUntil } from './mute';
import { setChatPinned } from './pin';
import { setChatUnreadMarked } from './unread-mark';
import { kickChatMemberFromChat, readChatMembers, setChatMemberBanned, setChatMemberRestricted, setChatMemberRole } from './members';
import { readContactPresences } from './presence';
import { readProfile } from './profile';
import { joinChatTarget, resolveChatTarget } from './resolve-chat';
import { albumAwareUnread, reconcileUnreadAlbums } from './unread-albums';
import type { DispatchContext, PartialMethodTable } from './rpc-methods';

/**
The chat-list half of the bridge: who the account is, which chats it has,
the archive and pin moves, and the per-chat reads that are not message
windows.

The writes here change the account's own place in a chat: `setArchived` and
`setPinned` move a dialog within its lists, `setMuted` changes its
notification state, `setUnreadMarked` changes its unread badge,
`setAutoDelete` changes its history TTL,
`joinChat`/`joinInvite` add a chat,
and `leaveChat` removes one. `deleteChat` removes a private chat's history (or,
for its creator, the group or channel itself) and
`blockUser` is its optional bot follow-up, and `setBlocked` is the standalone
block/unblock write, and the member writes (`setChatMemberRole`, `setChatMemberRestricted`,
`setChatMemberBanned`, `kickChatMember`) change who may do what in a chat. They all stay out of a batch. The album ledger is
consulted wherever a count is served, so the badge and the list agree on what
an album is worth.
*/
export const dialogsRpcMethods = {
  getMe: {
    readOnly: true,
    run: async (context) => ({ me: toMeDto(await context.client.getMe()) }),
  },

  updateMyProfile: {
    // The account's own name and bio: a write, like every settings change
    // here, and never part of a batch.
    readOnly: false,
    run: async (context, params) => ({ me: await updateMyProfile(context.client, parseMyProfileFields(params)) }),
  },

  setMyUsername: {
    // The public handle is its own Telegram call with its own refusals
    // (taken, invalid), so it is its own bridge method beside the name
    // edit, never a flag on it.
    readOnly: false,
    run: async (context, params) => ({ me: await setMyUsername(context.client, requireUsername(params.username)) }),
  },

  deleteMyProfilePhoto: {
    readOnly: false,
    run: async (context) => deleteMyProfilePhoto(context.client),
  },

  updateChatProfile: {
    readOnly: false,
    run: async (context, params) => {
      const chatId = requirePeerId(params.chatId);
      const fields = parseChatProfileFields(params);
      const applied = await updateChatProfile(context.client, chatId, fields);
      return { chatId, ...applied, chatProfile: true as const };
    },
  },

  setChatUsername: {
    // The public username is its own Telegram call with its own refusals
    // (taken, invalid), so it is its own bridge method beside the title and
    // description edit, never a flag on it. A write like the other profile
    // edits, and never part of a batch.
    readOnly: false,
    run: async (context, params) => {
      const chatId = requirePeerId(params.chatId);
      const username = requireUsername(params.username);
      await setChatUsername(context.client, chatId, username);
      return { chatId, username, chatProfile: true as const };
    },
  },

  deleteChatProfilePhoto: {
    readOnly: false,
    run: async (context, params) => {
      const chatId = requirePeerId(params.chatId);
      return deleteChatProfilePhoto(context.client, chatId);
    },
  },

  getDialogs: {
    readOnly: true,
    run: async (context, params) => {
      const limit = clampInt(params.limit, 1, 200, 100);
      // The archive is its own peer folder, so it is its own read: one limit
      // over both would cost the main list the chats the archive holds.
      const archived = optionalBoolean(params.archived, 'archived') === true;
      // The chat list and the contact presences are two independent Telegram
      // reads; running them together saves a round trip on every list load.
      // The blocked seed rides the same event for the first list read of the
      // session only: a basic user object carries no blocked flag, so the
      // tracker has to learn the list once before it can overlay it.
      const [dialogs, presences] = await Promise.all([
        collectDialogs(context.client, limit, context.albums, archived),
        readContactPresences(context.client),
        seedBlockedOnce(context),
      ]);
      return { dialogs: overlayBlocked(overlayPresence(dialogs, presences), context.blocked) };
    },
  },

  setArchived: {
    readOnly: false,
    run: async (context, params) => {
      const chatId = requirePeerId(params.chatId);
      const archived = requireBoolean(params.archived, 'archived');
      await setChatArchived(context.client, chatId, archived);
      return { chatId, archived };
    },
  },

  setPinned: {
    readOnly: false,
    run: async (context, params) => {
      const chatId = requirePeerId(params.chatId);
      const pinned = requireBoolean(params.pinned, 'pinned');
      await setChatPinned(context.client, chatId, pinned);
      return { chatId, pinned };
    },
  },

  setMuted: {
    readOnly: false,
    run: async (context, params) => {
      const chatId = requirePeerId(params.chatId);
      const muted = requireBoolean(params.muted, 'muted');
      // A timed mute names its expiry; its absence mutes permanently. The
      // expiry is validated whenever it rides along, even on an unmute that
      // will not use it, so a malformed clock never reaches Telegram.
      const requested = optionalMuteUntil(params.muteUntil);
      const muteUntil = effectiveMuteUntil(muted, requested);
      await setChatMuted(context.client, chatId, muteUntil);
      return { chatId, muted, muteUntil: timedMuteUntil(muteUntil) };
    },
  },

  setUnreadMarked: {
    readOnly: false,
    run: async (context, params) => {
      const chatId = requirePeerId(params.chatId);
      const marked = requireBoolean(params.marked, 'marked');
      await setChatUnreadMarked(context.client, chatId, marked);
      return { chatId, unreadMarked: marked };
    },
  },

  setAutoDelete: {
    readOnly: false,
    run: async (context, params) => {
      const chatId = requirePeerId(params.chatId);
      const periodSeconds = requireAutoDeletePeriod(params.periodSeconds);
      await setChatAutoDelete(context.client, chatId, periodSeconds);
      return { chatId, periodSeconds, autoDelete: true as const };
    },
  },

  getDrafts: {
    // Every draft Telegram holds, including peers no dialog names (a comment
    // in progress). A read, so it rides the boot batch.
    readOnly: true,
    run: async (context) => ({ drafts: await readAllDrafts(context.client) }),
  },

  saveDraft: {
    // The composer's debounced typing save: a write with no defined place in
    // a concurrent batch. An empty text deletes the peer's draft.
    readOnly: false,
    run: async (context, params) => {
      const chatId = requirePeerId(params.chatId);
      const text = draftTextOf(params.text);
      const replyTo = text === null ? undefined : optionalMessageId(params.replyTo);
      await saveChatDraft(context.client, chatId, text, replyTo);
      return { chatId, text, replyToMsgId: replyTo ?? null };
    },
  },

  leaveChat: {
    // Leaving removes the chat from the account, so it is a write and stays
    // out of a batch like the join methods.
    readOnly: false,
    run: async (context, params) => {
      const chatId = requirePeerId(params.chatId);
      await leaveChatFromTelegram(context.client, chatId);
      return { chatId, left: true as const };
    },
  },

  deleteChat: {
    // A deleted chat is gone after this call; it can never be part of a
    // concurrent batch, like the other chat-removing write. `revoke` is a
    // private chat's both-parties flag, absent meaning this account only;
    // a creator deleting their own group or channel reports the mode
    // Telegram applied instead.
    readOnly: false,
    run: async (context, params) => {
      const chatId = requirePeerId(params.chatId);
      const revoke = optionalBoolean(params.revoke, 'revoke') ?? false;
      const applied = await deleteChatHistory(context.client, chatId, revoke);
      return { chatId, deleted: true as const, revoke: applied.revoke };
    },
  },

  blockUser: {
    readOnly: false,
    run: async (context, params) => {
      const chatId = requirePeerId(params.chatId);
      await blockUserFromTelegram(context.client, chatId);
      return { chatId, blocked: true as const };
    },
  },

  setBlocked: {
    // Blocking cuts the other party off from the account, so it is a write and
    // stays out of a batch like the other chat-state writes.
    readOnly: false,
    run: async (context, params) => {
      const chatId = requirePeerId(params.chatId);
      const blocked = requireBoolean(params.blocked, 'blocked');
      await setUserBlockedFromTelegram(context.client, chatId, blocked);
      return { chatId, blocked };
    },
  },

  getBotCommands: {
    readOnly: true,
    run: async (context, params) => {
      const chatId = requirePeerId(params.chatId);
      const messageId = optionalMessageId(params.messageId);
      if (messageId === undefined) {
        return readChatMenu(context.client, chatId);
      }
      // A channel post's comments live in the linked discussion group, and its
      // composer offers that group's commands. The peer is resolved here, not
      // in the SPA; a post without a thread yet has no menu.
      const discussion = await resolveDiscussion(context.client, chatId, messageId);
      if (!discussion) return { commands: [], description: null };
      const menu = await readChatMenu(context.client, discussion.chatId, discussion.peer);
      // The description belongs to the empty chat screen; a post's comments
      // are not one, so it stays out of this answer.
      return { commands: menu.commands, description: null };
    },
  },

  getProfile: {
    readOnly: true,
    run: async (context, params) => {
      const chatId = requirePeerId(params.chatId);
      return { profile: await readProfile(context.client, chatId) };
    },
  },

  getChatMembers: {
    // The participant list is a read like the profile: it touches no account
    // state, so it may ride a batch beside the profile it hangs off.
    readOnly: true,
    run: async (context, params) => readChatMembers(context.client, params),
  },

  setChatMemberRole: {
    // Promoting or demoting changes who may administer the chat, so the
    // write stays out of a batch like every other chat write.
    readOnly: false,
    run: async (context, params) => setChatMemberRole(context.client, params),
  },

  setChatMemberRestricted: {
    readOnly: false,
    run: async (context, params) => setChatMemberRestricted(context.client, params),
  },

  setChatMemberBanned: {
    readOnly: false,
    run: async (context, params) => setChatMemberBanned(context.client, params),
  },

  kickChatMember: {
    readOnly: false,
    run: async (context, params) => kickChatMemberFromChat(context.client, params),
  },

  searchContacts: {
    // The picker's read: the address book on a blank query, Telegram's own
    // search otherwise. It touches no account state, so it may ride a batch.
    readOnly: true,
    run: async (context, params) => searchContacts(context.client, params),
  },

  resolveChat: {
    readOnly: true,
    run: async (context, params) => resolveChatTarget(context.client, params),
  },

  joinChat: {
    // Joining changes the account's membership, so it is a write and stays out
    // of a batch.
    readOnly: false,
    run: async (context, params) => joinChatTarget(context.client, params),
  },

  resolveInvite: {
    // Telegram's checkChatInvite is a read: it describes the chat a private
    // link names without changing the account's membership.
    readOnly: true,
    run: async (context, params) => resolveInviteTarget(context.client, params),
  },

  joinInvite: {
    // importChatInvite writes the membership, exactly like joinChat.
    readOnly: false,
    run: async (context, params) => joinInviteTarget(context.client, params),
  },
} as const satisfies PartialMethodTable;

/**
Overlays the account's contact presences onto the chat list.

Telegram attaches a state to the user objects it sends only when it knows
one, so the contact list — which is the authoritative answer for the people
in it — wins over whatever the dialog carried.
*/
function overlayPresence(dialogs: DialogDto[], contacts: ReadonlyMap<number, PresenceDto>): DialogDto[] {
  if (contacts.size === 0) return dialogs;
  return dialogs.map((dialog) => {
    if (dialog.chat.kind !== 'user') return dialog;
    const presence = contacts.get(dialog.chat.id);
    if (!presence) return dialog;
    return { ...dialog, chat: { ...dialog.chat, presence } };
  });
}

/**
Seeds the blocked tracker from `contacts.getBlocked`, once per session.

The read degrades like the presence read: a failed answer leaves the tracker
unseeded (the next list read retries) and the list answers unblocked rows
rather than failing outright. The tracker is the driver's, reached through
the dispatch context, so a batch's inner read seeds the same memory.
*/
async function seedBlockedOnce(context: DispatchContext): Promise<void> {
  if (!context.blocked.needsBlockedSeed()) return;
  const ids = await readBlockedUserIds(context.client);
  if (ids !== null) context.blocked.seedBlocked(ids);
}

/**
Overlays the tracker's blocked state onto the dialog chats.

Only a person can be blocked, and the tracker knows its ids by marked id —
which for a user is the plain id the dialog carries. A row the tracker does
not know keeps the false the DTO mapper answered.
*/
function overlayBlocked(dialogs: DialogDto[], blocked: DispatchContext['blocked']): DialogDto[] {
  return dialogs.map((dialog) => {
    if (dialog.chat.kind !== 'user' && dialog.chat.kind !== 'bot') return dialog;
    if (!blocked.isBlocked(dialog.chat.id)) return dialog;
    return { ...dialog, chat: { ...dialog.chat, blocked: true } };
  });
}

/**
Reads the chat list, one Telegram page at a time.

The album ledger is reconciled with the account's unread albums first, so
the counts the list carries are the ones the badge shows: an album counts
once, not once per file.
*/
async function collectDialogs(
  client: TelegramClient,
  limit: number,
  albums: Parameters<typeof reconcileUnreadAlbums>[2],
  archived: boolean,
): Promise<DialogDto[]> {
  const dialogs: Dialog[] = [];
  for await (const dialog of client.iterDialogs({ limit, archived: archived ? 'only' : 'exclude' })) {
    dialogs.push(dialog);
  }
  await reconcileUnreadAlbums(client, dialogs, albums, archived ? 'archive' : 'main');
  // The watermark the server reports is the truth about what has been read,
  // so the ledger drops the members below it. A read that landed while the
  // ledger was reconciling would otherwise leave its members behind, and the
  // surplus would be subtracted twice.
  const known = albums.excessByChat();
  const watermarks = new Map(dialogs.map((dialog) => [dialog.peer.id, dialog.lastReadIngoing]));
  for (const chatId of known.keys()) {
    const watermark = watermarks.get(chatId);
    if (watermark !== undefined) albums.pruneRead(chatId, watermark);
  }
  const excess = albums.excessByChat();
  return dialogs.map((dialog) => toDialogDto(dialog, albumAwareUnread(dialog.unreadCount ?? 0, excess.get(dialog.peer.id) ?? 0)));
}
