import { ENGINE_OBJECT_NAME } from '@pigeongram/backend-services';
import { EngineError } from '@pigeongram/backend-services/session/errors';
import { CORRELATION_ID_HEADER } from '@pigeongram/backend-runtime/constants';
import type { ApiContext } from '../types';

/**
Forward a `/user/*` request to the session engine.

The Durable Object hands out one event at a time, so this does as little as
possible: it copies the request, stamps the request id the engine logs with, and
returns the engine's response. The id is the kit's, minted at the edge (never read
from the caller), and it reaches the Durable Object as `x-correlation-id`. The
response is rebuilt because a Durable Object subrequest response has immutable
headers, and the kit's security headers are applied to it afterwards.

A contract route has already read and validated its body, so it passes that body
back in and the request is rebuilt from it; every other route forwards the
caller's request untouched (which is what keeps a socket upgrade intact).
*/
export async function forwardToEngine(c: ApiContext, options: { body?: unknown } = {}): Promise<Response> {
  const requestId = c.get('requestId');
  try {
    const id = c.env.SESSION_ENGINE.idFromName(ENGINE_OBJECT_NAME);
    const stub = c.env.SESSION_ENGINE.get(id);
    const request = options.body === undefined ? new Request(c.req.raw) : rebuildJsonRequest(c.req.raw, options.body);
    request.headers.set(CORRELATION_ID_HEADER, requestId);
    const response = await stub.fetch(request);
    await discardRequestBody(c.req.raw);
    return mutableResponse(response);
  } catch (error) {
    c.get('logger').error('worker.engine_unreachable', error instanceof Error ? error.name : typeof error);
    throw new EngineError('Session Engine Unreachable', 503, 'unavailable');
  }
}

/**
The caller's request with its body replaced by the validated one.

`content-length` is dropped so the runtime recomputes it for the re-serialized
body, and the type is set to JSON, which is what the engine's reader expects.
*/
function rebuildJsonRequest(original: Request, body: unknown): Request {
  const headers = new Headers(original.headers);
  headers.delete('content-length');
  headers.set('content-type', 'application/json');
  return new Request(original.url, { method: original.method, headers, body: JSON.stringify(body) });
}

function mutableResponse(response: Response): Response {
  const init: ResponseInit & { webSocket?: WebSocket | null } = {
    status: response.status,
    statusText: response.statusText,
    headers: new Headers(response.headers),
  };
  // A `101` carries the accepted socket; rebuilding the response without it
  // would answer the upgrade with an empty handshake.
  if (response.webSocket) init.webSocket = response.webSocket;
  return new Response(response.body, init);
}

/**
Drain a request body the Durable Object answered without consuming.

workerd reads the stream after the response when a Durable Object returns
without reading it (cloudflare/workerd#918); cancelling is what keeps that
read from surfacing as an unhandled rejection.
*/
async function discardRequestBody(request: Request): Promise<void> {
  try {
    await request.body?.cancel();
  } catch {
    // The body was consumed, aborted or never existed; nothing left to drain.
  }
}

/**
The catch-all handler: forward the caller's request untouched.
*/
export async function engineHandler(c: ApiContext): Promise<Response> {
  return forwardToEngine(c);
}
