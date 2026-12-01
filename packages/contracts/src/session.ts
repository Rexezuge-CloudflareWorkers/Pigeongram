import { defineContract, defineEndpoint } from '@rexezuge/contracts';
import { z } from 'zod';

/**
The signed-in Telegram account's profile, as the engine snapshot carries it.
*/
const meSchema = z.object({
  id: z.number(),
  firstName: z.string(),
  lastName: z.string().nullable(),
  username: z.string().nullable(),
  phone: z.string().nullable(),
  /**
  Opaque token that busts the `/user/avatar` cache when the photo changes.
  */
  photo: z.string().nullable(),
});

/**
The engine snapshot: `GET /user/state` and every login step answer it. It is
also the Access probe, because a successful read means Access let the caller
through.
*/
const engineStateSchema = z.object({
  phase: z.enum(['unauthorized', 'qr', 'scanned', 'code', 'password', 'authorized', 'error']),
  authorized: z.boolean(),
  me: meSchema.nullable(),
  qrUrl: z.string().optional(),
  qrExpires: z.number().optional(),
  phone: z.string().optional(),
  codeType: z.string().optional(),
  codeInvalid: z.boolean().optional(),
  passwordInvalid: z.boolean().optional(),
  error: z.string().optional(),
});

const okSchema = z.object({ ok: z.literal(true) });

/**
The session and login plane of the bridge.

The bounds here are the edge's own sanity limits; the Durable Object still
validates the values (a phone number's shape, a code's length) and keeps its
own wording, so a stricter rule has one home.
*/
const sessionContract = defineContract({
  getState: defineEndpoint({
    method: 'GET',
    path: '/user/state',
    summary: 'Read the engine snapshot (and probe Cloudflare Access)',
    tags: ['session'],
    auth: 'access',
    response: engineStateSchema,
  }),
  startQrLogin: defineEndpoint({
    method: 'POST',
    path: '/user/login/qr',
    summary: 'Start (or join) a QR sign-in',
    tags: ['session'],
    auth: 'access',
    response: engineStateSchema,
  }),
  startPhoneLogin: defineEndpoint({
    method: 'POST',
    path: '/user/login/phone',
    summary: 'Start a sign-in with a phone number',
    tags: ['session'],
    auth: 'access',
    body: z.object({ phone: z.string().min(1).max(32) }),
    response: engineStateSchema,
  }),
  submitLoginCode: defineEndpoint({
    method: 'POST',
    path: '/user/login/code',
    summary: 'Submit the login code Telegram delivered',
    tags: ['session'],
    auth: 'access',
    body: z.object({ code: z.string().min(1).max(16) }),
    response: engineStateSchema,
  }),
  submitLoginPassword: defineEndpoint({
    method: 'POST',
    path: '/user/login/password',
    summary: 'Submit the two-step verification password',
    tags: ['session'],
    auth: 'access',
    body: z.object({ password: z.string().min(1).max(256) }),
    response: engineStateSchema,
  }),
  cancelLogin: defineEndpoint({
    method: 'POST',
    path: '/user/login/cancel',
    summary: 'Drop the sign-in in progress',
    tags: ['session'],
    auth: 'access',
    response: engineStateSchema,
  }),
  logout: defineEndpoint({
    method: 'POST',
    path: '/user/logout',
    summary: 'Sign the Telegram account out of the engine',
    tags: ['session'],
    auth: 'access',
    response: okSchema,
  }),
});

type EngineStateResponse = z.infer<typeof engineStateSchema>;

export { engineStateSchema, meSchema, okSchema, sessionContract };
export type { EngineStateResponse };
