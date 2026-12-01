import type { FamilyContext } from '@rexezuge/http/hono';

/**
The worker's Hono context: the kit's `FamilyContext` over this deployment's
`Env`, so `c.env` carries the bindings and `c.get('requestId')` /
`c.get('logger')` are typed. Naming it once keeps the endpoints and the app
options from drifting into slightly different generics.
*/
export type ApiContext = FamilyContext<Env>;
