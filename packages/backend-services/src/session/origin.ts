import { checkOrigin } from '@rexezuge/http';
import type { ServiceError } from '@rexezuge/errors';

/**
The bridge's CSRF boundary, on the kit's origin guard.

A browser request that carries the Access session is only acted on when its
`Origin` (or `Referer` fallback) names the request's own origin or one the
deployment lists. `checkOrigin` is the kit's: a mutation also fails when the
browser declares it cross-site (`Sec-Fetch-Site`), which never admits a
request on its own, and a mutation with neither header fails closed.

Two things stay local because the kit's guard is for mutations only:

- the `/user/updates` socket upgrade is a `GET`, but a cross-origin page must
  not be able to open the account's update stream either, so it is checked as
  the mutation it is;
- the allow-list is the deployment's `ALLOWED_ORIGINS` and `PAGES_ORIGIN`. The
  Pages Function forwards the browser's own URL, so the request's origin is the
  public one and the list only matters for the Vite dev proxy and extra hosts.
  The old `https://<Host>` fallback is gone: a client controls `Host`.

The worker edge enforces this through `createApiApp`'s hardening and a hook for
the socket, and the Durable Object repeats it, so a request that bypasses one
still fails at the other.

TODO(sdk): `originGuard` should treat a WebSocket upgrade (`GET` with `Upgrade:
websocket`) as a mutation, so this wrapper and its edge hook can go.
*/

export interface OriginEnv {
  readonly ALLOWED_ORIGINS?: string;
  readonly PAGES_ORIGIN?: string;
}

/**
The deployment's trusted origins besides the request's own. Unparseable
entries are dropped by the kit's guard.
*/
export function configuredOrigins(env: OriginEnv): string[] {
  return [env.ALLOWED_ORIGINS ?? '', env.PAGES_ORIGIN ?? '']
    .join(',')
    .split(',')
    .map((value) => value.trim())
    .filter((value) => value !== '');
}

/**
Whether the request is the account's update socket upgrade.
*/
export function isSocketUpgrade(request: Request): boolean {
  return request.method === 'GET' && new URL(request.url).pathname === '/user/updates';
}

/**
The rejection a request earns, or `null` when it may proceed. A safe-method
request that is not the socket upgrade always proceeds.
*/
export function checkBridgeOrigin(request: Request, env: OriginEnv = {}): ServiceError | null {
  const guarded = isSocketUpgrade(request) ? new Request(request.url, { method: 'POST', headers: request.headers }) : request;
  return checkOrigin(guarded, { allowedOrigins: configuredOrigins(env) });
}
