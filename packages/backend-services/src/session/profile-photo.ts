import type { TelegramClient } from '@mtcute/core/client.js';
import { deleteChatPhoto, deleteProfilePhotos, getProfilePhotos, setChatPhoto, setMyProfilePhoto } from '@mtcute/core/methods.js';
import type { SetProfilePhotoResult } from '@pigeongram/shared';
import { photoVersion, toMeDto } from './dto';
import { EngineError } from './errors';
import { log } from './log';

/**
Profile photos: the account's own and a group or channel's, set from the
raw-body upload route and removed by their own RPCs.

One helper owns both peers because the route is one route: the browser
names a marked peer id, and the engine decides — from Telegram's own
answer to `getMe`, never from the caller's claim — whether that peer is
the account itself. A person who is not the account has no editable
profile photo here: their photo is theirs.

The stream is handed to mtcute's upload pool untouched, exactly as a
message upload's body is. The declared size was already validated against
the photo ceiling by the shared parser before the DO saw the request, and
the driver's counted body refuses a length that disagrees.

Every answer re-reads the peer (`users.getUsers` for self,
`channels.getChannels`/`messages.getChats` behind `getChat`): the write
calls answer with the photo or an update set, not with a peer whose
`photo` token can be trusted to have moved, and the SPA busts its avatar
cache by that token. A stale token would keep showing the old photo.
*/

/**
Sets the profile photo of the account itself or of a chat from an image
stream. Video profile photos are not offered: the picker is an image
picker, and `type: 'photo'` is the only kind the route accepts.
*/
export async function setProfilePhoto(
  client: TelegramClient,
  chatId: number,
  body: ReadableStream<Uint8Array>,
): Promise<SetProfilePhotoResult> {
  const me = await client.getMe();
  if (chatId === me.id) {
    log.info('profile_photo.set', { chatId, own: true });
    await setMyProfilePhoto(client, { type: 'photo', media: body });
    return { me: toMeDto(await client.getMe()) };
  }
  const peer = await client.resolvePeer(chatId);
  if (peer._ !== 'inputPeerChannel' && peer._ !== 'inputPeerChat' && peer._ !== 'inputPeerChannelFromMessage') {
    throw new EngineError('A profile photo can only be set for your own account or a group or channel', 400);
  }
  log.info('profile_photo.set', { chatId, own: false });
  await setChatPhoto(client, { chatId: peer, type: 'photo', media: body });
  const chat = await client.getChat(peer);
  return { chatId, title: chat.title, photo: photoVersion(chat), chatProfile: true as const };
}

/**
Removes the account's own profile photo: the current one, which Telegram
lists first. No photo is a successful no-op, so a double press or a stale
form cannot turn into an error the reader did not cause.
*/
export async function deleteMyProfilePhoto(client: TelegramClient): Promise<SetProfilePhotoResult> {
  log.info('profile_photo.delete', { own: true });
  const [current] = await getProfilePhotos(client, 'self', { limit: 1 });
  if (current !== undefined) {
    await deleteProfilePhotos(client, current.inputPhoto);
  }
  return { me: toMeDto(await client.getMe()) };
}

/**
Removes a group or channel's profile photo and answers the chat's fresh
title and cleared token, re-read like the set path.
*/
export async function deleteChatProfilePhoto(client: TelegramClient, chatId: number): Promise<SetProfilePhotoResult> {
  const peer = await client.resolvePeer(chatId);
  if (peer._ !== 'inputPeerChannel' && peer._ !== 'inputPeerChat' && peer._ !== 'inputPeerChannelFromMessage') {
    throw new EngineError('Only a group or channel has a profile photo to remove', 400);
  }
  log.info('profile_photo.delete', { chatId, own: false });
  await deleteChatPhoto(client, peer);
  const chat = await client.getChat(peer);
  return { chatId, title: chat.title, photo: photoVersion(chat), chatProfile: true as const };
}
