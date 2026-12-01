import { EnvParser } from '@pigeongram/backend-runtime/config';
import { DEFAULT_MEDIA_RATE_LIMIT_PER_MINUTE, DEFAULT_RATE_LIMIT_PER_MINUTE, MEDIA_PATHS } from '@pigeongram/backend-runtime/constants';
import type { RateLimitRule } from '@rexezuge/http/hono';

/**
The `/user/*` throttle, as two kit rules in two buckets.

Both run after authentication and key on the Access identity (the client address
when the context carries none), so an anonymous caller cannot spend the
account's budget. The media routes in the shared `MEDIA_PATHS` set draw on the
media budget, everything else on the account budget: every avatar and every
byte-range is one request, and a chat-list paint plus a media-heavy thread
issues them by the dozen, so one shared budget answered normal browsing with a
`429` long before it looked like abuse.

`max` is a resolver rather than a number because the app is built at module
scope, where `env` does not exist yet; a number read there would be a module
constant wearing a configuration variable's name.
*/
export const RATE_LIMITS: readonly RateLimitRule<Env>[] = [
  {
    path: '/user/:media{file|avatar|sticker}',
    keyPrefix: 'user-media',
    windowMs: 60_000,
    max: (c) => EnvParser.positiveInt(c.env, 'MEDIA_RATE_LIMIT_PER_MINUTE', String(DEFAULT_MEDIA_RATE_LIMIT_PER_MINUTE)),
  },
  {
    path: '/user/*',
    exclude: [...MEDIA_PATHS],
    keyPrefix: 'user-api',
    windowMs: 60_000,
    max: (c) => EnvParser.positiveInt(c.env, 'RATE_LIMIT_PER_MINUTE', String(DEFAULT_RATE_LIMIT_PER_MINUTE)),
  },
];
