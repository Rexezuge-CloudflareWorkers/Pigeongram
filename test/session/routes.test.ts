import { describe, expect, it, vi } from 'vitest';
import { createEngineRoutes } from '../../packages/backend-services/src/session/routes';
import type { EngineRouteDeps } from '../../packages/backend-services/src/session/routes';

/**
The route table is data: every verb/path pair the engine serves maps to one
handler, and the two id-shaped media routes share the handler they must.
These cases pin the table itself, so a route is added or removed in one
reviewable place rather than in a `switch` whose arms drift.
*/

function deps(overrides: Partial<EngineRouteDeps> = {}): EngineRouteDeps {
  const ok = async (): Promise<{ ok: true }> => ({ ok: true });
  return {
    env: {} as CloudflareEnv,
    config: {
      wakeIntervalSeconds: 300,
      wakeIntervalMs: 300_000,
      maxUploadBytes: 100,
      mediaWindowBytes: 1024,
    } satisfies EngineRouteDeps['config'],
    driver: { streamMessageMedia: vi.fn() } as unknown as EngineRouteDeps['driver'],
    avatars: {} as EngineRouteDeps['avatars'],
    hub: { accept: vi.fn(async () => new Response('socket')) } as unknown as EngineRouteDeps['hub'],
    loginApi: {} as EngineRouteDeps['loginApi'],
    pushSubscriptions: {} as EngineRouteDeps['pushSubscriptions'],
    stateSnapshot: async () => ({ phase: 'unauthorized', authorized: false, me: null }),
    logout: ok,
    rpc: async () => ({}),
    stats: () => ({}) as never,
    pushSubscribe: ok,
    pushUnsubscribe: ok,
    wake: async () => ({}),
    ...overrides,
  };
}

function call(routes: ReturnType<typeof createEngineRoutes>, key: string, path: string): Promise<Response> {
  const handler = routes.get(key);
  if (handler === undefined) throw new Error(`No handler for ${key}`);
  const url = new URL(`https://session-engine.internal${path}`);
  return Promise.resolve(handler(new Request(url), url));
}

describe('createEngineRoutes', () => {
  it('maps every method/path pair the engine exposes', () => {
    expect([...createEngineRoutes(deps()).keys()].sort()).toEqual(
      [
        'GET /user/avatar',
        'GET /user/file',
        'GET /user/stats',
        'GET /user/sticker',
        'GET /user/state',
        'GET /user/updates',
        'HEAD /user/avatar',
        'HEAD /user/file',
        'HEAD /user/sticker',
        'POST /user/login/cancel',
        'POST /user/login/code',
        'POST /user/login/password',
        'POST /user/login/phone',
        'POST /user/login/qr',
        'POST /user/logout',
        'POST /user/profile-photo',
        'POST /user/push/subscribe',
        'POST /user/push/unsubscribe',
        'POST /user/rpc',
        'POST /user/upload',
        'POST /user/upload-group',
        'POST /user/wake',
      ].sort(),
    );
  });

  it('routes a profile photo upload through the driver with its parsed spec', async () => {
    const sendProfilePhoto = vi.fn(async () => ({ me: { id: 9 } }));
    const routes = createEngineRoutes(deps({ driver: { sendProfilePhoto } as unknown as EngineRouteDeps['driver'] }));
    const url = new URL('https://session-engine.internal/user/profile-photo?chatId=9&size=3');
    const handler = routes.get('POST /user/profile-photo');
    expect(handler).toBeDefined();

    const response = await handler!(new Request(url, { method: 'POST', headers: { 'content-length': '3' }, body: 'abc' }), url);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ me: { id: 9 } });
    expect(sendProfilePhoto).toHaveBeenCalledWith(expect.objectContaining({ chatId: 9, size: 3 }), expect.anything());
  });

  it('routes both media verbs through the file handler', async () => {
    const streamMessageMedia = vi.fn(async () => {
      throw Object.assign(new Error('reached the stream'), { status: 418 });
    });
    const routes = createEngineRoutes(deps({ driver: { streamMessageMedia } as unknown as EngineRouteDeps['driver'] }));

    for (const verb of ['GET', 'HEAD']) {
      await expect(call(routes, `${verb} /user/file`, '/user/file?chatId=2&messageId=3')).rejects.toMatchObject({
        status: 418,
      });
    }
    // The stream is the proof the request reached the handler rather than a
    // parameter check in front of it.
    expect(streamMessageMedia).toHaveBeenCalledTimes(2);
  });

  it('hands the update socket the environment it needs', async () => {
    const accept = vi.fn(async () => new Response('socket'));
    const routes = createEngineRoutes(deps({ hub: { accept } as unknown as EngineRouteDeps['hub'] }));
    const env = {} as CloudflareEnv;

    await expect(call(routes, 'GET /user/updates', '/user/updates')).resolves.toBeInstanceOf(Response);
    expect(accept).toHaveBeenCalledWith(expect.any(Request), env);
  });

  it('wraps a snapshot in JSON', async () => {
    const routes = createEngineRoutes(deps());
    const response = await call(routes, 'GET /user/state', '/user/state');
    expect(response.headers.get('content-type')).toContain('application/json');
    await expect(response.json()).resolves.toEqual({ phase: 'unauthorized', authorized: false, me: null });
  });
});
