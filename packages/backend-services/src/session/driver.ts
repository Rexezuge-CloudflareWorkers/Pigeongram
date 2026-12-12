import type { ConnectionState } from '@mtcute/core';
import type { MeDto, MessageDto, UpdateEvent } from '../types';
import type { EngineConfig } from './config';
import { readEngineConfig } from './config';
import { toMeDto } from './dto';
import { EngineError } from './errors';
import type { AvatarSize, MediaDownload, MessageMediaOptions } from './media';
import { readAvatar, readAvatarVersion, streamMessageMedia, streamSticker } from './media';
import type { AvatarImage } from './media';
import { MediaTargetCache } from './media-targets';
import { CallRegistry } from './call-registry';
import { sendCallSignaling } from './call-rpc';
import { log } from './log';
import type { ProfilePhotoSpec, UploadGroupSpec, UploadSpec } from './upload-spec';
import { setProfilePhoto } from './profile-photo';
import { sendUploadedMedia, sendUploadedMediaGroup } from './upload';
import { createMtBundle } from '@pigeongram/provider-clients/mtproto/client';
import type { MtBundle } from '@pigeongram/provider-clients/mtproto/client';
import type { TransactionalStorageLike } from '@pigeongram/provider-clients/mtproto/sqlite';
import { peerIdsIn, withPeerHeal, withPeerRetry } from './peers';
import { MutedChats } from './muted-chats';
import { signInByPhone } from './phone-login';
import { CATCH_UP_TIMEOUT_MS } from './policy';
import { dispatchRpc } from './rpc';
import { StickerRegistry } from './sticker-registry';
import { StoryMediaRegistry } from './story-media-registry';
import { UnreadAlbumLedger } from './unread-albums';
import { chatProfileEvent, meEvent } from './echo-events';
import { echoEvent, mapRawUpdate } from './updates';

import type { MtBundleFactory, PhoneLoginCallbacks, QrLoginCallbacks } from './driver-types';

export type { MtBundleFactory, PhoneLoginCallbacks, QrLoginCallbacks } from './driver-types';

/**
Owns the mtcute client for one Telegram account: constructs it lazily (so a
missing credential surfaces as a typed error, not a boot failure), exposes
the connect/disconnect lifecycle the wake cycle and the live session drive,
and turns raw updates into bridge events.

The bundle survives across `connect`/`disconnect` cycles; `logout` drops it
so the next login starts from an empty session.
*/
export class TelegramDriver {
  #bundle: MtBundle | null = null;
  readonly #listeners = new Set<(event: UpdateEvent | null) => void>();
  /**
  The album ledger: the unread album members the update stream delivered.
  It lives here because the driver sees every update and answers every
  bridge call, and the two ends have to agree on the unread counts.
  */
  readonly #albums: UnreadAlbumLedger;
  /**
  The calls the engine knows about, holding each call's access hash.
  */
  readonly #calls = new CallRegistry();
  /**
  The sticker documents the picker has seen, addressed by the decimal ids
  the bridge minted. It is memory-only: the pack identity in a send is the
  cold-start fallback after a restart.
  */
  readonly #stickers = new StickerRegistry();
  readonly #storyMedia = new StoryMediaRegistry(); // Story files by minted id: the one registry the RPC surface and file route share.
  /**
  The media locations recently streamed, so the many range requests of one
  video do not each pay a `getMessages` round trip.
  */
  readonly #mediaTargets = new MediaTargetCache();
  /**
  The calls that are up, by id.
  */
  #activeCalls = new Set<string>();
  /**
  The muted/blocked chats of this session — the push notifier's memory.
  */
  readonly #muted = new MutedChats();

  constructor(
    private readonly env: CloudflareEnv,
    private readonly storage: TransactionalStorageLike,
    private readonly createBundle: MtBundleFactory = createMtBundle,
    private readonly config: EngineConfig = readEngineConfig(env),
  ) {
    this.#albums = new UnreadAlbumLedger(storage.sql);
  }

  /**
  Whether a call is up.
  */
  get hasActiveCall(): boolean {
    return this.#activeCalls.size > 0;
  }

  /**
  Whether the chat is muted as far as this session knows. The push notifier
  asks before it spends a notification; an unknown chat reads as unmuted.
  */
  isMuted(chatId: number): boolean {
    return this.#muted.isMuted(chatId);
  }

  /**
  Whether the chat is blocked as far as this session knows. The push notifier
  asks before it spends a notification; an unknown chat reads as unblocked.
  */
  isBlocked(chatId: number): boolean {
    return this.#muted.isBlocked(chatId);
  }

  /**
  Subscribes to mapped updates. `null` marks a raw update the bridge has no
  event for — the soak counters still want to see it.
  */
  onEvent(listener: (event: UpdateEvent | null) => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  #ensure(): MtBundle {
    if (this.#bundle) return this.#bundle;
    const bundle = this.createBundle(this.env, this.storage);
    bundle.base.onRawUpdate.add((info) => {
      let mapped: UpdateEvent | null = null;
      try {
        mapped = mapRawUpdate(info, this.#calls);
      } catch (error) {
        // A mapping failure must never break mtcute's update machinery, but
        // it must leave a queryable line: otherwise a silently dropped event
        // looks like Telegram never sent one.
        log.warn('update.map_failed', { error });
        mapped = null;
      }
      if (mapped?.type === 'call') {
        // A call that is neither empty nor discarded is up and pins the
        // session; the id keeps a second call from releasing it.
        if (mapped.call.state === 'empty' || mapped.call.state === 'discarded') {
          this.#activeCalls.delete(mapped.call.id);
        } else {
          this.#activeCalls.add(mapped.call.id);
        }
      }
      this.#publish(mapped);
    });
    this.#bundle = bundle;
    return bundle;
  }

  /**
  Hands one event to the ledger and then to every listener.
  
  The ledger learns the albums from the stream and corrects the counts the
  bridge serves. Its failures stay as isolated as the listeners': an update
  must always reach the browser.
  */
  #publish(event: UpdateEvent | null): void {
    let corrected = event;
    if (corrected) {
      try {
        corrected = this.#albums.apply(corrected);
      } catch (error) {
        // Keep the uncorrected event rather than dropping it, and report why
        // the album ledger could not be applied.
        log.warn('update.ledger_failed', { error });
      }
    }
    this.#muted.fold(corrected);
    for (const listener of this.#listeners) {
      try {
        listener(corrected);
      } catch (error) {
        // Listener failures are isolated the same way, but the engine must
        // still be able to see one in Workers Logs.
        log.warn('update.listener_failed', { error });
      }
    }
  }

  /**
  Loads the storage (running mtcute's migrations on first use), no network.
  */
  async prepare(): Promise<void> {
    await this.#ensure().base.prepare();
  }

  /**
  Whether the storage holds a session; also warms the storage up.
  */
  async isAuthorized(): Promise<boolean> {
    const { base } = this.#ensure();
    await base.prepare();
    return (await base.storage.self.fetch()) !== null;
  }

  async signInQr(callbacks: QrLoginCallbacks): Promise<MeDto> {
    const { client } = this.#ensure();
    const user = await client.signInQr({
      onUrlUpdated: (url, expires) => callbacks.onUrl(url, expires.getTime()),
      onQrScanned: () => callbacks.onScanned(),
      password: () => callbacks.waitForPassword(),
      invalidPasswordCallback: () => callbacks.onInvalidPassword(),
      abortSignal: callbacks.abortSignal,
    });
    return toMeDto(user);
  }

  /**
  The phone-number path, in `phone-login.ts`: the driver owns the client
  and delegates the code loop.
  */
  async signInPhone(callbacks: PhoneLoginCallbacks): Promise<MeDto> {
    return signInByPhone(this.#ensure().client, callbacks);
  }

  async connect(): Promise<void> {
    await this.#ensure().base.connect();
  }

  /**
  Ends the connection and, if the updates manager never managed to establish
  a state, drops the bundle entirely.
  
  The second part is not optional: mtcute's updates loop restarts without
  backoff when the initial state fetch fails, and a client that was
  disconnected mid-fetch would keep failing it forever. A bundle that never
  caught up has nothing worth keeping — auth keys are written through, so the
  next connect rebuilds it from storage.
  */
  async disconnect(): Promise<void> {
    const bundle = this.#bundle;
    if (!bundle) return;
    await bundle.base.stopUpdatesLoop();
    await bundle.base.disconnect();
    if (bundle.base.destroyed || bundle.base.updates?.pts !== undefined) {
      return;
    }

    this.#bundle = null;
    try {
      await bundle.base.destroy();
    } catch {
      // Best effort; the DO owns the database, so a half-torn-down client
      // only wastes memory until it is collected.
    }
  }

  /**
  Replays missed updates: starts the updates loop (idempotent) and waits for
  the manager's catch-up to settle — `updating` → `connected` — with a
  timeout so a wake can never hang forever.
  
  Refuses to start on a disconnected client: mtcute's updates loop restarts
  without backoff when it cannot fetch the initial state, so the engine must
  never hand it a dead connection.
  
  The message mirrors mtcute's own wording so one search finds both throws,
  and the code marks the failure as retryable. It is diagnostic text only:
  the app-facing sentence is chosen where the failure is broadcast.
  */
  async catchUp(timeoutMs = CATCH_UP_TIMEOUT_MS): Promise<void> {
    const { base } = this.#ensure();
    if (!base.isConnected) {
      throw new EngineError('Not connected to any DC', 503, 'unavailable');
    }
    let catchingUp = false;
    const { promise: settled, resolve: settle } = Promise.withResolvers<void>();
    const handler = (state: ConnectionState): void => {
      if (state === 'updating') {
        catchingUp = true;
      } else if (state === 'connected' && catchingUp) {
        settle();
      }
    };
    base.onConnectionState.add(handler);
    const grace = setTimeout(() => {
      if (!catchingUp) settle();
    }, 3000);
    // The timeout only releases the race; it must not keep a `waitUntil`
    // event alive for the full 25 seconds after a fast, successful replay.
    let deadline: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<void>((resolve) => {
      deadline = setTimeout(resolve, timeoutMs);
    });
    try {
      await base.startUpdatesLoop();
      base.updates?.catchUp();
      await Promise.race([settled, timedOut]);
    } finally {
      clearTimeout(grace);
      if (deadline !== undefined) clearTimeout(deadline);
      base.onConnectionState.remove(handler);
    }
  }

  async rpc(method: string, params: unknown): Promise<unknown> {
    const { client } = this.#ensure();
    const result = await withPeerRetry(client, peerIdsIn(params), () =>
      dispatchRpc(client, method, params, this.#albums, this.#calls, this.#stickers, this.#muted, this.#storyMedia),
    );
    this.#muted.seed(method, result);
    // mtcute can turn a write's own update into a quiet pts step, so the raw
    // update listener never sees it and the other tabs would keep the old
    // state. The engine broadcasts the event the call implies; the tab that
    // asked folds its own result too, and both folds are keyed by id.
    const echo = echoEvent(method, result);
    if (echo) this.#publish(echo);
    return result;
  }

  async sendCallSignaling(callId: string, data: Uint8Array): Promise<void> {
    await sendCallSignaling(this.#ensure().client, this.#calls, callId, data);
  }

  async streamMessageMedia(chatId: number, messageId: number, options: MessageMediaOptions = {}): Promise<MediaDownload> {
    const { client } = this.#ensure();
    return withPeerRetry(client, [chatId], () =>
      streamMessageMedia(client, chatId, messageId, options, this.config.mediaWindowBytes, this.#mediaTargets, this.#storyMedia),
    );
  }

  /**
  Streams one sticker the picker read, by the document id the bridge minted.
  */
  async streamSticker(documentId: string, preview: boolean): Promise<MediaDownload> {
    const { client } = this.#ensure();
    return streamSticker(client, this.#stickers, documentId, preview);
  }

  /**
  Reads a profile photo whole, with the version token that identifies it.
  */
  async readAvatar(chatId: number, size: AvatarSize): Promise<AvatarImage> {
    const { client } = this.#ensure();
    return withPeerRetry(client, [chatId], () => readAvatar(client, chatId, size));
  }

  async readAvatarVersion(chatId: number, size: AvatarSize): Promise<string | null> {
    const { client } = this.#ensure();
    return withPeerRetry(client, [chatId], () => readAvatarVersion(client, chatId, size));
  }

  async sendUpload(spec: UploadSpec, body: ReadableStream<Uint8Array>, signal?: AbortSignal): Promise<MessageDto> {
    const { client } = this.#ensure();
    return withPeerHeal(client, [spec.chatId], () => sendUploadedMedia(client, spec, body, signal));
  }

  async sendUploadGroup(spec: UploadGroupSpec, body: ReadableStream<Uint8Array>, signal?: AbortSignal): Promise<MessageDto[]> {
    const { client } = this.#ensure();
    return withPeerHeal(client, [spec.chatId], () => sendUploadedMediaGroup(client, spec, body, signal));
  }

  /**
  Sets a profile photo from a raw-body upload. The route is not an RPC, so
  the echo the change implies is published here rather than by `rpc`: the
  fresh profile (the account's own, or the chat's token) reaches the other
  tabs and the engine's stored snapshot exactly as an RPC write's echo
  would. The body is single-use, so the peer heal runs before it is read
  and a refused call returns instead of retrying, like every upload.
  */
  async sendProfilePhoto(spec: ProfilePhotoSpec, body: ReadableStream<Uint8Array>): Promise<unknown> {
    const { client } = this.#ensure();
    const result = await withPeerHeal(client, [spec.chatId], () => setProfilePhoto(client, spec.chatId, body));
    const echo = 'me' in result ? meEvent(result) : chatProfileEvent(result);
    if (echo) this.#publish(echo);
    return result;
  }

  /**
  Signs out on the server, then drops this driver's client entirely. A client a
  failed wake dropped is rebuilt from storage first: the auth key is still
  there.
  */
  async logout(): Promise<void> {
    const hadBundle = this.#bundle !== null;
    const signedIn = hadBundle || (await this.isAuthorized());
    const bundle = this.#ensure();
    this.#bundle = null;
    try {
      await (signedIn ? bundle.client.logOut() : Promise.resolve());
    } finally {
      // The album ledger described the account that just signed out; its chat
      // ids mean nothing to whoever signs in next. The same goes for the
      // calls it knew about.
      this.#albums.clear();
      this.#calls.clear();
      this.#stickers.clear();
      this.#storyMedia.clear();
      this.#mediaTargets.clear();
      this.#activeCalls.clear();
      this.#muted.clear();
      try {
        await bundle.base.destroy();
      } catch {
        // The session is already revoked server-side; teardown is best-effort.
      }
    }
  }
}
