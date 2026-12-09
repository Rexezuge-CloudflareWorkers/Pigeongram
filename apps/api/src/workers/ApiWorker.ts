import { AbstractEntrypointWorker } from '@pigeongram/backend-runtime/base';
import { configuredOrigins } from '@pigeongram/backend-services/session/origin';
import { readEngineConfig } from '@pigeongram/backend-services/session/config';
import { MAX_JSON_BODY_BYTES } from '@pigeongram/backend-services/session/http';
import { createApiApp } from '@rexezuge/http/hono';
import type { ApiApp } from '@rexezuge/http/hono';
import { accessConfigurationGuard, userAccessAuth } from '../app/access';
import { RATE_LIMITS } from '../app/rateLimits';
import { registerContractRoutes } from '../endpoints/contractRoutes';
import { registerRawRoutes } from '../endpoints/rawRoutes';

/**
The raw-body upload routes: the file's own bytes, with the query carrying
everything else. They are the only paths with a larger body ceiling and a
non-JSON content type. The profile-photo route shares the message
upload's streaming ceiling here; its own, far smaller, photo ceiling is
enforced by the shared parser at the edge and in the engine.
*/
const UPLOAD_PATH = /^\/user\/(?:upload(?:-group)?|profile-photo)$/;

/**
The worker's app: the kit's `createApiApp` and this repository's routes.

### The kit owns the order; this file owns what is mounted

```
request id + logger → security headers → hardening → hooks (Access configuration)
  → auth (/user/* only) → identity rate limits → routes
```

### What the kit's guards mean here

- **Methods:** `GET`, `HEAD` and `POST` only (the bridge uses nothing else); any
  other verb is a `405` with `Allow`.
- **Body ceiling:** 256 KiB (the engine's own JSON bound) on every path, and
  `UPLOAD_MAX_BYTES` on the raw-body upload routes alone. The cap counts a chunked
  upload as it streams; it never buffers it.
- **Content type:** JSON for every `/user/*` and `/api/*` mutation. The only
  exception is `allowByPath` on the raw-body upload routes, which take exactly
  `application/octet-stream` (the SPA sets it) and nothing else, JSON included.
  No guard is switched off anywhere.
- **Origin:** every `/user/*` mutation, and every WebSocket upgrade (the kit treats
  `Upgrade: websocket` as a mutation, so `/user/updates` is covered), must carry this
  origin or one listed in `ALLOWED_ORIGINS`/`PAGES_ORIGIN`. Nothing is excluded.
- **Headers:** the kit's closed set on every response, with `no-store` on the whole
  account plane. The worker returns no HTML, so the strict CSP never needs an
  inline-script allowance, and CORP stays `same-origin` everywhere (the SPA is
  served from the same origin as its API).
- **CORS:** none. The SPA is same-origin behind the Pages proxy.
- **Docs:** off. The worker is never routed publicly and the account API is not
  something to advertise.
- **Logging:** the kit's logger in **strict** redaction mode. This worker relays one
  person's Telegram traffic, so the log tail never receives an object, an error
  message or a stack, only primitives that still pass the key and pattern rules.
*/
function buildApp(): ApiApp<Env> {
  return createApiApp<Env>({
    logger: { redaction: { mode: 'strict' } },
    // The account plane carries the Access session and the account's data. The public
    // `/api/health` stays cacheable, which is why this is named rather than defaulted.
    sensitivePaths: ['/user/'],
    docs: false,
    hardening: {
      methods: ['GET', 'HEAD', 'POST'],
      maxBodyBytes: (env) => ({
        default: MAX_JSON_BODY_BYTES,
        paths: [{ match: UPLOAD_PATH, maxBytes: readEngineConfig(env).maxUploadBytes }],
      }),
      contentType: { allowByPath: [{ match: UPLOAD_PATH, allow: ['application/octet-stream'] }] },
      origin: { allowedOrigins: (env) => configuredOrigins(env) },
    },
    // A deployment with no verifier fails closed with a 503 that names the cause, before
    // the kit's authentication would answer a bare 401.
    hooks: { beforeAuth: [{ path: '/user/*', handler: accessConfigurationGuard }] },
    auth: { '/user/*': userAccessAuth() },
    rateLimits: RATE_LIMITS,
    routes: (_app, raw) => {
      registerContractRoutes(raw);
      registerRawRoutes(raw.hono);
    },
  });
}

/**
The API worker.

The class owns composition only; the app is built once, at construction. This
worker declares no cron trigger (the session engine's alarm is its cadence), so
there is no scheduled handler.
*/
export class ApiWorker extends AbstractEntrypointWorker {
  private readonly app = buildApp();

  protected async onRequest(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return this.app.fetch(request, env, ctx);
  }
}
