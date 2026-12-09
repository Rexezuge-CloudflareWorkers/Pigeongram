import type { TelegramClient } from '@mtcute/core/client.js';
import { setMyUsername as setMyUsernameOnTelegram, updateProfile } from '@mtcute/core/methods.js';
import type { MeDto } from '../types';
import { toMeDto } from './dto';
import { log } from './log';

/**
The account's own profile edits: the name and bio half of
`account.updateProfile`, and the username half that Telegram keeps in a
separate call.

Deliberately two bridge methods rather than one flag on a combined edit:
the two Telegram calls have separate outcomes, and a username Telegram
refuses (taken, invalid) must not make a name change that already landed
look like a failure. The SPA saves them in sequence and folds each answer
as it arrives.

The browser names no peer — the account is the engine's own session — so
there is nothing to resolve and nothing for `withPeerRetry` to heal. Each
helper answers a fresh `User`, which is all `MeDto` carries for these
fields; the bio rides the settings form's own read and is never part of
the returned profile.
*/
export interface MyProfileFields {
  firstName?: string;
  lastName?: string;
  about?: string;
}

/**
Applies the name and bio fields that are present. An empty `lastName` or
`about` is Telegram's own encoding of "clear the field" and is forwarded
as-is; validation (lengths, a non-empty first name) happened in `params`.
*/
export async function updateMyProfile(client: TelegramClient, fields: MyProfileFields): Promise<MeDto> {
  const names = Object.keys(fields).join(',');
  log.info('profile.update', { fields: names });
  // mtcute names the bio field `bio` where the bridge contract calls it
  // `about` (the profile read's word for the same text); map it here so the
  // two halves of the profile surface speak one vocabulary.
  const user = await updateProfile(client, {
    ...(fields.firstName !== undefined && { firstName: fields.firstName }),
    ...(fields.lastName !== undefined && { lastName: fields.lastName }),
    ...(fields.about !== undefined && { bio: fields.about }),
  });
  return toMeDto(user);
}

/**
Sets the account's public username, or removes it when `username` is null.
*/
export async function setMyUsername(client: TelegramClient, username: string | null): Promise<MeDto> {
  log.info('profile.set_username', { removed: username === null });
  const user = await setMyUsernameOnTelegram(client, username);
  return toMeDto(user);
}
