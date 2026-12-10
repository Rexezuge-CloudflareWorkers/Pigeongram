import type { Chat, Peer, User } from '@mtcute/core';
import type { ChatDto } from '../types';
import { presenceOfPeer } from './presence';

/**
The chat half of the DTO mapping: a peer as the chat list, the search results
and a thread's header see it, and the two write capabilities the SPA gates its
affordances on.

Split from `dto.ts` to stay under the god-file cap; re-exported there, so every
caller keeps importing `./dto`.
*/

export function toChatDto(peer: Peer): ChatDto {
  const base = {
    id: peer.id,
    title: peer.displayName,
    username: peer.username ?? null,
    photo: photoVersion(peer),
    presence: presenceOfPeer(peer),
  };
  if (peer.type === 'user') {
    return {
      ...base,
      kind: peer.isBot ? 'bot' : 'user',
      canSendMessages: true,
      canDeleteMessages: false,
      canPinMessages: true,
      canLeave: false,
      canDeleteChat: false,
      // Either party may set a private chat's timer; the account's own
      // Saved Messages (the self peer) have no other party to agree with one.
      canSetAutoDelete: !peer.isSelf,
      // A person's profile is not a chat setting: the account edits its own
      // in Settings, and nobody edits another person's here.
      canEditProfile: false,
      canEditUsername: false,
      canManageMembers: false,
      canManageInviteLinks: false,
      canManageTopics: false,
      isForum: false,
      // A basic user object carries no blocked flag — that lives on the full
      // user — so the dialog read answers false here and the dialogs handler
      // overlays the tracker's word (seeded once from `contacts.getBlocked`).
      blocked: false,
      canBlock: canBlock(peer),
    };
  }
  return {
    ...base,
    kind: chatKind(peer),
    canSendMessages: canSendMessages(peer),
    canDeleteMessages: canDeleteMessages(peer),
    canPinMessages: canPinMessages(peer),
    canLeave: canLeave(peer),
    canDeleteChat: canDeleteChat(peer),
    canSetAutoDelete: canSetAutoDelete(peer),
    canEditProfile: canEditProfile(peer),
    canEditUsername: canEditUsername(peer),
    canManageMembers: canManageMembers(peer),
    canManageInviteLinks: canManageInviteLinks(peer),
    canManageTopics: canManageTopics(peer),
    // A `min` peer's forum flag cannot be trusted (its reduced hash cannot
    // address the topics either), so only a full forum supergroup reads true.
    isForum: peer.isForum ? !peer.isMin : false,
    blocked: false,
    canBlock: false,
  };
}

/**
Whether the account may post in a chat.

A chat the account is not in is never writable: a public channel or supergroup
resolved from a link is readable as a preview, but a send there would only
fail. Broadcast channels are admin-only, so the account can post only as the
creator or with the `post_messages` right. Elsewhere a user-specific ban wins,
then the group's default rights bind everyone but admins (a gigagroup is one
whose defaults ban sending outright). An incomplete (`min`) peer carries none
of these flags, so it stays writable rather than guessed at.
*/
function canSendMessages(chat: Chat): boolean {
  if (!chat.isMember) return false;
  if (chat.isMin) return true;
  if (chat.permissions && !chat.permissions.canSendMessages) return false;
  switch (chat.chatType) {
    case 'channel': {
      return chat.isCreator || chat.adminRights?.postMessages === true;
    }
    case 'monoforum': {
      // The channel's direct-message space: any subscriber may write.
      return true;
    }
    default: {
      return chat.isAdmin || !chat.defaultPermissions || chat.defaultPermissions.canSendMessages;
    }
  }
}

/**
Whether the account may delete other people's messages in a chat.

This gates a destructive call, so it is answered conservatively where sending
is answered optimistically: a chat the account is not in, or an incomplete
(`min`) peer whose rights are unknown, says no. Everywhere else the creator may
delete, and an administrator may when the admin rights carry
`delete_messages` — supergroups and channels carry that right only inside
`adminRights`, while a basic group's administrators can always moderate.
*/
function canDeleteMessages(chat: Chat): boolean {
  if (!chat.isMember || chat.isMin) return false;
  if (chat.isCreator) return true;
  switch (chat.chatType) {
    case 'channel':
    case 'supergroup':
    case 'gigagroup':
    case 'community':
    case 'monoforum': {
      return chat.adminRights?.deleteMessages === true;
    }
    default: {
      // A basic group's administrator may always moderate; the finer
      // `delete_messages` right exists only on channels and supergroups.
      return chat.isAdmin;
    }
  }
}

/**
Whether the account may pin a message in a chat.

Answered conservatively where sending is answered optimistically: a chat the
account is not in, or an incomplete (`min`) peer whose rights are unknown, says
no. The creator may always pin. A channel, supergroup or community carries the
right only in `adminRights`, while a basic group's members may pin unless the
chat's own or default permissions withhold it.
*/
function canPinMessages(chat: Chat): boolean {
  if (!chat.isMember || chat.isMin) return false;
  if (chat.isCreator) return true;
  if (chat.permissions && !chat.permissions.canPinMessages) return false;
  switch (chat.chatType) {
    case 'channel':
    case 'supergroup':
    case 'gigagroup':
    case 'community':
    case 'monoforum': {
      return chat.adminRights?.pinMessages === true;
    }
    default: {
      return chat.isAdmin || !chat.defaultPermissions || chat.defaultPermissions.canPinMessages;
    }
  }
}

/**
The avatar's version token, or null when there is no usable photo.

`User.photo` builds an input peer internally and throws for min users and
entities without an access hash, so a missing token is the only safe answer
there — an avatar must never break a dialog or message mapping.
*/
/**
Whether the account may leave a group or channel.

Telegram does not let a creator leave their own chat — they must delete it —
and there is nothing to leave when the account is not a member. A `min` peer
carries neither flag reliably, so it is refused rather than guessed at; a
chat the account holds as a dialog is always a full peer.
*/
function canLeave(chat: Chat): boolean {
  return chat.isMember && !chat.isMin && !chat.isCreator;
}

/**
Whether the account may delete this group or channel itself. The mirror of
`canLeave`: Telegram makes a creator delete their own chat instead of
leaving it, so the creator — and only the creator — gets the delete. A
`min` peer's creator flag cannot be trusted, so it says no like the leave
gate.
*/
function canDeleteChat(chat: Chat): boolean {
  // A monoforum is a channel's direct-message space, not a chat of its own
  // to delete, so its creator flag never offers the action.
  return chat.isMember && !chat.isMin && chat.isCreator && chat.chatType !== 'monoforum';
}

/**
Whether the account may block this user. Telegram refuses blocking the
account itself, and a `min` user carries neither a trustworthy identity nor
the blocked flag, so both say no — the same conservative reading as the
leave gate above. A blocked user may still be unblocked, so the gate does
not depend on the current state.
*/
function canBlock(user: User): boolean {
  return !user.isSelf && !user.isMin;
}

/**
Whether the account may set a group or channel's auto-delete timer. The
timer binds every member, so Telegram asks for an administrator: the creator
always may, a basic group's administrators may, and a channel or supergroup
administrator may when the admin rights carry `change_info` — the right that
governs changing the chat itself. Answered conservatively like the delete
gate: a chat the account is not in, or an incomplete (`min`) peer, says no.
*/
/**
Whether the account may edit a group or channel's profile — its title,
description and photo. The same administrator matrix as the auto-delete
timer, because it is the same Telegram right: `change_info` is the right
that governs changing the chat itself, a basic group's administrators hold
it by being administrators, and the creator always may.
*/
function canEditProfile(chat: Chat): boolean {
  return canSetAutoDelete(chat);
}

/**
Whether the account may edit a chat's public username. The same creator /
`change_info` administrator matrix as the profile edit, narrowed to the
chats that can carry a public link at all: a channel, supergroup, gigagroup
or community (`channels.updateUsername` takes a channel peer). A basic group
has no username to set and a monoforum is a channel's direct-message space
rather than a chat of its own, so both say no — as does every chat the
account is not in or holds only as a `min` peer.
*/
function canEditUsername(chat: Chat): boolean {
  switch (chat.chatType) {
    case 'channel':
    case 'supergroup':
    case 'gigagroup':
    case 'community': {
      if (!chat.isMember || chat.isMin) return false;
      return chat.isCreator || chat.adminRights?.changeInfo === true;
    }
    default: {
      return false;
    }
  }
}

/**
Whether the account may manage this chat's members: promote and demote
administrators, restrict and ban members. The creator always may, as may
an administrator holding the `banUsers` or `addAdmins` right (the rights
Telegram asks for those calls) and a basic group's administrator. A person,
a `min` peer and a chat the account is not in say no, conservatively: the
rights on a reduced peer cannot be trusted, and the member writes re-check
server-side besides.
*/
export function canManageMembers(chat: Chat): boolean {
  if (!chat.isMember || chat.isMin) return false;
  if (chat.isCreator) return true;
  switch (chat.chatType) {
    case 'channel':
    case 'supergroup':
    case 'gigagroup':
    case 'community': {
      const rights = chat.adminRights;
      return rights?.banUsers === true || rights?.addAdmins === true;
    }
    default: {
      return chat.isAdmin;
    }
  }
}

/**
Whether the account may manage this chat's invite links — list its own,
create more, revoke and regenerate the primary. The creator always may,
as may an administrator holding the `inviteUsers` right (the right
Telegram asks for those calls) and a basic group's administrator. A
person, a `min` peer, a monoforum (a channel's direct-message space, not
a chat of its own) and a chat the account is not in say no,
conservatively: the invite-link writes re-check server-side besides.
*/
export function canManageInviteLinks(chat: Chat): boolean {
  if (!chat.isMember || chat.isMin || chat.chatType === 'monoforum') return false;
  if (chat.isCreator) return true;
  switch (chat.chatType) {
    case 'channel':
    case 'supergroup':
    case 'gigagroup':
    case 'community': {
      return chat.adminRights?.inviteUsers === true;
    }
    default: {
      return chat.isAdmin;
    }
  }
}

/**
Whether the account may manage a forum supergroup's topics: create,
rename, close, pin and delete them. Only a full (non-`min`) forum
supergroup answers — a monoforum, a `min` peer, a plain supergroup and a
chat the account is not in all say no — and then only its creator or an
administrator holding the `manageTopics` right. The raw flag is read
defensively: mtcute types it boolean but passes `undefined` through when
Telegram sent no flag.
*/
export function canManageTopics(chat: Chat): boolean {
  if (!chat.isMember || chat.isMin || chat.chatType !== 'supergroup' || !chat.isForum) return false;
  if (chat.isCreator) return true;
  return chat.adminRights?.manageTopics === true;
}

function canSetAutoDelete(chat: Chat): boolean {
  if (!chat.isMember || chat.isMin) return false;
  if (chat.isCreator) return true;
  switch (chat.chatType) {
    case 'channel':
    case 'supergroup':
    case 'gigagroup':
    case 'community':
    case 'monoforum': {
      return chat.adminRights?.changeInfo === true;
    }
    default: {
      return chat.isAdmin;
    }
  }
}

export function photoVersion(peer: User | Chat): string | null {
  try {
    return peer.photo?.small.uniqueFileId ?? null;
  } catch {
    return null;
  }
}

export function chatKind(chat: Chat): ChatDto['kind'] {
  switch (chat.chatType) {
    case 'group': {
      return 'group';
    }
    case 'channel':
    case 'monoforum': {
      return 'channel';
    }
    default: {
      // `supergroup`, `gigagroup` and `community` are all supergroups to the UI.
      return 'supergroup';
    }
  }
}
