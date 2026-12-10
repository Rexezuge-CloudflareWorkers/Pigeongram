import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SignJWT, generateKeyPair } from 'jose';
import { resetRateLimitForTests } from '@rexezuge/http/testing';
import { accessJwks, forgeAccessJwt } from '@rexezuge/testing';
import worker from '@pigeongram/api';

const context = {} as ExecutionContext;

const audience = 'access-application-aud';
const ORIGIN = 'https://example.com';

let teamDomain: string;
let certsUrl: string;
let jwksFetches = 0;
let teamCounter = 0;

/**
A token shaped like the one Cloudflare Access forwards to the origin, signed by
the kit's test key (`forgeAccessJwt`).
*/
function accessToken(
  options: { issuer?: string; audience?: string; expiresInSeconds?: number; emailVerified?: boolean } = {},
): Promise<string> {
  return forgeAccessJwt({
    email: 'owner@example.com',
    aud: options.audience ?? audience,
    teamDomain: options.issuer ?? teamDomain,
    emailVerified: options.emailVerified,
    expiresInSeconds: options.expiresInSeconds,
  });
}

/**
A deployment with Access configured and the production environment, which is what
the template pins. Individual tests override one variable.
*/
function configured(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { ENVIRONMENT: 'production', TEAM_DOMAIN: teamDomain, POLICY_AUD: audience, ...extra };
}

async function call(path: string, env: Record<string, unknown> = {}, init?: RequestInit): Promise<Response> {
  return worker.fetch(new Request(`${ORIGIN}${path}`, init), env as unknown as CloudflareEnv, context);
}

/**
An authenticated, same-origin request: what the SPA sends.
*/
async function signedIn(path: string, env: Record<string, unknown>, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('cf-access-jwt-assertion', await accessToken());
  if (init.method === 'POST' && !headers.has('origin')) headers.set('origin', ORIGIN);
  return call(path, env, { ...init, headers });
}

/**
Calls the Access entry point with a valid assertion and returns its redirect
target.
*/
async function loginRedirect(next: string | null): Promise<string | null> {
  const query = next === null ? '' : `?next=${encodeURIComponent(next)}`;
  const response = await signedIn(`/user/login${query}`, configured());
  expect(response.status).toBe(302);
  return response.headers.get('location');
}

function exceptionType(body: unknown): string | undefined {
  return (body as { Exception?: { Type?: string } }).Exception?.Type;
}

beforeAll(async () => {
  await accessJwks();
});

beforeEach(() => {
  // The SDK caches JWKS resolvers per team domain for the isolate's lifetime;
  // a fresh domain per test keeps one test's keys out of the next one's cache.
  teamCounter += 1;
  teamDomain = `https://team-${teamCounter}.example.com`;
  certsUrl = `${teamDomain}/cdn-cgi/access/certs`;
  jwksFetches = 0;
  resetRateLimitForTests();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url !== certsUrl) throw new Error(`Unexpected fetch: ${url}`);
      jwksFetches += 1;
      return Response.json(await accessJwks(), { headers: { 'cache-control': 'max-age=60' } });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('worker entry', () => {
  it('serves /api/health without Access and lets it be cached', async () => {
    const response = await call('/api/health');
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ status: 'ok', service: 'telegram-web-client' });
    expect(response.headers.get('cache-control')).not.toBe('no-store');
  });

  it('does not keep the old /health alias', async () => {
    const response = await call('/health');
    expect(response.status).toBe(404);
    expect(exceptionType(await response.json())).toBe('NotFound');
  });

  it('does not expose account routes on the public /api plane', async () => {
    const response = await call('/api/state', configured());
    expect(response.status).toBe(404);
    expect(exceptionType(await response.json())).toBe('NotFound');
  });

  it('serves no API documentation', async () => {
    for (const path of ['/docs', '/openapi.json']) expect((await call(path, configured())).status).toBe(404);
  });

  it('sets the kit’s security headers, same-origin CORP and no CORS', async () => {
    const response = await call('/api/health');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('x-frame-options')).toBe('DENY');
    expect(response.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('keeps every account response out of shared caches, including a rejection', async () => {
    expect((await call('/user/state', configured())).headers.get('cache-control')).toBe('no-store');
    const rejected = await call('/user/rpc', configured(), { method: 'POST', body: '{}', headers: { 'content-type': 'text/plain' } });
    expect(rejected.status).toBe(415);
    expect(rejected.headers.get('cache-control')).toBe('no-store');
  });

  it('mints the request id itself and never reads it from the caller', async () => {
    const generated = await call('/api/health');
    expect(generated.headers.get('x-request-id')).toBeTruthy();

    const inbound = await call('/api/health', {}, { headers: { 'x-request-id': 'caller-chosen', 'x-correlation-id': 'caller-chosen' } });
    expect(inbound.headers.get('x-request-id')).not.toBe('caller-chosen');
  });

  it('401s /user/* without an Access assertion when configured', async () => {
    const response = await call('/user/state', configured());
    expect(response.status).toBe(401);
    expect(exceptionType(await response.json())).toBe('Unauthorized');
  });

  it('gates the Access entry point like the rest of /user/*', async () => {
    const response = await call('/user/login', configured());
    expect(response.status).toBe(401);
  });

  it('sends the Access entry point back into the SPA', async () => {
    await expect(loginRedirect(null)).resolves.toBe('/');
  });

  it('preserves a same-origin path through the Access login', async () => {
    await expect(loginRedirect('/chat/2')).resolves.toBe('/chat/2');
  });

  it('keeps a same-origin path with a query and a hash', async () => {
    await expect(loginRedirect('/chat/2/post/5?x=1#y')).resolves.toBe('/chat/2/post/5?x=1#y');
  });

  it('never redirects off-origin or back into the entry point', async () => {
    const rejected = [
      'https://evil.example',
      '//evil.example',
      String.raw`/\evil.example`,
      '/\r\nX-Test: 1',
      '/user/login',
      // URL normalization can produce a leading `//` from input that had none.
      '/.//evil.example',
      '/a/..//evil.example',
      '/%2e//evil.example',
      '/./\t/evil.example',
    ];
    for (const next of rejected) {
      await expect(loginRedirect(next)).resolves.toBe('/');
    }
  });

  it('503s /user/* when Access is not configured', async () => {
    const response = await call('/user/state', { ENVIRONMENT: 'production' });
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      Exception: { Type: 'access_config', Message: expect.any(String) as string },
    });
  });

  it('503s on a malformed Access configuration rather than running unauthenticated', async () => {
    for (const env of [
      { TEAM_DOMAIN: 'http://team.example.com', POLICY_AUD: audience },
      { TEAM_DOMAIN: 'https://team.example.com/path', POLICY_AUD: audience },
      { TEAM_DOMAIN: 'https://team.example.com', POLICY_AUD: 'one,two' },
    ]) {
      expect((await call('/user/state', { ENVIRONMENT: 'production', ...env })).status).toBe(503);
    }
  });

  it('lets a valid Access assertion through to the engine', async () => {
    const response = await signedIn('/user/state', configured());
    // The test env has no SESSION_ENGINE binding; reaching this 503 means the
    // request passed the Access gate.
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      Exception: { Type: 'unavailable', Message: expect.stringContaining('Session Engine Unreachable') as string },
    });
  });

  it.each([
    ['an expired assertion', { expiresInSeconds: -10 }],
    ['an assertion for an unverified address', { emailVerified: false }],
    ['an assertion issued for another Access application', { audience: 'some-other-aud' }],
    ['an assertion from another team domain', { issuer: 'https://other-team.cloudflareaccess.com' }],
  ])('rejects %s', async (_name, options) => {
    const token = await accessToken(options);
    const response = await call('/user/state', configured(), { headers: { 'cf-access-jwt-assertion': token } });
    expect(response.status).toBe(401);
  });

  it('rejects an assertion signed by an unknown key', async () => {
    const other = await generateKeyPair('RS256');
    const issuedAt = Math.floor(Date.now() / 1000);
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: 'RS256', kid: 'rexezuge-test-key' })
      .setIssuer(teamDomain)
      .setAudience(audience)
      .setIssuedAt(issuedAt)
      .setExpirationTime(issuedAt + 300)
      .sign(other.privateKey);
    const response = await call('/user/state', configured(), { headers: { 'cf-access-jwt-assertion': token } });
    expect(response.status).toBe(401);
  });

  it('caches the team JWKS across requests', async () => {
    await signedIn('/user/state', configured());
    await signedIn('/user/state', configured());
    expect(jwksFetches).toBe(1);
  });

  it('does not accept the retired query token on the socket route', async () => {
    const response = await call('/user/updates?token=secret', configured());
    expect(response.status).toBe(401);
  });
});

describe('the development bypass', () => {
  const bypass = { ACCESS_DEV_BYPASS: 'true', ACCESS_DEV_EMAIL: 'dev@example.com' };

  it('is honoured in a local environment', async () => {
    const response = await call('/user/state', { ...bypass, ENVIRONMENT: 'development' });
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      Exception: { Type: 'unavailable', Message: expect.stringContaining('Session Engine Unreachable') as string },
    });
  });

  it('fails closed when it has no dev identity', async () => {
    const response = await call('/user/state', { ACCESS_DEV_BYPASS: 'true', ENVIRONMENT: 'development' });
    expect(response.status).toBe(401);
  });

  it.each([['production'], ['staging'], ['prodcution'], [undefined]])(
    'is refused outside an allow-listed environment (%s)',
    async (environment) => {
      const response = await call('/user/state', { ...bypass, ...(environment !== undefined && { ENVIRONMENT: environment }) });
      expect(response.status).toBe(503);
      expect(exceptionType(await response.json())).toBe('access_config');
    },
  );

  it('is refused even when a valid assertion is presented', async () => {
    const response = await signedIn('/user/state', configured(bypass));
    expect(response.status).toBe(503);
  });
});

describe('request hardening', () => {
  it('rejects a cross-origin state-changing request', async () => {
    const response = await signedIn('/user/rpc', configured(), {
      method: 'POST',
      body: '{}',
      headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
    });
    expect(response.status).toBe(403);
    expect(exceptionType(await response.json())).toBe('Forbidden');
  });

  it('rejects a mutation that carries neither Origin nor Referer', async () => {
    const token = await accessToken();
    const response = await call('/user/rpc', configured(), {
      method: 'POST',
      body: '{}',
      headers: { 'cf-access-jwt-assertion': token, 'content-type': 'application/json' },
    });
    expect(response.status).toBe(403);
  });

  it('rejects a mutation the browser declares cross-site, whatever its Origin says', async () => {
    const response = await signedIn('/user/rpc', configured(), {
      method: 'POST',
      body: '{}',
      headers: { 'content-type': 'application/json', origin: ORIGIN, 'sec-fetch-site': 'cross-site' },
    });
    expect(response.status).toBe(403);
  });

  it('does not trust the Host header for the origin allow-list', async () => {
    const response = await signedIn('/user/rpc', configured(), {
      method: 'POST',
      body: '{}',
      headers: { 'content-type': 'application/json', origin: 'https://spoofed.example', host: 'spoofed.example' },
    });
    expect(response.status).toBe(403);
  });

  it('lets a same-origin state-changing request through', async () => {
    const response = await signedIn('/user/rpc', configured(), {
      method: 'POST',
      body: '{}',
      headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
    });
    expect(response.status).toBe(503);
  });

  it('trusts the configured Pages and extra origins, and only those', async () => {
    const env = configured({ PAGES_ORIGIN: 'http://localhost:5173', ALLOWED_ORIGINS: 'https://preview.example' });
    for (const origin of ['http://localhost:5173', 'https://preview.example']) {
      const response = await signedIn('/user/rpc', env, {
        method: 'POST',
        body: '{}',
        headers: { 'content-type': 'application/json', origin },
      });
      expect(response.status, origin).toBe(503);
    }
    const other = await signedIn('/user/rpc', env, {
      method: 'POST',
      body: '{}',
      headers: { 'content-type': 'application/json', origin: 'https://other.example' },
    });
    expect(other.status).toBe(403);
  });

  describe('the update socket', () => {
    const upgrade = {
      upgrade: 'websocket',
      connection: 'Upgrade',
      'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
      'sec-websocket-version': '13',
    };

    it('rejects an upgrade from another origin', async () => {
      const response = await signedIn('/user/updates', configured(), { headers: { ...upgrade, origin: 'https://evil.example' } });
      expect(response.status).toBe(403);
    });

    it('rejects an upgrade with no Origin or Referer', async () => {
      const response = await signedIn('/user/updates', configured(), { headers: upgrade });
      expect(response.status).toBe(403);
    });

    it('rejects a foreign-origin upgrade before authentication, by the kit’s guard alone', async () => {
      const response = await call('/user/updates', configured(), { headers: { ...upgrade, origin: 'https://evil.example' } });
      expect(response.status).toBe(403);
    });

    it('rejects a lower-case upgrade header and a Referer from another origin', async () => {
      const response = await signedIn('/user/updates', configured(), {
        headers: { ...upgrade, upgrade: 'WebSocket', referer: 'https://evil.example/page' },
      });
      expect(response.status).toBe(403);
    });

    it('applies the same allow-list as mutations: PAGES_ORIGIN and ALLOWED_ORIGINS in, others out', async () => {
      const env = configured({ PAGES_ORIGIN: 'http://localhost:5173', ALLOWED_ORIGINS: 'https://preview.example' });
      for (const origin of ['http://localhost:5173', 'https://preview.example']) {
        const response = await signedIn('/user/updates', env, { headers: { ...upgrade, origin } });
        expect(response.status, origin).toBe(503);
      }
      const other = await signedIn('/user/updates', env, { headers: { ...upgrade, origin: 'https://other.example' } });
      expect(other.status).toBe(403);
    });

    it('lets a same-origin upgrade through', async () => {
      const response = await signedIn('/user/updates', configured(), { headers: { ...upgrade, origin: ORIGIN } });
      expect(response.status).toBe(503);
    });
  });

  it('answers a verb the bridge does not use with 405 and Allow', async () => {
    for (const method of ['PUT', 'DELETE', 'PATCH']) {
      const response = await signedIn('/user/rpc', configured(), { method, body: '{}' });
      expect(response.status, method).toBe(405);
      expect(response.headers.get('allow')).toBe('GET, HEAD, POST');
    }
  });

  it('requires JSON on a mutation', async () => {
    const response = await signedIn('/user/rpc', configured(), {
      method: 'POST',
      body: 'method=getMe',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    });
    expect(response.status).toBe(415);
  });

  it('refuses a JSON body over the engine’s own bound before the engine is woken', async () => {
    const response = await signedIn('/user/rpc', configured(), {
      method: 'POST',
      body: '{}',
      headers: { 'content-type': 'application/json', 'content-length': String(256 * 1024 + 1) },
    });
    expect(response.status).toBe(413);
  });
});

describe('request logging', () => {
  it('never writes a credential, a cookie or a body to the log', async () => {
    const lines: string[] = [];
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        lines.push(args.map(String).join(' '));
      });
    }
    await call('/user/rpc?token=query-secret', configured(), {
      method: 'POST',
      body: JSON.stringify({ method: 'sendMessage', params: { text: 'private message content' } }),
      headers: {
        'content-type': 'application/json',
        origin: 'https://evil.example',
        authorization: 'Bearer bearer-secret',
        cookie: 'CF_Authorization=cookie-secret',
        'cf-access-jwt-assertion': 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ4In0.signature-secret',
      },
    });
    await signedIn('/user/state', configured());

    const output = lines.join('\n');
    expect(output.length).toBeGreaterThan(0);
    for (const secret of ['bearer-secret', 'cookie-secret', 'signature-secret', 'query-secret', 'private message content']) {
      expect(output).not.toContain(secret);
    }
  });
});

describe('rate limits', () => {
  const MEDIA = ['/user/file?chatId=1&messageId=1&thumb=1', '/user/avatar?chatId=1&size=small&v=1', '/user/sticker?documentId=1&thumb=1'];

  it('throttles the account plane beyond the configured budget', async () => {
    const env = configured({ RATE_LIMIT_PER_MINUTE: '1' });

    expect((await signedIn('/user/state', env)).status).toBe(503);

    const second = await signedIn('/user/state', env);
    expect(second.status).toBe(429);
    expect(second.headers.get('retry-after')).toBeTruthy();
    expect(exceptionType(await second.json())).toBe('RateLimited');
  });

  it('does not throttle media on the account plane budget', async () => {
    const env = configured({ RATE_LIMIT_PER_MINUTE: '1' });

    expect((await signedIn('/user/state', env)).status).toBe(503);
    expect((await signedIn('/user/state', env)).status).toBe(429);

    // The media routes draw on their own bucket: a spent account budget must
    // not turn an avatar or a thumbnail into a 429.
    for (const path of MEDIA) expect((await signedIn(path, env)).status, path).toBe(503);
  });

  it('does not spend the account budget on media requests', async () => {
    const env = configured({ RATE_LIMIT_PER_MINUTE: '1' });

    for (const path of MEDIA) expect((await signedIn(path, env)).status, path).toBe(503);

    expect((await signedIn('/user/state', env)).status).toBe(503);
    expect((await signedIn('/user/state', env)).status).toBe(429);
  });

  it('throttles the media plane beyond the configured media budget', async () => {
    const env = configured({ MEDIA_RATE_LIMIT_PER_MINUTE: '1' });

    expect((await signedIn(MEDIA[1]!, env)).status).toBe(503);

    const throttled = await signedIn(MEDIA[0]!, env);
    expect(throttled.status).toBe(429);
    expect(throttled.headers.get('retry-after')).toBeTruthy();
    expect(exceptionType(await throttled.json())).toBe('RateLimited');
  });

  it('does not charge an unauthenticated caller to the account', async () => {
    const env = configured({ RATE_LIMIT_PER_MINUTE: '1' });
    expect((await call('/user/state', env)).status).toBe(401);
    expect((await call('/user/state', env)).status).toBe(401);
    expect((await signedIn('/user/state', env)).status).toBe(503);
  });
});

/**
A stand-in for the Durable Object namespace. `fetchImpl` answers the forwarded
request, so the test can inspect exactly what the worker sent.
*/
function engineBinding(fetchImpl: (request: Request) => Promise<Response>): DurableObjectNamespace {
  return {
    idFromName: (name: string) => ({ toString: () => name }) as DurableObjectId,
    get: () => ({ fetch: fetchImpl }) as unknown as DurableObjectStub,
  } as unknown as DurableObjectNamespace;
}

/**
An engine that records every request it is sent and answers `{ ok: true }`.
*/
function recordingEngine(seen: Request[], answer: () => Response = () => Response.json({ ok: true })): Record<string, unknown> {
  return {
    SESSION_ENGINE: engineBinding(async (request) => {
      seen.push(request);
      return answer();
    }),
  };
}

function manifest(items: readonly Record<string, unknown>[]): string {
  return Buffer.from(JSON.stringify(items), 'utf8').toString('base64url');
}

const OCTET = { 'content-type': 'application/octet-stream' };

describe('upload pre-flight', () => {
  it.each([
    ['without the required query parameters', '/user/upload', '3', 400],
    ['whose content-length disagrees with the declared size', '/user/upload?chatId=2&kind=document&size=3', '4', 400],
    ['above the configured cap before forwarding it', '/user/upload?chatId=2&kind=document&size=104857601', '104857601', 413],
  ])('rejects an upload %s', async (_name, path, contentLength, status) => {
    const response = await signedIn(path, configured(), {
      method: 'POST',
      headers: { ...OCTET, 'content-length': contentLength },
      body: 'abc',
    });

    expect(response.status).toBe(status);
    if (status === 400) expect(exceptionType(await response.json())).toBe('validation');
  });

  it('forwards a valid single upload to the engine', async () => {
    const seen: Request[] = [];
    const env = { ...configured(), ...recordingEngine(seen, () => Response.json({ uploaded: true })) };

    const response = await signedIn('/user/upload?chatId=2&kind=document&size=3', env, {
      method: 'POST',
      headers: { ...OCTET, 'content-length': '3' },
      body: 'abc',
    });

    expect(response.status).toBe(200);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.method).toBe('POST');
  });

  it('applies the upload ceiling from UPLOAD_MAX_BYTES to the upload routes only', async () => {
    const env = configured({ UPLOAD_MAX_BYTES: '2' });
    const upload = await signedIn('/user/upload?chatId=2&kind=document&size=3', env, {
      method: 'POST',
      headers: { ...OCTET, 'content-length': '3' },
      body: 'abc',
    });
    expect(upload.status).toBe(413);
  });

  it('takes exactly application/octet-stream on an upload, and nothing else', async () => {
    const seen: Request[] = [];
    const env = { ...configured(), ...recordingEngine(seen) };
    for (const type of ['application/json', 'image/png', 'text/plain', 'multipart/form-data; boundary=x']) {
      const response = await signedIn('/user/upload?chatId=2&kind=document&size=3', env, {
        method: 'POST',
        headers: { 'content-type': type, 'content-length': '3' },
        body: 'abc',
      });
      expect(response.status, type).toBe(415);
    }
    expect(seen).toHaveLength(0);
  });

  it('keeps the JSON-only rule on every other path', async () => {
    const response = await signedIn('/user/rpc', configured(), {
      method: 'POST',
      headers: OCTET,
      body: '{}',
    });
    expect(response.status).toBe(415);
  });

  it('rejects an album without a manifest', async () => {
    const response = await signedIn('/user/upload-group?chatId=2', configured(), {
      method: 'POST',
      headers: { ...OCTET, 'content-length': '2' },
      body: 'ab',
    });

    expect(response.status).toBe(400);
    expect(exceptionType(await response.json())).toBe('validation');
  });

  it('rejects a profile photo above the photo ceiling before forwarding it', async () => {
    const tooBig = String(20 * 1024 * 1024 + 1);
    const response = await signedIn(`/user/profile-photo?chatId=9&size=${tooBig}`, configured(), {
      method: 'POST',
      headers: { ...OCTET, 'content-length': tooBig },
      body: 'abc',
    });

    expect(response.status).toBe(413);
  });

  it('rejects a profile photo without its query parameters', async () => {
    const response = await signedIn('/user/profile-photo', configured(), {
      method: 'POST',
      headers: { ...OCTET, 'content-length': '3' },
      body: 'abc',
    });

    expect(response.status).toBe(400);
    expect(exceptionType(await response.json())).toBe('validation');
  });

  it('forwards a valid profile photo to the engine, octet-stream only', async () => {
    const seen: Request[] = [];
    const env = { ...configured(), ...recordingEngine(seen, () => Response.json({ me: { id: 9 } })) };

    const response = await signedIn('/user/profile-photo?chatId=9&size=3', env, {
      method: 'POST',
      headers: { ...OCTET, 'content-length': '3' },
      body: 'abc',
    });
    expect(response.status).toBe(200);
    expect(seen).toHaveLength(1);

    const refused = await signedIn('/user/profile-photo?chatId=9&size=3', env, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': '3' },
      body: 'abc',
    });
    expect(refused.status).toBe(415);
    expect(seen).toHaveLength(1);
  });

  it('forwards a valid album upload to the engine', async () => {
    const seen: Request[] = [];
    const env = { ...configured(), ...recordingEngine(seen, () => Response.json({ uploaded: true })) };
    const encoded = manifest([
      { kind: 'document', size: 1 },
      { kind: 'document', size: 1 },
    ]);

    const response = await signedIn(`/user/upload-group?chatId=2&manifest=${encoded}`, env, {
      method: 'POST',
      headers: { ...OCTET, 'content-length': '2' },
      body: 'ab',
    });

    expect(response.status).toBe(200);
    expect(seen).toHaveLength(1);
  });
});

describe('engine forwarding', () => {
  it('stamps the edge’s request id on the engine request and keeps the response decorated', async () => {
    const seen: Request[] = [];
    const response = await signedIn(
      '/user/rpc',
      { ...configured(), ...recordingEngine(seen) },
      {
        method: 'POST',
        body: JSON.stringify({ method: 'getMe' }),
        headers: { 'content-type': 'application/json', 'x-correlation-id': 'caller-chosen' },
      },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true });
    const requestId = response.headers.get('x-request-id');
    expect(requestId).toBeTruthy();
    expect(seen[0]?.headers.get('x-correlation-id')).toBe(requestId);
    // A Durable Object subrequest response has immutable headers; the kit's headers still land on the rebuilt one.
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('forwards a socket upgrade with its headers intact', async () => {
    let upgrade: string | null = null;
    const env = {
      ...configured(),
      SESSION_ENGINE: engineBinding(async (request) => {
        upgrade = request.headers.get('upgrade');
        return new Response(null, { status: 200 });
      }),
    };

    const response = await signedIn('/user/updates', env, {
      headers: {
        origin: ORIGIN,
        upgrade: 'websocket',
        connection: 'Upgrade',
        'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
        'sec-websocket-version': '13',
      },
    });

    expect(response.status).toBe(200);
    expect(upgrade).toBe('websocket');
  });

  it('answers 503 when the engine itself fails', async () => {
    const env = {
      ...configured(),
      SESSION_ENGINE: engineBinding(async () => {
        throw new Error('engine down with a private detail');
      }),
    };

    const response = await signedIn('/user/state', env);

    expect(response.status).toBe(503);
    const body = JSON.stringify(await response.json());
    expect(body).toContain('Session Engine Unreachable');
    expect(body).not.toContain('private detail');
  });

  it('lets the engine answer an unknown path 404 and a wrong verb 405', async () => {
    const engine = engineBinding(async (request) => {
      const known = new URL(request.url).pathname === '/user/wake';
      return known ? new Response('{}', { status: 405 }) : new Response('{}', { status: 404 });
    });
    const env = { ...configured(), SESSION_ENGINE: engine };
    expect((await signedIn('/user/wake', env)).status).toBe(405);
    expect((await signedIn('/user/nothing', env)).status).toBe(404);
  });
});

describe('contract routes', () => {
  async function post(path: string, body: unknown, env: Record<string, unknown>): Promise<Response> {
    return signedIn(path, env, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
  }

  it('reads the engine snapshot through the contract', async () => {
    const seen: Request[] = [];
    const response = await signedIn('/user/state', {
      ...configured(),
      ...recordingEngine(seen, () => Response.json({ phase: 'unauthorized', authorized: false, me: null })),
    });
    expect(response.status).toBe(200);
    expect(seen[0]?.method).toBe('GET');
  });

  it('refuses a malformed login body at the edge, without waking the engine', async () => {
    const seen: Request[] = [];
    const env = { ...configured(), ...recordingEngine(seen) };
    for (const [path, body] of [
      ['/user/login/phone', {}],
      ['/user/login/phone', { phone: 42 }],
      ['/user/login/code', { code: '' }],
      ['/user/login/password', { password: 'x'.repeat(257) }],
      ['/user/push/subscribe', { endpoint: 'https://push.example/x' }],
      ['/user/push/unsubscribe', {}],
    ] as const) {
      const response = await post(path, body, env);
      expect(response.status, path).toBe(400);
    }
    expect(seen).toHaveLength(0);
  });

  it('forwards the validated body to the engine as JSON', async () => {
    const seen: Request[] = [];
    const env = { ...configured(), ...recordingEngine(seen) };

    expect((await post('/user/login/phone', { phone: '+15551234567' }, env)).status).toBe(200);
    expect(seen[0]?.headers.get('content-type')).toBe('application/json');
    await expect(seen[0]?.json()).resolves.toEqual({ phone: '+15551234567' });

    const subscription = { endpoint: 'https://push.example/x', keys: { p256dh: 'a', auth: 'b' }, expirationTime: null };
    expect((await post('/user/push/subscribe', subscription, env)).status).toBe(200);
    await expect(seen[1]?.json()).resolves.toEqual(subscription);
  });

  it('forwards the body-less login steps untouched (a browser sends `Content-Length: 0`)', async () => {
    const seen: Request[] = [];
    const env = { ...configured(), ...recordingEngine(seen) };
    for (const path of ['/user/login/qr', '/user/login/cancel', '/user/logout']) {
      const response = await signedIn(path, env, { method: 'POST', headers: { 'content-length': '0' } });
      expect(response.status, path).toBe(200);
    }
    expect(seen.map((request) => new URL(request.url).pathname)).toEqual(['/user/login/qr', '/user/login/cancel', '/user/logout']);
  });

  it('treats a body-less POST with no framing header as a body of unknown type and refuses it', async () => {
    const seen: Request[] = [];
    const response = await signedIn('/user/logout', { ...configured(), ...recordingEngine(seen) }, { method: 'POST' });
    expect(response.status).toBe(415);
    expect(seen).toHaveLength(0);
  });

  it('answers a wrong verb on a contract path through the engine, which says 405', async () => {
    const engine = engineBinding(async () => new Response('{}', { status: 405 }));
    const response = await signedIn(
      '/user/state',
      { ...configured(), SESSION_ENGINE: engine },
      { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } },
    );
    expect(response.status).toBe(405);
  });

  it('forwards the body-less wake untouched, like the body-less login steps', async () => {
    const seen: Request[] = [];
    const env = { ...configured(), ...recordingEngine(seen) };
    const response = await signedIn('/user/wake', env, { method: 'POST', headers: { 'content-length': '0' } });
    expect(response.status).toBe(200);
    expect(seen.map((request) => `${request.method} ${new URL(request.url).pathname}`)).toEqual(['POST /user/wake']);
  });

  it('refuses a bare wake POST with no framing header, like logout', async () => {
    const seen: Request[] = [];
    const response = await signedIn('/user/wake', { ...configured(), ...recordingEngine(seen) }, { method: 'POST' });
    expect(response.status).toBe(415);
    expect(seen).toHaveLength(0);
  });

  it('forwards the stats query to the engine untouched', async () => {
    const seen: Request[] = [];
    const env = { ...configured(), ...recordingEngine(seen) };
    const response = await signedIn('/user/stats?days=30', env);
    expect(response.status).toBe(200);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.method).toBe('GET');
    expect(new URL(seen[0]?.url ?? '').searchParams.get('days')).toBe('30');
  });

  it('refuses a stats window outside the documented range at the edge, without waking the engine', async () => {
    const seen: Request[] = [];
    const env = { ...configured(), ...recordingEngine(seen) };
    for (const path of ['/user/stats?days=0', '/user/stats?days=31', '/user/stats?days=abc']) {
      const response = await signedIn(path, env);
      expect(response.status, path).toBe(400);
    }
    expect(seen).toHaveLength(0);
  });

  it('answers a wrong verb on the wake contract path through the engine, which says 405', async () => {
    const engine = engineBinding(async () => new Response('{}', { status: 405 }));
    const response = await signedIn('/user/wake', { ...configured(), SESSION_ENGINE: engine });
    expect(response.status).toBe(405);
  });
});
