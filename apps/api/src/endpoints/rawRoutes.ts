import { engineHandler } from './engine';
import { loginHandler } from './login';
import { profilePhotoHandler, uploadGroupHandler, uploadHandler } from './upload';
import type { Hono } from 'hono';
import type { FamilyEnv } from '@rexezuge/http/hono';

type RawHono = Hono<FamilyEnv<Env>>;

/**
The `/user` paths the edge names itself before the engine catch-all: the Access
entry point (answered here, never forwarded) and the raw-body uploads (which
validate at the edge first). Exported so a test can check each against the
engine's own path set.
*/
export const EDGE_ROUTE_PATHS = ['/user/login', '/user/upload', '/user/upload-group', '/user/profile-photo'] as const;

/**
The routes that are not contracts: the Access redirect, the uploads, and the
engine forwarder for everything else under `/user/*` (the RPC, the media and the
update socket, whose bodies and responses are not JSON documents).

Registered after the contracts, so a contract path never reaches the catch-all;
the engine itself answers an unknown path `404` and a known path with the wrong
verb `405`. There is deliberately no `/api/*` catch-all: the public plane must
never reach the account API.
*/
export function registerRawRoutes(hono: RawHono): void {
  hono.get('/user/login', loginHandler);
  hono.post('/user/upload', uploadHandler);
  hono.post('/user/upload-group', uploadGroupHandler);
  hono.post('/user/profile-photo', profilePhotoHandler);
  hono.all('/user/*', engineHandler);
}
