import { createDecipheriv, createECDH, generateKeyPairSync, hkdfSync, randomBytes } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MessageDto, UpdateEvent } from '../../packages/backend-services/src/types';
import { encryptNativePushPayload, fcmCredentials, fcmTokenOf, FcmSender } from '../../packages/backend-services/src/session/push-fcm';
import { PushNotifier } from '../../packages/backend-services/src/session/push-notifier';
import type { StoredPushSubscription } from '../../packages/backend-services/src/session/push-subscriptions';
import { parsePushSubscription } from '../../packages/backend-services/src/session/push-spec';

let scheduled: Promise<void>[] = [];

function nativeDevice() {
  const pair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = pair.privateKey.export({ format: 'jwk' }) as { d: string; x: string; y: string };
  const uncompressed = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]);
  const auth = randomBytes(16);
  const subscription: StoredPushSubscription = {
    endpoint: 'fcm:test-device-token',
    p256dh: uncompressed.toString('base64url'),
    auth: auth.toString('base64url'),
    createdAt: 0,
    lastUsedAt: 0,
    failures: 0,
  };
  return { subscription, uncompressed, auth, privateD: Buffer.from(jwk.d, 'base64url') };
}

/**
Opens the envelope independently of the engine.
*/
function decryptEnvelope(envelope: string, device: ReturnType<typeof nativeDevice>): unknown {
  const parsed = JSON.parse(envelope) as { v: number; ephemeral: string; iv: string; ciphertext: string };
  expect(parsed.v).toBe(1);
  const ephemeral = Buffer.from(parsed.ephemeral, 'base64url');
  const ecdh = createECDH('prime256v1');
  ecdh.setPrivateKey(device.privateD);
  const shared = ecdh.computeSecret(ephemeral);
  const info = Buffer.concat([Buffer.from('Pigeongram Native Push v1\0'), device.uncompressed]);
  const key = Buffer.from(hkdfSync('sha256', shared, device.auth, info, 32));
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(parsed.iv, 'base64url'));
  const ciphertext = Buffer.from(parsed.ciphertext, 'base64url');
  decipher.setAuthTag(ciphertext.subarray(-16));
  const plaintext = Buffer.concat([decipher.update(ciphertext.subarray(0, -16)), decipher.final()]);
  return JSON.parse(plaintext.toString('utf8'));
}

function message(id: number): UpdateEvent {
  return {
    type: 'new_message',
    message: { chatId: 1, id, outgoing: false, senderName: 'Ada', text: `Message ${id}` } as MessageDto,
  };
}

function requestBody(init: RequestInit): string {
  const { body } = init;
  if (typeof body === 'string') return body;
  if (body instanceof URLSearchParams) return body.toString();
  throw new Error('Expected a string or form body');
}

function serviceAccount() {
  const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return pair.privateKey.export({ format: 'pem', type: 'pkcs8' });
}

afterEach(() => {
  vi.useRealTimers();
  scheduled = [];
});

describe('native FCM subscriptions', () => {
  it('accepts an FCM token endpoint and refuses unsafe token shapes', () => {
    const device = nativeDevice();
    const base = {
      endpoint: device.subscription.endpoint,
      keys: { p256dh: device.subscription.p256dh, auth: device.subscription.auth },
    };
    expect(parsePushSubscription(base)).toEqual({ ...base, expirationTime: null });
    expect(() => parsePushSubscription({ ...base, endpoint: 'fcm:' })).toThrow();
    expect(() => parsePushSubscription({ ...base, endpoint: 'fcm:bad token' })).toThrow();
    expect(() => parsePushSubscription({ ...base, endpoint: `fcm:${'a'.repeat(1100)}` })).toThrow();
    expect(() => parsePushSubscription({ ...base, keys: { p256dh: 5, auth: device.subscription.auth } })).toThrow();
    expect(() => parsePushSubscription({ ...base, keys: { p256dh: device.subscription.p256dh, auth: 5 } })).toThrow();
  });

  it('encrypts a payload the Android key can decrypt', async () => {
    const device = nativeDevice();
    const envelope = await encryptNativePushPayload(JSON.stringify({ chatId: 1, title: 'Ada', body: 'Hello' }), device.subscription);
    expect(decryptEnvelope(envelope, device)).toEqual({ chatId: 1, title: 'Ada', body: 'Hello' });
  });

  it('skips malformed key material', async () => {
    const device = nativeDevice();
    await expect(encryptNativePushPayload('{}', { ...device.subscription, p256dh: 'not*base64' })).rejects.toThrow('malformed');
    await expect(encryptNativePushPayload('{}', { ...device.subscription, auth: 'not*base64' })).rejects.toThrow('malformed');
  });
});

describe('FCM delivery', () => {
  it('exchanges the service-account assertion and sends encrypted high-priority data', async () => {
    vi.useFakeTimers();
    const device = nativeDevice();
    const pem = serviceAccount();
    const fetch = vi.fn(async (url: string) => {
      if (url === 'https://oauth2.googleapis.com/token') {
        return Response.json({ access_token: 'google-token', expires_in: 3600 }, { status: 200 });
      }
      return new Response('{"name":"projects/test/messages/1"}', { status: 200 });
    });
    const notifier = new PushNotifier({
      env: {
        FCM_CLIENT_EMAIL: 'push@example.iam.gserviceaccount.com',
        FCM_PRIVATE_KEY: pem,
        FCM_PROJECT_ID: 'test-project',
      },
      subscriptions: {
        all: () => [device.subscription],
        remove: vi.fn(),
        noteFailure: vi.fn(() => 1),
      } as never,
      now: () => 1_700_000_000_000,
      schedule: (work) => {
        scheduled.push(work());
      },
      fetch: fetch as unknown as typeof globalThis.fetch,
    });

    notifier.offer(message(1));
    await vi.advanceTimersByTimeAsync(250);
    await Promise.all(scheduled.splice(0));

    expect(fetch).toHaveBeenCalledTimes(2);
    const [tokenUrl, tokenInit] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(tokenUrl).toBe('https://oauth2.googleapis.com/token');
    expect(requestBody(tokenInit)).toContain('grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer');
    const [sendUrl, sendInit] = fetch.mock.calls[1] as unknown as [string, RequestInit];
    expect(sendUrl).toBe('https://fcm.googleapis.com/v1/projects/test-project/messages:send');
    expect((sendInit.headers as Record<string, string>).Authorization).toBe('Bearer google-token');
    const body = JSON.parse(requestBody(sendInit)) as {
      message: { token: string; data: { payload: string }; android: { priority: string } };
    };
    expect(body.message.token).toBe('test-device-token');
    expect(body.message.android.priority).toBe('HIGH');
    expect(decryptEnvelope(body.message.data.payload, device)).toEqual({
      chatId: 1,
      title: 'Ada',
      body: 'Message 1',
    });
  });

  it('retries an expired access token once and returns the final refusal', async () => {
    const device = nativeDevice();
    const pem = serviceAccount();
    let sends = 0;
    const fetch = vi.fn(async (url: string) => {
      if (url === 'https://oauth2.googleapis.com/token') {
        return Response.json({ access_token: `token-${sends}`, expires_in: 3600 }, { status: 200 });
      }
      sends += 1;
      if (sends === 1) return new Response('{"error":{"status":"UNAUTHENTICATED"}}', { status: 401 });
      return new Response('{"error":{"details":[{"reason":"UNREGISTERED"}]}}', { status: 404 });
    });
    const sender = new FcmSender(
      {
        FCM_CLIENT_EMAIL: 'push@example.iam.gserviceaccount.com',
        FCM_PRIVATE_KEY: pem,
        FCM_PROJECT_ID: 'test-project',
      },
      () => 1_700_000_000_000,
      fetch as unknown as typeof globalThis.fetch,
    );
    const result = await sender.deliver('test-device-token', device.subscription, {
      chatId: 1,
      title: 'Ada',
      body: 'Hello',
    });

    expect(result.status).toBe(404);
    expect(sends).toBe(2);
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it('caches access tokens and retries a 403 once', async () => {
    const device = nativeDevice();
    const pem = serviceAccount();
    let tokenCalls = 0;
    let sends = 0;
    const fetch = vi.fn(async (url: string) => {
      if (url === 'https://oauth2.googleapis.com/token') {
        tokenCalls += 1;
        return Response.json({ access_token: `token-${tokenCalls}`, expires_in: 3600 }, { status: 200 });
      }
      sends += 1;
      if (sends === 1) return new Response('forbidden', { status: 403 });
      return new Response('{}', { status: 200 });
    });
    const sender = new FcmSender(
      {
        FCM_CLIENT_EMAIL: 'push@example.iam.gserviceaccount.com',
        FCM_PRIVATE_KEY: pem,
        FCM_PROJECT_ID: 'test-project',
      },
      () => 1_700_000_000_000,
      fetch as unknown as typeof globalThis.fetch,
    );
    const payload = { chatId: 1, title: 'Ada', body: 'Hello' };
    await expect(sender.deliver('test-device-token', device.subscription, payload)).resolves.toMatchObject({ status: 200, ok: true });
    await expect(sender.deliver('test-device-token', device.subscription, payload)).resolves.toMatchObject({ status: 200, ok: true });
    expect(tokenCalls).toBe(2);
    expect(sends).toBe(3);
  });

  it('reports token endpoint and signing failures without crashing the wake', async () => {
    const device = nativeDevice();
    const payload = { chatId: 1, title: 'Ada', body: 'Hello' };
    const pem = serviceAccount();
    const senderFor = (fetch: typeof globalThis.fetch, key = pem) =>
      new FcmSender(
        {
          FCM_CLIENT_EMAIL: 'push@example.iam.gserviceaccount.com',
          FCM_PRIVATE_KEY: key,
          FCM_PROJECT_ID: 'test-project',
        },
        () => 1_700_000_000_000,
        fetch,
      );

    await expect(
      senderFor(vi.fn(async () => new Response('not json', { status: 200 })) as unknown as typeof globalThis.fetch).deliver(
        'test-device-token',
        device.subscription,
        payload,
      ),
    ).rejects.toThrow('invalid JSON');
    await expect(
      senderFor(vi.fn(async () => Response.json({ expires_in: 3600 })) as unknown as typeof globalThis.fetch).deliver(
        'test-device-token',
        device.subscription,
        payload,
      ),
    ).rejects.toThrow('no access token');
    await expect(
      senderFor(vi.fn(async () => new Response('failed', { status: 500 })) as unknown as typeof globalThis.fetch).deliver(
        'test-device-token',
        device.subscription,
        payload,
      ),
    ).rejects.toThrow('token endpoint answered 500');
    await expect(
      senderFor(
        vi.fn(async () => Response.json({ access_token: 'token', expires_in: 3600 })) as unknown as typeof globalThis.fetch,
        'not base64 !!!',
      ).deliver('test-device-token', device.subscription, payload),
    ).rejects.toThrow('not base64');
    await expect(
      senderFor(
        vi.fn(async () => Response.json({ access_token: 'token', expires_in: 3600 })) as unknown as typeof globalThis.fetch,
        '-----BEGIN PRIVATE KEY----------END PRIVATE KEY-----',
      ).deliver('test-device-token', device.subscription, payload),
    ).rejects.toThrow('private key is empty');
    await expect(
      senderFor(
        vi.fn(async (url: string) => {
          if (url === 'https://oauth2.googleapis.com/token') {
            return Response.json({ access_token: 'token', expires_in: 3600 });
          }
          throw new Error('network down');
        }) as unknown as typeof globalThis.fetch,
      ).deliver('test-device-token', device.subscription, payload),
    ).rejects.toThrow('network down');
  });

  it('records a refused or unreachable FCM delivery as a subscription failure', async () => {
    const device = nativeDevice();
    const pem = serviceAccount();
    const noteFailure = vi.fn(() => 1);
    let mode: 'refuse' | 'offline' = 'refuse';
    const fetch = vi.fn(async (url: string) => {
      if (url === 'https://oauth2.googleapis.com/token') {
        return Response.json({ access_token: 'google-token', expires_in: 3600 }, { status: 200 });
      }
      if (mode === 'offline') throw new Error('network down');
      return new Response('bad request', { status: 400 });
    });
    const notifier = new PushNotifier({
      env: {
        FCM_CLIENT_EMAIL: 'push@example.iam.gserviceaccount.com',
        FCM_PRIVATE_KEY: pem,
        FCM_PROJECT_ID: 'test-project',
      },
      subscriptions: { all: () => [device.subscription], remove: vi.fn(), noteFailure } as never,
      now: () => 1_700_000_000_000,
      schedule: () => {},
      fetch: fetch as unknown as typeof globalThis.fetch,
    });
    notifier.offer(message(3));
    await notifier.flush();
    mode = 'offline';
    notifier.offer(message(4));
    await notifier.flush();
    expect(noteFailure).toHaveBeenCalledTimes(2);
    expect(noteFailure).toHaveBeenCalledWith(device.subscription.endpoint);
  });

  it('removes a native subscription when FCM reports the token unregistered', async () => {
    const device = nativeDevice();
    const pem = serviceAccount();
    const remove = vi.fn();
    const fetch = vi.fn(async (url: string) => {
      if (url === 'https://oauth2.googleapis.com/token') {
        return Response.json({ access_token: 'google-token', expires_in: 3600 }, { status: 200 });
      }
      return new Response('{"error":{"details":[{"errorCode":"UNREGISTERED"}]}}', { status: 404 });
    });
    const notifier = new PushNotifier({
      env: {
        FCM_CLIENT_EMAIL: 'push@example.iam.gserviceaccount.com',
        FCM_PRIVATE_KEY: pem,
        FCM_PROJECT_ID: 'test-project',
      },
      subscriptions: { all: () => [device.subscription], remove, noteFailure: vi.fn(() => 1) } as never,
      now: () => 1_700_000_000_000,
      schedule: () => {},
      fetch: fetch as unknown as typeof globalThis.fetch,
    });
    notifier.offer(message(2));
    await notifier.flush();
    expect(remove).toHaveBeenCalledWith(device.subscription.endpoint);
  });

  it('reports unconfigured and malformed FCM sender state', async () => {
    const device = nativeDevice();
    expect(fcmTokenOf('https://push.example')).toBeNull();
    expect(fcmTokenOf('fcm:')).toBeNull();
    expect(fcmCredentials({})).toBeNull();
    expect(
      fcmCredentials({
        FCM_CLIENT_EMAIL: ' push@example.iam.gserviceaccount.com ',
        FCM_PRIVATE_KEY: ' key ',
        FCM_PROJECT_ID: ' project ',
        FCM_TOKEN_URI: 'https://tokens.example',
      }),
    ).toEqual({
      clientEmail: 'push@example.iam.gserviceaccount.com',
      privateKey: 'key',
      projectId: 'project',
      tokenUri: 'https://tokens.example',
    });
    const sender = new FcmSender({}, () => 0);
    expect(sender.configured).toBe(false);
    await expect(sender.deliver('token', device.subscription, { chatId: 1, title: 'Ada', body: 'Hello' })).rejects.toThrow(
      'not configured',
    );
  });
});
