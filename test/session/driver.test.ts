import { Long, PeersIndex, RawUpdateInfo } from '@mtcute/core';
import type { tl, User } from '@mtcute/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MEDIA_WINDOW_BYTES } from '../../packages/backend-services/src/session/config';
import { TelegramDriver } from '../../packages/backend-services/src/session/driver';
import { EngineError } from '../../packages/backend-services/src/session/errors';
import { createNodeTransactionalStorage, openNodeDatabase } from './node-sql';

/**
The driver is the seam between the lifecycle and mtcute. Its factory is
injected, so these tests run the real delegation, mapping and teardown
decisions over a stand-in bundle: no wasm, no network, no Telegram account.
*/

const media = vi.hoisted(() => ({
  streamMessageMedia: vi.fn(),
  streamSticker: vi.fn(),
  readAvatar: vi.fn(),
  readAvatarVersion: vi.fn(),
}));

const upload = vi.hoisted(() => ({
  sendUploadedMedia: vi.fn(),
  sendUploadedMediaGroup: vi.fn(),
}));

const profilePhoto = vi.hoisted(() => ({
  setProfilePhoto: vi.fn(),
}));

vi.mock('../../packages/backend-services/src/session/media', () => media);
vi.mock('../../packages/backend-services/src/session/upload', () => upload);
vi.mock('../../packages/backend-services/src/session/profile-photo', () => profilePhoto);

const protocol: tl.TypePhoneCallProtocol = {
  _: 'phoneCallProtocol',
  udpP2p: true,
  udpReflector: true,
  minLayer: 65,
  maxLayer: 92,
  libraryVersions: ['13.0.0'],
};

const peers = PeersIndex.from({ users: [], chats: [] });

function update(phoneCall: Record<string, unknown>): RawUpdateInfo {
  return new RawUpdateInfo({ _: 'updatePhoneCall', phoneCall } as unknown as tl.TypeUpdate, peers);
}

const requested = (id = 1000): RawUpdateInfo =>
  update({
    _: 'phoneCallRequested',
    id: Long.fromNumber(id),
    accessHash: Long.fromNumber(555),
    date: 1,
    adminId: 1,
    participantId: 2,
    gAHash: new Uint8Array(32),
    protocol,
  });

const discarded = (id: number): RawUpdateInfo =>
  update({
    _: 'phoneCallDiscarded',
    id: Long.fromNumber(id),
    reason: { _: 'phoneCallDiscardReasonHangup' },
  });

interface FakeBase {
  onRawUpdate: { add(listener: (info: RawUpdateInfo) => void): () => void };
  onConnectionState: { add(handler: (state: string) => void): void; remove(handler: (state: string) => void): void };
  prepare: ReturnType<typeof vi.fn>;
  storage: { self: { fetch: ReturnType<typeof vi.fn> } };
  connect: ReturnType<typeof vi.fn>;
  stopUpdatesLoop: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  destroy: ReturnType<typeof vi.fn>;
  startUpdatesLoop: ReturnType<typeof vi.fn>;
  isConnected: boolean;
  destroyed: boolean;
  updates: { pts: number | undefined; catchUp: ReturnType<typeof vi.fn> } | null;
}

interface Harness {
  driver: TelegramDriver;
  createBundle: ReturnType<typeof vi.fn>;
  base: FakeBase;
  client: {
    getMe: ReturnType<typeof vi.fn>;
    signInQr: ReturnType<typeof vi.fn>;
    sendCode: ReturnType<typeof vi.fn>;
    signIn: ReturnType<typeof vi.fn>;
    checkPassword: ReturnType<typeof vi.fn>;
    call: ReturnType<typeof vi.fn>;
    iterDialogs: ReturnType<typeof vi.fn>;
    deleteMessagesById: ReturnType<typeof vi.fn>;
    logOut: ReturnType<typeof vi.fn>;
  };
  rawListeners: Set<(info: RawUpdateInfo) => void>;
  stateHandlers: Set<(state: string) => void>;
}

function signedInUser(): User {
  return {
    id: 1,
    firstName: 'Ada',
    lastName: null,
    username: 'ada',
    raw: { phone: '15551234567' },
  } as unknown as User;
}

function fakeBundle(options: { authorized?: boolean; destroyed?: boolean; pts?: number } = {}): Harness {
  const rawListeners = new Set<(info: RawUpdateInfo) => void>();
  const stateHandlers = new Set<(state: string) => void>();
  const base: FakeBase = {
    onRawUpdate: {
      add(listener): () => void {
        rawListeners.add(listener);
        return () => rawListeners.delete(listener);
      },
    },
    onConnectionState: {
      add(handler): void {
        stateHandlers.add(handler);
      },
      remove(handler): void {
        stateHandlers.delete(handler);
      },
    },
    prepare: vi.fn(async () => {}),
    storage: {
      self: {
        fetch: vi.fn(async () => (options.authorized === true ? { id: 1 } : null)),
      },
    },
    connect: vi.fn(async () => {}),
    stopUpdatesLoop: vi.fn(async () => {}),
    disconnect: vi.fn(async () => {}),
    destroy: vi.fn(async () => {}),
    startUpdatesLoop: vi.fn(async () => {}),
    isConnected: false,
    destroyed: options.destroyed === true,
    updates: {
      pts: options.pts,
      catchUp: vi.fn(),
    },
  };
  const client = {
    getMe: vi.fn(async () => signedInUser()),
    signInQr: vi.fn(async () => signedInUser()),
    sendCode: vi.fn(async () => ({ type: 'app', phoneCodeHash: 'code-hash' })),
    signIn: vi.fn(async () => signedInUser()),
    checkPassword: vi.fn(async () => signedInUser()),
    call: vi.fn(async () => ({ pts: 10, ptsCount: 1 })),
    iterDialogs: vi.fn(async function* () {}),
    resolvePeer: vi.fn(async (id: number) => ({ _: 'inputPeerUser', userId: id, accessHash: 1n })),
    handleClientUpdate: vi.fn(),
    deleteMessagesById: vi.fn(async () => {}),
    logOut: vi.fn(async () => {}),
  };
  const storage = createNodeTransactionalStorage(openNodeDatabase());
  const createBundle = vi.fn(() => ({ base, client, storage }) as never);
  const driver = new TelegramDriver({} as CloudflareEnv, storage, createBundle);
  return { driver, createBundle, base, client, rawListeners, stateHandlers };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('TelegramDriver', () => {
  it('builds its bundle lazily and reuses it', async () => {
    const harness = fakeBundle();
    expect(harness.createBundle).not.toHaveBeenCalled();

    await harness.driver.prepare();
    await harness.driver.prepare();

    expect(harness.createBundle).toHaveBeenCalledTimes(1);
    expect(harness.base.prepare).toHaveBeenCalledTimes(2);
  });

  it('reads the stored session as its authorization state', async () => {
    const signedOut = fakeBundle();
    await expect(signedOut.driver.isAuthorized()).resolves.toBe(false);

    const signedIn = fakeBundle({ authorized: true });
    await expect(signedIn.driver.isAuthorized()).resolves.toBe(true);
  });

  it('connects through the bundle', async () => {
    const harness = fakeBundle();

    await harness.driver.connect();

    expect(harness.base.connect).toHaveBeenCalledTimes(1);
  });

  it('keeps a bundle that had established an update state', async () => {
    const harness = fakeBundle({ pts: 42 });

    await harness.driver.connect();
    await harness.driver.disconnect();

    expect(harness.base.stopUpdatesLoop).toHaveBeenCalledTimes(1);
    expect(harness.base.disconnect).toHaveBeenCalledTimes(1);
    expect(harness.base.destroy).not.toHaveBeenCalled();

    // The next connect reuses it: its auth keys are already loaded.
    await harness.driver.connect();
    expect(harness.createBundle).toHaveBeenCalledTimes(1);
  });

  it('drops a bundle whose first catch-up never established a state', async () => {
    const harness = fakeBundle();

    await harness.driver.connect();
    await harness.driver.disconnect();

    expect(harness.base.destroy).toHaveBeenCalledTimes(1);

    // A fresh client is built from the durable auth keys.
    await harness.driver.connect();
    expect(harness.createBundle).toHaveBeenCalledTimes(2);
  });

  it('does not destroy an already-destroyed bundle', async () => {
    const harness = fakeBundle({ destroyed: true });
    await harness.driver.isAuthorized();

    await harness.driver.disconnect();

    expect(harness.base.stopUpdatesLoop).toHaveBeenCalledTimes(1);
    expect(harness.base.destroy).not.toHaveBeenCalled();
  });

  it('does nothing when disconnecting an unused driver', async () => {
    const harness = fakeBundle();

    await harness.driver.disconnect();

    expect(harness.createBundle).not.toHaveBeenCalled();
  });

  it('refuses to catch up on a dead connection with a retryable, coded failure', async () => {
    const harness = fakeBundle();

    const failure = await harness.driver.catchUp().catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(EngineError);
    expect(failure).toMatchObject({ code: 'unavailable', status: 503, message: 'Not connected to any DC' });
  });

  it('waits for the update manager to settle and unbinds its state listener', async () => {
    const harness = fakeBundle();
    harness.base.isConnected = true;
    harness.base.startUpdatesLoop.mockImplementation(async () => {
      for (const handler of harness.stateHandlers) handler('updating');
      for (const handler of harness.stateHandlers) handler('connected');
    });

    await harness.driver.catchUp(1000);

    expect(harness.base.startUpdatesLoop).toHaveBeenCalledTimes(1);
    expect(harness.base.updates?.catchUp).toHaveBeenCalledTimes(1);
    expect(harness.stateHandlers.size).toBe(0);
  });

  it('maps updates, tracks the active call and isolates a failing listener', async () => {
    const harness = fakeBundle();
    const seen: Array<string | null> = [];
    harness.driver.onEvent((event) => {
      seen.push(event?.type ?? null);
    });
    harness.driver.onEvent(() => {
      throw new Error('listener failure');
    });
    harness.driver.onEvent((event) => {
      if (event) seen.push(`second:${event.type}`);
    });

    await harness.driver.isAuthorized();
    for (const listener of harness.rawListeners) listener(requested());

    expect(seen).toEqual(['call', 'second:call']);
    expect(harness.driver.hasActiveCall).toBe(true);

    for (const listener of harness.rawListeners) {
      listener(update({ _: 'phoneCallEmpty', id: Long.fromNumber(1000) }));
    }
    expect(harness.driver.hasActiveCall).toBe(false);

    for (const listener of harness.rawListeners) {
      listener(
        update({
          _: 'phoneCallDiscarded',
          id: Long.fromNumber(1000),
          reason: { _: 'phoneCallDiscardReasonHangup' },
        }),
      );
    }
    expect(harness.driver.hasActiveCall).toBe(false);
  });

  it('keeps the session pinned while a second call is discarded under the first', async () => {
    const harness = fakeBundle();
    await harness.driver.isAuthorized();
    const emit = (info: RawUpdateInfo): void => {
      for (const listener of harness.rawListeners) listener(info);
    };

    emit(requested(1));
    emit(requested(2));
    expect(harness.driver.hasActiveCall).toBe(true);

    // The second call ends first. A single flag would read `false` here and
    // the next socket close would disconnect mid-call.
    emit(discarded(2));
    expect(harness.driver.hasActiveCall).toBe(true);

    emit(discarded(1));
    expect(harness.driver.hasActiveCall).toBe(false);
  });

  it('reports a raw update the bridge has no event for as null', async () => {
    const harness = fakeBundle();
    const seen: Array<string | null> = [];
    harness.driver.onEvent((event) => seen.push(event?.type ?? null));

    await harness.driver.isAuthorized();
    const broken = new RawUpdateInfo({ _: 'updateNewMessage' } as unknown as tl.TypeUpdate, peers);
    for (const listener of harness.rawListeners) listener(broken);

    expect(seen).toEqual([null]);
  });

  it('unsubscribes an update listener', async () => {
    const harness = fakeBundle();
    const listener = vi.fn();
    const unsubscribe = harness.driver.onEvent(listener);

    await harness.driver.isAuthorized();
    unsubscribe();
    for (const rawListener of harness.rawListeners) rawListener(requested());

    expect(listener).not.toHaveBeenCalled();
  });

  it('routes the bridge RPC through the dispatch table', async () => {
    const harness = fakeBundle();

    const result = await harness.driver.rpc('getMe', {});

    expect(result).toEqual({
      me: { id: 1, firstName: 'Ada', lastName: null, username: 'ada', phone: '15551234567', photo: null },
    });
  });

  it('broadcasts the deletion its own delete RPC implies', async () => {
    const harness = fakeBundle();
    const seen: unknown[] = [];
    harness.driver.onEvent((event) => seen.push(event));

    await harness.driver.rpc('deleteMessages', { chatId: 1, messageIds: [8, 9] });

    // mtcute swallows the delete's own update, so the engine echoes it for the
    // tabs that did not ask.
    expect(harness.client.deleteMessagesById).toHaveBeenCalledWith(1, [8, 9], { revoke: true });
    expect(seen).toContainEqual({ type: 'deleted', chatId: 1, messageIds: [8, 9] });
  });

  it('broadcasts the chat removal its own delete RPC implies', async () => {
    const harness = fakeBundle();
    const seen: unknown[] = [];
    harness.driver.onEvent((event) => seen.push(event));

    await harness.driver.rpc('deleteChat', { chatId: 2, revoke: false });

    expect(harness.client.call).toHaveBeenCalledWith({
      _: 'messages.deleteHistory',
      justClear: false,
      revoke: false,
      peer: { _: 'inputPeerUser', userId: 2, accessHash: 1n },
      maxId: 0,
    });
    expect(seen).toContainEqual({ type: 'chat_deleted', chatId: 2 });
  });

  it('remembers which chats are muted, from dialog reads and its own writes', async () => {
    const harness = fakeBundle();
    const seen: unknown[] = [];
    harness.driver.onEvent((event) => seen.push(event));

    const fakeDialog = (id: number, muted: boolean) => ({
      peer: {
        id,
        displayName: `Chat ${id}`,
        username: null,
        photo: null,
        type: 'channel',
        chatType: 'channel',
        isMember: true,
        isMin: false,
        isCreator: false,
        adminRights: null,
        defaultPermissions: null,
      },
      lastMessage: null,
      unreadCount: 0,
      lastReadIngoing: 0,
      lastReadOutgoing: 0,
      isPinned: false,
      isMuted: muted,
      isArchived: false,
    });
    let current = [fakeDialog(20, true), fakeDialog(21, false)];
    harness.client.iterDialogs.mockImplementation(async function* () {
      yield* current;
    });

    await harness.driver.rpc('getDialogs', {});
    expect(harness.driver.isMuted(20)).toBe(true);
    expect(harness.driver.isMuted(21)).toBe(false);

    // The next read replaces the memory: a chat unmuted elsewhere clears.
    current = [fakeDialog(20, false)];
    await harness.driver.rpc('getDialogs', {});
    expect(harness.driver.isMuted(20)).toBe(false);

    // A batched read seeds it too — the boot read rides a batch.
    current = [fakeDialog(20, true)];
    await harness.driver.rpc('batch', { calls: [{ method: 'getDialogs', params: {} }] });
    expect(harness.driver.isMuted(20)).toBe(true);

    // The driver's own write folds through the echo it broadcasts.
    await harness.driver.rpc('setMuted', { chatId: 20, muted: false });
    expect(harness.driver.isMuted(20)).toBe(false);
    expect(seen).toContainEqual({ type: 'muted', chatId: 20, muted: false, muteUntil: null });
  });

  it('remembers which chats are blocked, from the one seed read and its own writes', async () => {
    const harness = fakeBundle();
    const seen: unknown[] = [];
    harness.driver.onEvent((event) => seen.push(event));

    const fakeUserDialog = (id: number) => ({
      peer: {
        id,
        displayName: `User ${id}`,
        username: null,
        photo: null,
        type: 'user',
        isBot: false,
        isSelf: false,
        isMin: false,
        raw: {},
      },
      lastMessage: null,
      unreadCount: 0,
      lastReadIngoing: 0,
      lastReadOutgoing: 0,
      isPinned: false,
      isMuted: false,
      isArchived: false,
    });
    harness.client.iterDialogs.mockImplementation(async function* () {
      yield fakeUserDialog(20);
      yield fakeUserDialog(21);
    });
    let blockedReads = 0;
    harness.client.call.mockImplementation(async (request: { _: string }) => {
      if (request._ === 'contacts.getBlocked') {
        blockedReads += 1;
        return { _: 'contacts.blocked', users: [{ id: 21 }] };
      }
      if (request._ === 'contacts.getStatuses') return [];
      if (request._ === 'contacts.block' || request._ === 'contacts.unblock') return true;
      return { pts: 10, ptsCount: 1 };
    });

    await harness.driver.rpc('getDialogs', {});
    expect(harness.driver.isBlocked(21)).toBe(true);
    expect(harness.driver.isBlocked(20)).toBe(false);

    // The seed is once per session: the next list read does not ask again.
    await harness.driver.rpc('getDialogs', {});
    expect(blockedReads).toBe(1);

    // The driver's own writes fold through the echo it broadcasts.
    await harness.driver.rpc('setBlocked', { chatId: 20, blocked: true });
    expect(harness.driver.isBlocked(20)).toBe(true);
    expect(seen).toContainEqual({ type: 'blocked', chatId: 20, blocked: true });
    await harness.driver.rpc('setBlocked', { chatId: 20, blocked: false });
    expect(harness.driver.isBlocked(20)).toBe(false);
  });

  it('leaves the muted memory alone when a dialog read fails or carries none', async () => {
    const harness = fakeBundle();
    harness.client.iterDialogs.mockImplementation(() => {
      throw new Error('unreadable');
    });

    // A failed batched read reports per call and seeds nothing.
    await harness.driver.rpc('batch', { calls: [{ method: 'getDialogs', params: {} }] });
    expect(harness.driver.isMuted(20)).toBe(false);

    // A batch whose outcome is not a dialog list seeds nothing either.
    await harness.driver.rpc('batch', { calls: [{ method: 'getMe', params: {} }] });
    expect(harness.driver.isMuted(20)).toBe(false);
  });

  it('relays a signalling packet to a call the update stream announced', async () => {
    const harness = fakeBundle();
    await harness.driver.isAuthorized();
    for (const listener of harness.rawListeners) listener(requested());

    const data = new Uint8Array([1, 2, 3]);
    await harness.driver.sendCallSignaling('1000', data);

    expect(harness.client.call).toHaveBeenCalledWith({
      _: 'phone.sendSignalingData',
      peer: { _: 'inputPhoneCall', id: Long.fromNumber(1000), accessHash: Long.fromNumber(555) },
      data,
    });
  });

  it('refuses to relay signalling for a call it does not know', async () => {
    const harness = fakeBundle();

    await expect(harness.driver.sendCallSignaling('404', new Uint8Array())).rejects.toThrow(EngineError);
  });

  it('delegates media reads and uploads with the peer id attached', async () => {
    const harness = fakeBundle();
    const download = { stream: new ReadableStream(), mime: 'image/jpeg' };
    const avatar = { mime: 'image/jpeg', bytes: new Uint8Array([1]), version: 'v1' };
    const message = { id: 7 };
    const messages = [{ id: 7 }, { id: 8 }];
    media.streamMessageMedia.mockResolvedValue(download);
    media.streamSticker.mockResolvedValue(download);
    media.readAvatar.mockResolvedValue(avatar);
    media.readAvatarVersion.mockResolvedValue('v1');
    upload.sendUploadedMedia.mockResolvedValue(message);
    upload.sendUploadedMediaGroup.mockResolvedValue(messages);

    await expect(harness.driver.streamMessageMedia(2, 3, { thumb: true })).resolves.toBe(download);
    await expect(harness.driver.streamSticker('42', true)).resolves.toBe(download);
    await expect(harness.driver.readAvatar(2, 'small')).resolves.toBe(avatar);
    await expect(harness.driver.readAvatarVersion(2, 'big')).resolves.toBe('v1');
    const spec = { chatId: 2, kind: 'document' as const, size: 4 };
    const group = { chatId: 2, items: [{ kind: 'document' as const, size: 1 }] };
    const body = new ReadableStream<Uint8Array>();
    await expect(harness.driver.sendUpload(spec, body)).resolves.toBe(message);
    await expect(harness.driver.sendUploadGroup(group, body)).resolves.toBe(messages);

    expect(media.streamMessageMedia).toHaveBeenCalledWith(
      harness.client,
      2,
      3,
      { thumb: true },
      MEDIA_WINDOW_BYTES,
      expect.anything(),
      expect.anything(),
    );
    expect(media.streamSticker).toHaveBeenCalledWith(harness.client, expect.anything(), '42', true);
    expect(media.readAvatar).toHaveBeenCalledWith(harness.client, 2, 'small');
    expect(media.readAvatarVersion).toHaveBeenCalledWith(harness.client, 2, 'big');
    expect(upload.sendUploadedMedia).toHaveBeenCalledWith(harness.client, spec, body, undefined);
    expect(upload.sendUploadedMediaGroup).toHaveBeenCalledWith(harness.client, group, body, undefined);
  });

  it('retries an avatar read once when Telegram rejects the peer', async () => {
    const harness = fakeBundle();
    const avatar = { mime: 'image/jpeg', bytes: new Uint8Array([1]), version: 'v1' };
    media.readAvatar
      .mockRejectedValueOnce(Object.assign(new Error('Telegram API error 400: CHANNEL_INVALID'), { text: 'CHANNEL_INVALID' }))
      .mockResolvedValueOnce(avatar);

    await expect(harness.driver.readAvatar(2, 'small')).resolves.toBe(avatar);
    expect(media.readAvatar).toHaveBeenCalledTimes(2);
  });

  it('heals an upload peer without replaying the spent body', async () => {
    const harness = fakeBundle();
    const refusal = Object.assign(new Error('Telegram API error 400: PEER_ID_INVALID'), { text: 'PEER_ID_INVALID' });
    upload.sendUploadedMedia.mockRejectedValueOnce(refusal);

    await expect(harness.driver.sendUpload({ chatId: 2, kind: 'document' as const, size: 4 }, new ReadableStream())).rejects.toBe(refusal);

    expect(upload.sendUploadedMedia).toHaveBeenCalledTimes(1);
  });

  it('heals an album upload peer without replaying the spent body', async () => {
    const harness = fakeBundle();
    const refusal = Object.assign(new Error('Telegram API error 400: PEER_ID_INVALID'), { text: 'PEER_ID_INVALID' });
    upload.sendUploadedMediaGroup.mockRejectedValueOnce(refusal);

    await expect(
      harness.driver.sendUploadGroup({ chatId: 2, items: [{ kind: 'document' as const, size: 1 }] }, new ReadableStream()),
    ).rejects.toBe(refusal);

    expect(upload.sendUploadedMediaGroup).toHaveBeenCalledTimes(1);
  });

  it('sets a profile photo through the helper and echoes the fresh profile', async () => {
    const harness = fakeBundle();
    const me = { id: 9, firstName: 'Ada', lastName: null, username: 'ada', phone: null, photo: 'tok-2' };
    profilePhoto.setProfilePhoto.mockResolvedValue({ me });
    const seen: unknown[] = [];
    harness.driver.onEvent((event) => seen.push(event));
    const body = new ReadableStream<Uint8Array>();

    await expect(harness.driver.sendProfilePhoto({ chatId: 9, size: 3 }, body)).resolves.toEqual({ me });
    expect(profilePhoto.setProfilePhoto).toHaveBeenCalledWith(harness.client, 9, body);
    expect(seen).toContainEqual({ type: 'me', me });
  });

  it('echoes a chat profile change from a chat photo upload', async () => {
    const harness = fakeBundle();
    const result = { chatId: -10_020, title: 'Announcements', photo: 'tok-1', chatProfile: true as const };
    profilePhoto.setProfilePhoto.mockResolvedValue(result);
    const seen: unknown[] = [];
    harness.driver.onEvent((event) => seen.push(event));

    await expect(harness.driver.sendProfilePhoto({ chatId: -10_020, size: 3 }, new ReadableStream())).resolves.toEqual(result);
    expect(seen).toContainEqual({ type: 'chat_profile', chatId: -10_020, title: 'Announcements', photo: 'tok-1' });
  });

  it('signs out on the server, clears the account state and drops the bundle', async () => {
    const harness = fakeBundle();
    await harness.driver.isAuthorized();
    for (const listener of harness.rawListeners) listener(requested());
    expect(harness.driver.hasActiveCall).toBe(true);

    await harness.driver.logout();

    expect(harness.client.logOut).toHaveBeenCalledTimes(1);
    expect(harness.base.destroy).toHaveBeenCalledTimes(1);
    expect(harness.driver.hasActiveCall).toBe(false);

    await harness.driver.connect();
    expect(harness.createBundle).toHaveBeenCalledTimes(2);
  });

  it('signs out a session that a failed wake left only in storage', async () => {
    const harness = fakeBundle({ authorized: true });
    await harness.driver.connect();
    await harness.driver.disconnect(); // pts undefined → the bundle is dropped
    await harness.driver.logout();
    expect(harness.client.logOut).toHaveBeenCalledTimes(1);
  });

  it('does not call Telegram when no session is stored', async () => {
    const harness = fakeBundle();

    await harness.driver.logout();

    expect(harness.client.logOut).not.toHaveBeenCalled();
  });

  it('signs in through the QR flow and forwards every callback to mtcute', async () => {
    const harness = fakeBundle();
    const onUrl = vi.fn();
    const onScanned = vi.fn();
    const onInvalidPassword = vi.fn();
    const waitForPassword = vi.fn(async () => 'hunter2');
    const abort = new AbortController();

    harness.client.signInQr.mockImplementation(async (callbacks: Record<string, unknown>) => {
      (callbacks.onUrlUpdated as (url: string, expires: Date) => void)('tg://login?token=abc', new Date(1_700_000_000_000));
      (callbacks.onQrScanned as () => void)();
      await (callbacks.password as () => Promise<string>)();
      (callbacks.invalidPasswordCallback as () => void)();
      return signedInUser();
    });

    const result = await harness.driver.signInQr({
      onUrl,
      onScanned,
      waitForPassword,
      onInvalidPassword,
      abortSignal: abort.signal,
    });

    expect(result).toMatchObject({ id: 1, firstName: 'Ada', phone: '15551234567' });
    expect(onUrl).toHaveBeenCalledWith('tg://login?token=abc', 1_700_000_000_000);
    expect(onScanned).toHaveBeenCalledOnce();
    expect(waitForPassword).toHaveBeenCalledOnce();
    expect(onInvalidPassword).toHaveBeenCalledOnce();
    expect(harness.client.signInQr).toHaveBeenCalledWith(expect.objectContaining({ abortSignal: abort.signal }));
  });

  it('keeps the phone login alive across a bad code and a bad password', async () => {
    const harness = fakeBundle();
    const codes = ['111111', '222222'];
    const passwords = ['wrong', 'right'];
    const onCodeSent = vi.fn();
    const onInvalidCode = vi.fn();
    const onInvalidPassword = vi.fn();

    harness.client.signIn
      .mockRejectedValueOnce(Object.assign(new Error('bad code'), { text: 'PHONE_CODE_INVALID' }))
      .mockRejectedValueOnce(Object.assign(new Error('password needed'), { text: 'SESSION_PASSWORD_NEEDED' }));
    harness.client.checkPassword
      .mockRejectedValueOnce(Object.assign(new Error('bad password'), { text: 'PASSWORD_HASH_INVALID' }))
      .mockResolvedValueOnce(signedInUser());

    const result = await harness.driver.signInPhone({
      phone: '15551234567',
      onCodeSent,
      waitForCode: async () => codes.shift() ?? '',
      onInvalidCode,
      waitForPassword: async () => passwords.shift() ?? '',
      onInvalidPassword,
      abortSignal: new AbortController().signal,
    });

    expect(result).toMatchObject({ id: 1, firstName: 'Ada' });
    expect(onCodeSent).toHaveBeenCalledWith('app');
    expect(onInvalidCode).toHaveBeenCalledOnce();
    expect(onInvalidPassword).toHaveBeenCalledOnce();
    expect(harness.client.sendCode).toHaveBeenCalledWith({
      phone: '15551234567',
      abortSignal: expect.any(AbortSignal),
    });
    expect(harness.client.signIn).toHaveBeenCalledTimes(2);
    expect(harness.client.checkPassword).toHaveBeenCalledTimes(2);
  });

  it('lets an unrelated phone-login failure escape', async () => {
    const harness = fakeBundle();
    harness.client.signIn.mockRejectedValueOnce(Object.assign(new Error('flood'), { text: 'FLOOD_WAIT_30' }));

    await expect(
      harness.driver.signInPhone({
        phone: '15551234567',
        onCodeSent: vi.fn(),
        waitForCode: async () => '111111',
        onInvalidCode: vi.fn(),
        waitForPassword: async () => 'password',
        onInvalidPassword: vi.fn(),
        abortSignal: new AbortController().signal,
      }),
    ).rejects.toThrow('flood');
  });

  it('lets an unrelated 2FA failure escape', async () => {
    const harness = fakeBundle();
    harness.client.signIn.mockRejectedValueOnce(Object.assign(new Error('password needed'), { text: 'SESSION_PASSWORD_NEEDED' }));
    harness.client.checkPassword.mockRejectedValueOnce(Object.assign(new Error('network'), { text: 'RPC_CALL_FAIL' }));

    await expect(
      harness.driver.signInPhone({
        phone: '15551234567',
        onCodeSent: vi.fn(),
        waitForCode: async () => '111111',
        onInvalidCode: vi.fn(),
        waitForPassword: async () => 'password',
        onInvalidPassword: vi.fn(),
        abortSignal: new AbortController().signal,
      }),
    ).rejects.toThrow('network');
  });
});
