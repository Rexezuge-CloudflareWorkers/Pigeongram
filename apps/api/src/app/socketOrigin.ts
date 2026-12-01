import { checkBridgeOrigin, isSocketUpgrade } from '@pigeongram/backend-services/session/origin';
import type { FamilyMiddleware } from '@rexezuge/http/hono';

/**
The origin guard for the update socket.

The kit's origin guard covers mutating methods, and the `/user/updates` upgrade
is a `GET`, so on its own a cross-origin page could still open the account's
update stream with the caller's Access session. This hook checks that one request
with the same rule (`checkBridgeOrigin`, the kit's `checkOrigin` underneath) that
the Durable Object repeats. It is an addition to the kit's guard, not an
exception to it.
*/
export const socketOriginGuard: FamilyMiddleware<Env> = async (c, next) => {
  if (isSocketUpgrade(c.req.raw)) {
    const rejection = checkBridgeOrigin(c.req.raw, c.env);
    if (rejection !== null) throw rejection;
  }
  return next();
};
