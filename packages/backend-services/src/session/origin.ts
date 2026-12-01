import { checkOrigin, isWebSocketUpgrade } from '@rexezuge/http';
import type { ServiceError } from '@rexezuge/errors';

/**
The bridge's CSRF boundary, on the kit's origin guard.

A browser request that carries the Access session is only acted on when its
`Origin` (or `Referer` fallback) names the request's own origin or one the
deployment lists. `checkOrigin` is the kit's: a mutation also fails when the
browser declares it cross-site (`Sec-Fetch-Site`), which never admits a
request on its own, and a mutation with neither header fails closed. The kit
treats a WebSocket upgrade (`Upgrade: websocket`, see `isWebSocketUpgrade`) as a mutation too, because
CORS does not cover a socket handshake, so the `/user/updates` upgrade is held
to the same rule without a wrapper.

The allow-list is the deployment's `ALLOWED_ORIGINS` and `PAGES_ORIGIN`. The
Pages Function forwards the browser's own URL, so the request's origin is the
public one and the list only matters for the Vite dev proxy and extra hosts.
The old `https://<Host>` fallback is gone: a client controls `Host`.

The worker edge enforces this through `createApiApp`'s hardening, and the
Durable Object repeats it (defence in depth), so a request that bypasses one
still fails at the other.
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
The rejection a request earns, or `null` when it may proceed. A safe-method
request that is not a WebSocket upgrade always proceeds.
*/
export function checkBridgeOrigin(request: Request, env: OriginEnv = {}): ServiceError | null {
  return checkOrigin(request, { allowedOrigins: configuredOrigins(env) });
}

/**
The rejection for a request that is about to become the update socket. The hub
accepts a socket whatever the request claims, so it is checked as the upgrade it
is even when the `Upgrade` header is missing: a caller cannot skip the check by
omitting the header.
*/
export function checkSocketOrigin(request: Request, env: OriginEnv = {}): ServiceError | null {
  if (isWebSocketUpgrade(request)) return checkBridgeOrigin(request, env);
  const headers = new Headers(request.headers);
  headers.set('upgrade', 'websocket');
  return checkBridgeOrigin(new Request(request.url, { method: 'GET', headers }), env);
}
