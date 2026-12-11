import { Long } from '@mtcute/core';
import type { tl } from '@mtcute/core';
import type { TelegramClient } from '@mtcute/core/client.js';
import type { AuthorizationDto, GetAuthorizationsResult, ResetOtherAuthorizationsResult, TerminateAuthorizationResult } from '../rpc-types';
import { EngineError } from './errors';
import { log } from './log';
import { parseLong } from './params';
import type { PartialMethodTable } from './rpc-methods';

/**
The account's logged-in sessions: list them, end one, or end every
one but this client's own.

Telegram has no high-level authorization read in mtcute, so all
three are raw TL calls. A session's hash is a 64-bit integer, so it
crosses the bridge as its decimal string — never as a JS number,
which cannot hold it — and comes back through the same decimal
parser the call surface uses.

Terminating the current session is refused here, before Telegram is
touched: this client's own Telegram connection is the session it
would be ending, and ending it under the bridge would take the
account offline until the next wake. No write here echoes an update —
Telegram sends none for authorizations — so the reader re-reads the
list after its own writes.
*/

/**
One logged-in session as the bridge carries it. The raw flags are
optional in Telegram's spelling and `=== true` reads them the way
`invite-links.ts` reads its own: absent is false, never a guess.
Times arrive in unix seconds and leave in the milliseconds the
bridge uses everywhere else.
*/
export function toAuthorizationDto(authorization: tl.RawAuthorization): AuthorizationDto {
  return {
    hash: authorization.hash.toString(),
    current: authorization.current === true,
    officialApp: authorization.officialApp === true,
    passwordPending: authorization.passwordPending === true,
    unconfirmed: authorization.unconfirmed === true,
    appName: authorization.appName,
    appVersion: authorization.appVersion,
    deviceModel: authorization.deviceModel,
    platform: authorization.platform,
    systemVersion: authorization.systemVersion,
    apiId: authorization.apiId,
    dateCreated: authorization.dateCreated * 1000,
    dateActive: authorization.dateActive * 1000,
    ip: authorization.ip,
    country: authorization.country,
    region: authorization.region,
  };
}

/**
Every session Telegram holds for the account, in Telegram's own
order. Which one is the current session is the reader's business;
the list itself is passed through untouched.
*/
export async function readAuthorizations(client: TelegramClient): Promise<GetAuthorizationsResult> {
  const authorizations = await readRawAuthorizations(client);
  return { authorizations: authorizations.map(toAuthorizationDto) };
}

/**
Ends the session the caller named. The current session is refused
before Telegram is touched, like the member writes refuse a chat
the account may not manage: a 403 here, by policy, rather than a
connection ended under the bridge.
*/
export async function terminateAuthorization(
  client: TelegramClient,
  params: Record<string, unknown>,
): Promise<TerminateAuthorizationResult> {
  const hash = requireAuthorizationHash(params.hash);
  const authorizations = await readRawAuthorizations(client);
  const current = authorizations.find((authorization) => authorization.current === true);
  if (current !== undefined && current.hash.toString() === hash.toString()) {
    throw new EngineError('The current session cannot be terminated', 403);
  }
  log.info('authorization.terminate');
  await client.call({ _: 'account.resetAuthorization', hash });
  return { hash: hash.toString(), terminated: true };
}

/**
Ends every session but the current one — Telegram's own definition
of `auth.resetAuthorizations` keeps the caller's session by
construction, so no safety read is needed here.
*/
export async function resetOtherAuthorizations(client: TelegramClient): Promise<ResetOtherAuthorizationsResult> {
  log.info('authorization.reset_others');
  await client.call({ _: 'auth.resetAuthorizations' });
  return { reset: true };
}

/**
The raw session list, shared by the read and the terminate write's
safety check so both read Telegram the same way.
*/
async function readRawAuthorizations(client: TelegramClient): Promise<tl.RawAuthorization[]> {
  const result = await client.call({ _: 'account.getAuthorizations' });
  return result.authorizations;
}

/**
A session hash as Telegram's `long`: a decimal string, parsed by
the bridge's one decimal parser so a malformed hash is a 400 here
rather than a refusal from Telegram. A hash is a hash, not an id
Telegram assigns in order, so a negative value is as lawful on the
wire as a positive one — the same reading `requireCallId` makes.
*/
function requireAuthorizationHash(value: unknown): Long {
  if (typeof value !== 'string' || !/^-?\d{1,19}$/.test(value)) {
    throw new EngineError('hash must be a decimal Telegram session hash', 400);
  }
  return parseLong(value, 'hash must be a decimal Telegram session hash');
}

/**
The authorization methods' place in the bridge table, in the
members' shape: the read may ride a batch, the writes never do.
*/
export const authorizationRpcMethods = {
  getAuthorizations: {
    // The session list is a plain read like the draft list: it
    // touches no account state, so it may ride a batch.
    readOnly: true,
    run: async (context) => readAuthorizations(context.client),
  },

  terminateAuthorization: {
    // Ending a session rewrites which devices hold the account, so
    // the write stays out of a batch like every other write.
    readOnly: false,
    run: async (context, params) => terminateAuthorization(context.client, params),
  },

  resetOtherAuthorizations: {
    readOnly: false,
    run: async (context) => resetOtherAuthorizations(context.client),
  },
} as const satisfies PartialMethodTable;
