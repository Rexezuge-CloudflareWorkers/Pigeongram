import type { EngineStateDto } from '../types';
import type { AvatarCache } from './avatar-cache';
import type { EngineConfig } from './config';
import type { TelegramDriver } from './driver';
import type { LoginApi } from './login-api';
import { avatarResponse, fileResponse, profilePhotoResponse, stickerResponse, uploadGroupResponse, uploadResponse } from './media-routes';
import type { PushSubscriptions } from './push-subscriptions';
import type { StatsDto } from './stats';
import type { UpdatesSocketHub } from './socket-hub';

/**
One handler in the engine's route table.
*/
export type EngineRouteHandler = (request: Request, url: URL) => Response | Promise<Response>;

/**
The engine's HTTP surface as data.

A route is a verb and a path mapped to a handler, kept in one table rather
than a `switch` that has to stay in step with `ENGINE_PATHS` by hand. The
engine still owns the request lifecycle — the origin check, the correlation
id and the activity release — while this module only says which handler
answers which pair. Keeping it a pure function of its collaborators means the
table can be read, and cross-checked against `ENGINE_PATHS`, without building
a Durable Object.

`deps` is the narrow set of collaborators the handlers actually need, so the
module cannot reach into the engine's private state.
*/
export interface EngineRouteDeps {
  readonly env: CloudflareEnv;
  readonly config: EngineConfig;
  readonly driver: TelegramDriver;
  readonly avatars: AvatarCache;
  readonly hub: UpdatesSocketHub;
  readonly loginApi: LoginApi;
  readonly pushSubscriptions: PushSubscriptions;
  readonly stateSnapshot: () => Promise<EngineStateDto>;
  readonly logout: () => Promise<{ ok: true }>;
  readonly rpc: (request: Request) => Promise<unknown>;
  readonly stats: (url: URL) => StatsDto;
  readonly pushSubscribe: (request: Request) => Promise<{ ok: true }>;
  readonly pushUnsubscribe: (request: Request) => Promise<{ ok: true }>;
  readonly wake: () => Promise<unknown>;
}

/**
Builds the verb/path table the engine dispatches through.
*/
export function createEngineRoutes(deps: EngineRouteDeps): ReadonlyMap<string, EngineRouteHandler> {
  const { driver, config, avatars } = deps;
  return new Map<string, EngineRouteHandler>([
    ['GET /user/updates', (request) => deps.hub.accept(request, deps.env)],
    ['GET /user/state', async () => Response.json(await deps.stateSnapshot())],
    ['POST /user/login/qr', async () => Response.json(await deps.loginApi.startQr())],
    ['POST /user/login/phone', async (request) => Response.json(await deps.loginApi.startPhone(request))],
    ['POST /user/login/code', async (request) => Response.json(await deps.loginApi.submitCode(request))],
    ['POST /user/login/password', async (request) => Response.json(await deps.loginApi.submitPassword(request))],
    ['POST /user/login/cancel', async () => Response.json(await deps.loginApi.cancel())],
    ['POST /user/logout', async () => Response.json(await deps.logout())],
    ['POST /user/rpc', async (request) => Response.json(await deps.rpc(request))],
    ['POST /user/upload', (request, url) => uploadResponse(driver, request, url, config)],
    ['POST /user/upload-group', (request, url) => uploadGroupResponse(driver, request, url, config)],
    ['POST /user/profile-photo', (request, url) => profilePhotoResponse(driver, request, url, config)],
    ['POST /user/wake', async () => Response.json(await deps.wake())],
    ['POST /user/push/subscribe', async (request) => Response.json(await deps.pushSubscribe(request))],
    ['POST /user/push/unsubscribe', async (request) => Response.json(await deps.pushUnsubscribe(request))],
    ['GET /user/stats', (_request, url) => Promise.resolve(Response.json(deps.stats(url)))],
    ['GET /user/file', (request, url) => fileResponse(driver, request, url)],
    ['HEAD /user/file', (request, url) => fileResponse(driver, request, url)],
    ['GET /user/avatar', (request, url) => avatarResponse(driver, avatars, url, request.method)],
    ['HEAD /user/avatar', (request, url) => avatarResponse(driver, avatars, url, request.method)],
    ['GET /user/sticker', (_request, url) => stickerResponse(driver, url, 'GET')],
    ['HEAD /user/sticker', (_request, url) => stickerResponse(driver, url, 'HEAD')],
  ]);
}
