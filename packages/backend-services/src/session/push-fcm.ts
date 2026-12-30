/**
The native Android push transport.

FCM carries the already-encrypted notification to the app's Firebase
Messaging service, which decrypts it with a P-256 key the app keeps in its
own storage. The engine must not see a Google service account in the app:
the deployment's service-account secret stays in the Worker, as the VAPID
private key does for Web Push.

The subscription shape is the Web Push one with an `fcm:<token>` endpoint.
The app's `p256dh`/`auth` fields are its public P-256 point and a 16-byte
HKDF salt, so the storage table needs no migration and one row limit covers
both transports.
*/

import type { PushNotificationPayload } from '../types';
import { base64UrlToBytes, bytesToBase64Url, concatBytes, pushText } from './push-encoding';

const FCM_PREFIX = 'fcm:';
const NATIVE_PUSH_INFO = pushText('Pigeongram Native Push v1\0');
const GOOGLE_TOKEN_URI = 'https://oauth2.googleapis.com/token';
const FIREBASE_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const TOKEN_LIFETIME_SECONDS = 3600;
const TOKEN_EARLY_REFRESH_MS = 60_000;

export interface FcmEnv {
  /**
  The service account's `client_email`. Supplied with the other two as a
  Worker secret; absent means native push is not configured.
  */
  readonly FCM_CLIENT_EMAIL?: string;
  /**
  The service account's PEM PKCS#8 private key.
  */
  readonly FCM_PRIVATE_KEY?: string;
  /**
  The Firebase project id, which names the FCM v1 project in the URL.
  */
  readonly FCM_PROJECT_ID?: string;
  /**
  Optional token endpoint override for tests and private emulators.
  */
  readonly FCM_TOKEN_URI?: string;
}

export interface FcmCredentials {
  readonly clientEmail: string;
  readonly privateKey: string;
  readonly projectId: string;
  readonly tokenUri: string;
}

export interface StoredKeyedSubscription {
  readonly p256dh: string;
  readonly auth: string;
}

export function isFcmEndpoint(endpoint: string): boolean {
  return endpoint.startsWith(FCM_PREFIX);
}

/**
The token a stored FCM endpoint names, or null when the marker is malformed.
*/
export function fcmTokenOf(endpoint: string): string | null {
  if (!isFcmEndpoint(endpoint)) return null;
  const token = endpoint.slice(FCM_PREFIX.length);
  return token.length > 0 ? token : null;
}

export function fcmCredentials(env: FcmEnv): FcmCredentials | null {
  const clientEmail = env.FCM_CLIENT_EMAIL?.trim();
  const privateKey = env.FCM_PRIVATE_KEY?.trim();
  const projectId = env.FCM_PROJECT_ID?.trim();
  if (!clientEmail || !privateKey || !projectId) return null;
  return {
    clientEmail,
    privateKey,
    projectId,
    tokenUri: env.FCM_TOKEN_URI?.trim() || GOOGLE_TOKEN_URI,
  };
}

/**
Encrypts one notification for the Android app.

Envelope: JSON `{ v: 1, ephemeral, iv, ciphertext }`, all binary fields
base64url. The symmetric key is HKDF-SHA256 of the ephemeral P-256 ECDH
secret with the subscription's `auth` as salt, bound to the app's public
point. AES-256-GCM authenticates the payload; a wrong or stale key produces
no notification instead of leaking ciphertext into the shade.
*/
export async function encryptNativePushPayload(
  payload: string,
  subscription: StoredKeyedSubscription,
  subtle: SubtleCrypto = crypto.subtle,
): Promise<string> {
  const uaPublicKey = base64UrlToBytes(subscription.p256dh);
  const authSecret = base64UrlToBytes(subscription.auth);
  if (!uaPublicKey || !authSecret) throw new Error('Native push subscription keys are malformed');

  const ephemeral = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const ephemeralPublicKey = new Uint8Array(await subtle.exportKey('raw', ephemeral.publicKey));
  const uaKey = await subtle.importKey('raw', uaPublicKey as BufferSource, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const sharedSecret = new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: uaKey }, ephemeral.privateKey, 256));
  const keyBytes = await hkdf(sharedSecret, authSecret, concatBytes(NATIVE_PUSH_INFO, uaPublicKey), 32, subtle);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const aesKey = await subtle.importKey('raw', keyBytes as BufferSource, 'AES-GCM', false, ['encrypt']);
  const ciphertext = new Uint8Array(
    await subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, aesKey, pushText(payload) as BufferSource),
  );
  return JSON.stringify({
    v: 1,
    ephemeral: bytesToBase64Url(ephemeralPublicKey),
    iv: bytesToBase64Url(iv),
    ciphertext: bytesToBase64Url(ciphertext),
  });
}

export interface FcmDelivery {
  readonly status: number;
  readonly ok: boolean;
  readonly body: string;
}

/**
Sends one encrypted notification through FCM.

The service-account assertion is cached in the Durable Object's memory and
refreshed a minute before Google's stated expiry. A 401/403 clears the cached
token and retries once, so a rotation or clock skew does not silently stop
notifications until the next wake.
*/
export class FcmSender {
  private token: string | null = null;
  private tokenExpiresAt = 0;
  private tokenPromise: Promise<string> | null = null;
  private readonly credentials: FcmCredentials | null;
  private readonly fetchImpl: typeof fetch;

  constructor(
    env: FcmEnv,
    private readonly now: () => number = Date.now,
    fetchImpl?: typeof fetch,
  ) {
    this.credentials = fcmCredentials(env);
    this.fetchImpl = fetchImpl ?? fetch.bind(globalThis);
  }

  get configured(): boolean {
    return this.credentials !== null;
  }

  /**
  Encrypts for one subscription and sends it. The subscription's key
  material never enters the notification payload itself.
  */
  async deliver(token: string, subscription: StoredKeyedSubscription, payload: PushNotificationPayload): Promise<FcmDelivery> {
    const credentials = this.credentials;
    if (!credentials) throw new Error('FCM is not configured');
    const envelope = await encryptNativePushPayload(JSON.stringify(payload), subscription);
    return this.sendRaw(credentials, token, envelope);
  }

  private async sendRaw(credentials: FcmCredentials, token: string, envelope: string): Promise<FcmDelivery> {
    let accessToken = await this.accessToken(credentials);
    try {
      return await this.postMessageWithToken(credentials, token, envelope, accessToken);
    } catch (error) {
      if (!(error instanceof FcmHttpError) || (error.status !== 401 && error.status !== 403)) throw error;
      this.token = null;
      this.tokenExpiresAt = 0;
      accessToken = await this.accessToken(credentials);
      return this.postMessageWithToken(credentials, token, envelope, accessToken);
    }
  }

  private async postMessageWithToken(
    credentials: FcmCredentials,
    token: string,
    envelope: string,
    accessToken: string,
  ): Promise<FcmDelivery> {
    const url = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(credentials.projectId)}/messages:send`;
    const response = await this.fetchImpl(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        message: {
          token,
          data: { payload: envelope },
          android: { priority: 'HIGH' },
        },
      }),
    });
    const body = await response.text();
    if (response.status === 401 || response.status === 403) throw new FcmHttpError(response.status, body);
    return { status: response.status, ok: response.ok, body };
  }

  private async accessToken(credentials: FcmCredentials): Promise<string> {
    const now = this.now();
    if (this.token && now < this.tokenExpiresAt - TOKEN_EARLY_REFRESH_MS) return this.token;
    if (this.tokenPromise) return this.tokenPromise;
    this.tokenPromise = this.fetchAccessToken(credentials);
    try {
      return await this.tokenPromise;
    } finally {
      this.tokenPromise = null;
    }
  }

  private async fetchAccessToken(credentials: FcmCredentials): Promise<string> {
    const nowSeconds = Math.floor(this.now() / 1000);
    const assertion = await signServiceJwt(
      {
        iss: credentials.clientEmail,
        scope: FIREBASE_SCOPE,
        aud: credentials.tokenUri,
        iat: nowSeconds,
        exp: nowSeconds + TOKEN_LIFETIME_SECONDS,
      },
      credentials.privateKey,
    );
    const response = await this.fetchImpl(credentials.tokenUri, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }).toString(),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`FCM token endpoint answered ${response.status}`);
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error('FCM token endpoint returned invalid JSON');
    }
    const record = parsed as { access_token?: unknown; expires_in?: unknown };
    if (typeof record.access_token !== 'string' || record.access_token.length === 0) {
      throw new Error('FCM token endpoint returned no access token');
    }
    const expiresIn = typeof record.expires_in === 'number' && Number.isFinite(record.expires_in) ? record.expires_in : 3600;
    this.token = record.access_token;
    this.tokenExpiresAt = this.now() + expiresIn * 1000;
    return this.token;
  }
}

class FcmHttpError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
  ) {
    super(`FCM answered ${status}`);
  }
}

interface ServiceClaims {
  readonly iss: string;
  readonly scope: string;
  readonly aud: string;
  readonly iat: number;
  readonly exp: number;
}

async function signServiceJwt(claims: ServiceClaims, privateKeyPem: string): Promise<string> {
  const der = pemToDer(privateKeyPem);
  const key = await crypto.subtle.importKey('pkcs8', der as BufferSource, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const header = bytesToBase64Url(pushText(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const body = bytesToBase64Url(pushText(JSON.stringify(claims)));
  const signingInput = `${header}.${body}`;
  const signature = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, pushText(signingInput) as BufferSource));
  return `${signingInput}.${bytesToBase64Url(signature)}`;
}

function pemToDer(pem: string): Uint8Array {
  const compact = pem.replaceAll('-----BEGIN PRIVATE KEY-----', '').replaceAll('-----END PRIVATE KEY-----', '').replaceAll(/\s+/g, '');
  if (!compact) throw new Error('FCM private key is empty');
  let binary: string;
  try {
    binary = atob(compact);
  } catch {
    throw new Error('FCM private key is not base64');
  }
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function hkdf(inputKey: Uint8Array, salt: Uint8Array, info: Uint8Array, length: number, subtle: SubtleCrypto): Promise<Uint8Array> {
  const base = await subtle.importKey('raw', inputKey as BufferSource, 'HKDF', false, ['deriveBits']);
  const derived = await subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: salt as BufferSource, info: info as BufferSource },
    base,
    length * 8,
  );
  return new Uint8Array(derived);
}
