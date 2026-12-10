/**
The profile-editing half of the RPC contract, split from `rpc-types.ts` so
that module stays under the god-file cap: editing the account's own profile
(name, bio, username, photo) and a group or channel's profile (title,
description, photo). Split out like `chat-action-types.ts`; `rpc-types.ts`
re-exports it, so the method union and its shapes still come from one place.
*/

import type { MeDto, PeerId } from './types';

/**
The longest first or last name the bridge accepts, in characters: Telegram's
own bound for `account.updateProfile`.
*/
export const PROFILE_NAME_MAX_LENGTH = 64;

/**
The longest bio the bridge accepts: Telegram's bound for `account.updateProfile`.
*/
export const PROFILE_BIO_MAX_LENGTH = 70;

/**
The longest chat title the bridge accepts: `messages.editChatTitle` takes
1–255 characters.
*/
export const CHAT_TITLE_MAX_LENGTH = 255;

/**
The longest chat description the bridge accepts: `messages.editChatAbout`
takes 0–255 characters.
*/
export const CHAT_DESCRIPTION_MAX_LENGTH = 255;

/**
The largest profile photo the bridge accepts, in bytes. A profile photo is
one image, not a message upload, so it gets its own ceiling far below the
message upload cap; the shared upload parser enforces it at the edge and in
the engine before a byte is read.
*/
export const PROFILE_PHOTO_MAX_BYTES = 20 * 1024 * 1024;

/**
Changes to the account's own name and bio. Only the fields present are sent
to Telegram; an empty `lastName` or `about` clears that field, which is how
`account.updateProfile` encodes removal.
*/
export interface UpdateMyProfileParams {
  firstName?: string;
  lastName?: string;
  about?: string;
}

/**
The account's profile after the change, as the engine re-read it.
*/
export interface UpdateMyProfileResult {
  me: MeDto;
}

/**
Sets the account's public username, or removes it with `null`.
*/
export interface SetMyUsernameParams {
  username: string | null;
}

/**
The account's profile after the username change.
*/
export interface SetMyUsernameResult {
  me: MeDto;
}

/**
Removes the account's own profile photo. No parameters: the peer is the
account itself, which only the engine names.
*/
export interface DeleteMyProfilePhotoResult {
  me: MeDto;
}

/**
Changes a group or channel's title and/or description. Only the fields
present are sent; an empty `about` clears the description.
*/
export interface UpdateChatProfileParams {
  chatId: PeerId;
  title?: string;
  about?: string;
}

/**
The chat profile the engine applied, with the flag that names this write to
the echo builder without matching on prose, as `left` and `deleted` do for
theirs. `about` is the applied description or `null` when it was cleared or
not part of the change.
*/
export interface UpdateChatProfileResult {
  chatId: PeerId;
  title?: string;
  about?: string | null;
  chatProfile: true;
}

/**
Sets a supergroup's or channel's public username, or removes it with `null`.
Its own bridge method beside the title and description edit, exactly like
`setMyUsername` beside `updateMyProfile`: `channels.updateUsername` is a
separate Telegram call whose refusals (taken, invalid) must not fail a title
change that already landed.
*/
export interface SetChatUsernameParams {
  chatId: PeerId;
  username: string | null;
}

/**
The public username the engine applied — `null` when it was removed — with
the flag that names this write to the echo builder, like the other chat
profile results.
*/
export interface SetChatUsernameResult {
  chatId: PeerId;
  username: string | null;
  chatProfile: true;
}

/**
Removes a group or channel's profile photo.
*/
export interface DeleteChatProfilePhotoParams {
  chatId: PeerId;
}

/**
The chat whose photo was removed. `photo: null` is the cleared token: the
avatar URL loses its cache buster and renders the placeholder initials.
*/
export interface DeleteChatProfilePhotoResult {
  chatId: PeerId;
  photo: null;
  chatProfile: true;
}

/**
The answer of `POST /user/profile-photo`: the account's fresh profile when
the photo was the account's own, or the chat's fresh title and photo token
when it was a group's or channel's. The `chatProfile` flag names the chat
half to the echo builder; the `me` half is named by the profile itself.
*/
export type SetProfilePhotoResult = { me: MeDto } | { chatId: PeerId; title: string; photo: string | null; chatProfile: true };
