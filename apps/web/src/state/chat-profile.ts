import type { ChatDto, DialogDto, MeDto, PeerId, ProfileDto } from '../types';

/**
The fold a profile change makes in whatever the SPA already holds: a chat's
title and photo token on its dialog row and open thread, its description
on the kept profile, and the account's own display name on the Saved
Messages row and thread the moment its profile is edited.

A field absent from the change was not part of the write and stays as it
was; `photo: null` and `about: null` are the cleared states, not absences.
Split from `state/dialogs.ts` like the muted fold beside it, to keep that
module under the god-file cap; `useDialogs`, `useThread` and `useProfile`
import it directly.
*/

/**
The parts of a chat profile one `chat_profile` event can carry.
*/
export interface ChatProfileChange {
  title?: string;
  about?: string | null;
  photo?: string | null;
  username?: string | null;
}

/**
Applies a profile change to a chat summary: the title and photo token a
header and a list row render, and the public username a profile popup
shows. The description is not the summary's to carry, so `about` is
ignored here by design.
*/
export function applyChatProfileToChat(chat: ChatDto, change: ChatProfileChange): ChatDto {
  const title = change.title === undefined || change.title === chat.title ? undefined : change.title;
  const photo = change.photo === undefined || change.photo === chat.photo ? undefined : change.photo;
  const username = change.username === undefined || change.username === chat.username ? undefined : change.username;
  if (title === undefined && photo === undefined && username === undefined) return chat;
  return {
    ...chat,
    ...(title !== undefined && { title }),
    ...(photo !== undefined && { photo }),
    ...(username !== undefined && { username }),
  };
}

/**
Folds a profile change into one dialog list. An unknown chat or a change
that restates what the row already shows is a no-op.
*/
export function applyChatProfileDialog(dialogs: DialogDto[], chatId: PeerId, change: ChatProfileChange): DialogDto[] {
  const index = dialogs.findIndex((dialog) => dialog.chat.id === chatId);
  if (index === -1) return dialogs;
  const dialog = dialogs[index];
  const chat = applyChatProfileToChat(dialog.chat, change);
  if (chat === dialog.chat) return dialogs;
  const next = dialogs.slice();
  next[index] = { ...dialog, chat };
  return next;
}

/**
Folds a profile change into a kept profile read: title, description, photo
token and public username, which is everything the profile popup renders
from its read.
*/
export function applyChatProfileToProfile(profile: ProfileDto, change: ChatProfileChange): ProfileDto {
  const title = change.title === undefined || change.title === profile.title ? undefined : change.title;
  const about = change.about === undefined || change.about === profile.about ? undefined : change.about;
  const photo = change.photo === undefined || change.photo === profile.photo ? undefined : change.photo;
  const username = change.username === undefined || change.username === profile.username ? undefined : change.username;
  if (title === undefined && about === undefined && photo === undefined && username === undefined) return profile;
  return {
    ...profile,
    ...(title !== undefined && { title }),
    ...(about !== undefined && { about }),
    ...(photo !== undefined && { photo }),
    ...(username !== undefined && { username }),
  };
}

/**
The account's display name as the account menu and the Saved Messages row
show it.
*/
export function meDisplayName(me: MeDto): string {
  return me.lastName ? `${me.firstName} ${me.lastName}` : me.firstName;
}

/**
Renames the account's own chat row (Saved Messages) and its open thread to
the edited profile: the one dialog whose title is the account's name.
Another chat is returned untouched, and a name that restates the row is a
no-op.
*/
export function applyMeToChat(chat: ChatDto, me: MeDto): ChatDto {
  if (chat.id !== me.id) return chat;
  const title = meDisplayName(me);
  const photo = me.photo === chat.photo ? undefined : me.photo;
  if (title === chat.title && photo === undefined) return chat;
  return {
    ...chat,
    ...(title !== chat.title && { title }),
    ...(photo !== undefined && { photo }),
  };
}

/**
Folds an account profile edit into one dialog list's own row.
*/
export function applyMeDialog(dialogs: DialogDto[], me: MeDto): DialogDto[] {
  const index = dialogs.findIndex((dialog) => dialog.chat.id === me.id);
  if (index === -1) return dialogs;
  const dialog = dialogs[index];
  const chat = applyMeToChat(dialog.chat, me);
  if (chat === dialog.chat) return dialogs;
  const next = dialogs.slice();
  next[index] = { ...dialog, chat };
  return next;
}
