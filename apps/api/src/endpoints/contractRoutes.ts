import { healthContract, operatorContract, pushContract, sessionContract } from '@pigeongram/contracts';
import type { RawRoutes } from '@rexezuge/http/hono';
import { forwardToEngine } from './engine';

type Raw = Pick<RawRoutes<Env>, 'registerContract'>;

/**
The endpoints that are `@pigeongram/contracts` definitions: the public health
check, the session and login plane, the push subscription pair, and the
operator wake/stats pair the SPA never calls.

The kit's `registerContract` validates the request by the contract's zod schemas
(a malformed body is a `400` before the engine is woken), documents it, and
answers `401` when no authentication ran on the path. The engine remains the
authority on the values (a phone number's shape, a push endpoint's scheme and
host form), so the handlers forward the validated body and return the engine's
own response.

The remaining bridge routes are listed in `docs/agents/contracts-todo.md`.
*/
export function registerContractRoutes(raw: Raw): void {
  raw.registerContract(healthContract, {
    // Says nothing about the engine: that lives behind `/user/state`.
    getHealth: () => ({ status: 'ok' as const, service: 'telegram-web-client' }),
  });

  raw.registerContract(sessionContract, {
    getState: (_input, c) => forwardToEngine(c),
    startQrLogin: (_input, c) => forwardToEngine(c),
    startPhoneLogin: ({ body }, c) => forwardToEngine(c, { body }),
    submitLoginCode: ({ body }, c) => forwardToEngine(c, { body }),
    submitLoginPassword: ({ body }, c) => forwardToEngine(c, { body }),
    cancelLogin: (_input, c) => forwardToEngine(c),
    logout: (_input, c) => forwardToEngine(c),
  });

  raw.registerContract(pushContract, {
    subscribePush: ({ body }, c) => forwardToEngine(c, { body }),
    unsubscribePush: ({ body }, c) => forwardToEngine(c, { body }),
  });

  raw.registerContract(operatorContract, {
    wakeEngine: (_input, c) => forwardToEngine(c),
    getStats: (_input, c) => forwardToEngine(c),
  });
}
