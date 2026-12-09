import type { TelegramClient } from '@mtcute/core/client.js';
import { Chat, Long, User } from '@mtcute/core';
import type { tl } from '@mtcute/core';
import { describe, expect, it, vi } from 'vitest';
import { CallRegistry } from '../../packages/backend-services/src/session/call-registry';
import { deleteChatProfilePhoto, deleteMyProfilePhoto, setProfilePhoto } from '../../packages/backend-services/src/session/profile-photo';
import { dispatchRpc } from '../../packages/backend-services/src/session/rpc';
import { StickerRegistry } from '../../packages/backend-services/src/session/sticker-registry';
import { parseProfilePhotoSpec } from '../../packages/backend-services/src/session/upload-spec';
import { albumLedger } from './rpc-dispatch';

/**
Profile photos: the shared parser's bounds (the same rules the edge
pre-flights) and the set/remove branching — self decided from
`users.getUsers`, every answer re-read so the photo token moves, a person
who is not the account refused before Telegram.
*/
const photoMocks = vi.hoisted(() => ({
  setMyProfilePhoto: vi.fn(async () => ({})),
  setChatPhoto: vi.fn(async () => {}),
  deleteChatPhoto: vi.fn(async () => {}),
  deleteProfilePhotos: vi.fn(async () => {}),
  getProfilePhotos: vi.fn(async () => [] as unknown[]),
}));

vi.mock('@mtcute/core/methods.js', () => photoMocks);

const RAW_ME = {
  _: 'user',
  id: 9,
  self: true,
  contact: false,
  mutualContact: false,
  deleted: false,
  bot: false,
  verified: false,
  restricted: false,
  min: false,
  firstName: 'Ada',
  lastName: 'Lovelace',
  username: 'ada',
  accessHash: Long.fromNumber(9000),
  photo: { _: 'userProfilePhoto', photoId: Long.fromNumber(70), dcId: 2, hasVideo: false },
} as unknown as tl.RawUser;

const RAW_GROUP_WITH_PHOTO = {
  _: 'chat',
  id: 10,
  title: 'Photo Group',
  participantsCount: 3,
  date: 1_700_000_000,
  version: 1,
  photo: { _: 'chatPhoto', photoId: Long.fromNumber(71), dcId: 2, hasVideo: false },
} as unknown as tl.RawChat;

const RAW_GROUP_NO_PHOTO = {
  _: 'chat',
  id: 10,
  title: 'Photo Group',
  participantsCount: 3,
  date: 1_700_000_000,
  version: 1,
} as unknown as tl.RawChat;

function streamOf(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

function stubClient(options: { peer?: Record<string, unknown>; chat?: Chat } = {}): TelegramClient {
  return {
    getMe: vi.fn(async () => new User(RAW_ME)),
    resolvePeer: vi.fn(async () => options.peer ?? { _: 'inputPeerChat', chatId: 10 }),
    getChat: vi.fn(async () => options.chat ?? new Chat(RAW_GROUP_WITH_PHOTO)),
  } as unknown as TelegramClient;
}

describe('parseProfilePhotoSpec', () => {
  function request(size: string | null): Request {
    return new Request('http://engine/user/profile-photo', {
      method: 'POST',
      headers: size === null ? {} : { 'content-length': size },
      body: size === null ? undefined : new Uint8Array(Number(size)),
    });
  }

  it('accepts a marked chat id with its declared size', () => {
    expect(parseProfilePhotoSpec(new URL('http://e/user/profile-photo?chatId=-10020&size=4'), request('4'))).toEqual({
      chatId: -10_020,
      size: 4,
    });
    expect(parseProfilePhotoSpec(new URL('http://e/user/profile-photo?chatId=9&size=4'), request('4'))).toEqual({ chatId: 9, size: 4 });
  });

  it('refuses a missing size, a mismatched length and an oversized photo', () => {
    expect(() => parseProfilePhotoSpec(new URL('http://e/user/profile-photo?chatId=9'), request('4'))).toThrow();
    expect(() => parseProfilePhotoSpec(new URL('http://e/user/profile-photo?chatId=9&size=5'), request('4'))).toThrow();
    const tooBig = String(20 * 1024 * 1024 + 1);
    expect(() => parseProfilePhotoSpec(new URL(`http://e/user/profile-photo?chatId=9&size=${tooBig}`), request(tooBig))).toThrow('20 MB');
    expect(() => parseProfilePhotoSpec(new URL('http://e/user/profile-photo?size=4'), request('4'))).toThrow();
  });
});

describe('setProfilePhoto', () => {
  it('sets the account photo when the named peer is the account itself', async () => {
    photoMocks.setMyProfilePhoto.mockClear();
    const client = stubClient();
    const body = streamOf(new Uint8Array([1, 2, 3]));
    const result = await setProfilePhoto(client, 9, body);
    expect(photoMocks.setMyProfilePhoto).toHaveBeenCalledWith(client, { type: 'photo', media: body });
    expect(result).toMatchObject({ me: { id: 9, firstName: 'Ada', username: 'ada' } });
  });

  it('sets a chat photo and answers the fresh title and token', async () => {
    photoMocks.setChatPhoto.mockClear();
    const client = stubClient();
    const body = streamOf(new Uint8Array([1]));
    await expect(setProfilePhoto(client, -10, body)).resolves.toEqual({
      chatId: -10,
      title: 'Photo Group',
      photo: 'AQADRwAI',
      chatProfile: true,
    });
    expect(photoMocks.setChatPhoto).toHaveBeenCalledWith(client, {
      chatId: expect.objectContaining({ _: 'inputPeerChat' }),
      type: 'photo',
      media: body,
    });
  });

  it('refuses a person who is not the account', async () => {
    const client = stubClient({ peer: { _: 'inputPeerUser', userId: 7, accessHash: 1n } });
    await expect(setProfilePhoto(client, 7, streamOf(new Uint8Array([1])))).rejects.toMatchObject({ status: 400 });
  });
});

describe('deleteMyProfilePhoto dispatch', () => {
  it('routes through the helper and answers the fresh profile', async () => {
    photoMocks.getProfilePhotos.mockResolvedValue([
      { inputPhoto: { _: 'inputPhoto', id: Long.fromNumber(70), accessHash: Long.ZERO } },
    ] as never);
    const client = stubClient();
    await expect(
      dispatchRpc(client, 'deleteMyProfilePhoto', {}, albumLedger(), new CallRegistry(), new StickerRegistry()),
    ).resolves.toMatchObject({
      me: { id: 9, username: 'ada' },
    });
    expect(photoMocks.deleteProfilePhotos).toHaveBeenCalled();
  });
});

describe('profile photo deletion', () => {
  it('deletes the account current photo and answers the fresh profile', async () => {
    photoMocks.getProfilePhotos.mockResolvedValue([
      { inputPhoto: { _: 'inputPhoto', id: Long.fromNumber(70), accessHash: Long.ZERO } },
    ] as never);
    photoMocks.deleteProfilePhotos.mockClear();
    const client = stubClient();
    await expect(deleteMyProfilePhoto(client)).resolves.toMatchObject({ me: { id: 9, username: 'ada' } });
    expect(photoMocks.deleteProfilePhotos).toHaveBeenCalledWith(client, expect.objectContaining({ _: 'inputPhoto' }));
  });

  it('is a no-op success when the account has no photo', async () => {
    photoMocks.getProfilePhotos.mockResolvedValue([] as never);
    photoMocks.deleteProfilePhotos.mockClear();
    const client = stubClient();
    await expect(deleteMyProfilePhoto(client)).resolves.toMatchObject({ me: { id: 9 } });
    expect(photoMocks.deleteProfilePhotos).not.toHaveBeenCalled();
  });

  it('removes a chat photo and answers the cleared token', async () => {
    photoMocks.deleteChatPhoto.mockClear();
    const client = stubClient({ chat: new Chat(RAW_GROUP_NO_PHOTO) });
    await expect(deleteChatProfilePhoto(client, -10)).resolves.toEqual({
      chatId: -10,
      title: 'Photo Group',
      photo: null,
      chatProfile: true,
    });
    expect(photoMocks.deleteChatPhoto).toHaveBeenCalledTimes(1);
  });
});
