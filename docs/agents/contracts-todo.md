# `/user` endpoints still to move onto contracts

`packages/contracts` (`@pigeongram/contracts`) holds the endpoints the SPA and the worker share: `GET /api/health`, the session
and login plane (`GET /user/state`, `POST /user/login/{qr,phone,code,password,cancel}`, `POST /user/logout`) and the push pair
(`POST /user/push/{subscribe,unsubscribe}`). They are registered with the kit's `registerContract` in
`apps/api/src/endpoints/contractRoutes.ts` and called from the SPA through `createContractClient`
(`apps/web/src/api/request.ts`). That is 9 of the bridge's 19 `/user` paths plus health. `GET /user/login` is a raw
redirect route (`apps/api/src/endpoints/rawRoutes.ts`), not a contract.

The remaining nine are not plain JSON documents, which is why they were left rather than forgotten:

| Endpoint                             | Why it is not a contract yet                                                                                                                                                                       |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /user/rpc`                     | One path carries every bridge method (`{ method, params }`, ~100 methods, a `batch`). Typing it means one contract per method, and the DTOs in `@pigeongram/shared` are TS types, not zod schemas. |
| `GET/HEAD /user/file`                | A binary body with `Range` support (`206`, `Content-Range`). A contract cannot declare a binary or ranged response.                                                                                |
| `GET/HEAD /user/avatar`              | Same: cached image bytes with validators.                                                                                                                                                          |
| `GET/HEAD /user/sticker`             | Same: sticker document bytes.                                                                                                                                                                      |
| `POST /user/upload`                  | A raw `application/octet-stream` body whose metadata is in the query; the edge pre-flight parses it with the engine's own parser. Not multipart.                                                   |
| `POST /user/upload-group`            | The same, with an album manifest in the query.                                                                                                                                                     |
| `GET /user/updates`                  | A WebSocket upgrade.                                                                                                                                                                               |
| `POST /user/wake`, `GET /user/stats` | Operator-only (the SPA never calls them). Easy to add once the response shapes get zod schemas (`StatsDto`, the wake record).                                                                      |

`POST /user/rpc` is the one worth doing, method by method: `getMe`-style reads first, each as its own endpoint on a derived path
only if the wire stays `POST /user/rpc`, which a contract cannot express (a path is one endpoint). The realistic route is a
kit feature: a discriminated-union body contract. Until then it stays a raw route with the engine as the validator.
