/**
The `/user` and `/api` endpoints the SPA and the worker share.

Importable by both, so it holds zod schemas and `@rexezuge/contracts`
definitions and nothing else. The session and login plane, the push
subscription pair, the operator wake/stats pair and the public health check
are contracts; the rest of the bridge is listed in
`docs/agents/contracts-todo.md`.
*/
export { healthContract } from './health';
export { dayBucketSchema, operatorContract, statsSchema, wakeCountersSchema } from './operator';
export type { StatsResponse, WakeCountersResponse } from './operator';
export { pushContract, pushSubscriptionSchema } from './push';
export { engineStateSchema, meSchema, okSchema, sessionContract } from './session';
export type { EngineStateResponse } from './session';
