/**
The account-authorization half of the RPC contract, split from
`rpc-types.ts` so that module stays under the god-file cap.
`rpc-types.ts` re-exports it, so the method union and its shapes still
come from one place. Split out like `member-types.ts` and
`invite-link-types.ts`.

An authorization is one logged-in session of the account: a device and
app Telegram has let in, with when it was created and last active and
where it connected from. The list is a read, so `getAuthorizations`
may ride a batch; terminating one session, or every session but this
one, is a write and stays out.
*/

/**
One logged-in session of the account, as the bridge carries it. Times
are unix milliseconds UTC, the bridge's clock everywhere else.
*/
export interface AuthorizationDto {
  /**
  The session's hash: the decimal string of Telegram's 64-bit hash.
  It is a string, never a number — a 64-bit hash does not survive a
  JS number — and it is the only name a terminate write accepts.
  */
  hash: string;
  /**
  Whether this is the session the bridge itself is running on.
  Terminating it is refused at the bridge: it would end the very
  connection the call arrived on.
  */
  current: boolean;
  /**
  Whether the session came from an official Telegram app.
  */
  officialApp: boolean;
  /**
  Whether the session is still waiting for its two-step-verification
  password.
  */
  passwordPending: boolean;
  /**
  Whether the session is unconfirmed (see Telegram's login
  confirmation flow).
  */
  unconfirmed: boolean;
  /**
  The app the session logged in with, as Telegram names it.
  */
  appName: string;
  /**
  The app's version, as Telegram names it.
  */
  appVersion: string;
  /**
  The device model the session runs on.
  */
  deviceModel: string;
  /**
  The platform the session runs on.
  */
  platform: string;
  /**
  The operating-system version the session runs on.
  */
  systemVersion: string;
  /**
  The API id the session logged in with.
  */
  apiId: number;
  /**
  When the session was created, in unix milliseconds.
  */
  dateCreated: number;
  /**
  When the session was last active, in unix milliseconds.
  */
  dateActive: number;
  /**
  The last known IP address the session connected from.
  */
  ip: string;
  /**
  The country Telegram determined from that address.
  */
  country: string;
  /**
  The region Telegram determined from that address.
  */
  region: string;
}

/**
Reads every logged-in session of the account, in Telegram's own
order. A read, so it may ride a batch. It takes no parameters: the
account's sessions are the account's, and there is nothing to
address.
*/
export type GetAuthorizationsParams = Record<string, never>;

export interface GetAuthorizationsResult {
  authorizations: AuthorizationDto[];
}

/**
Ends one logged-in session, named by its hash. A write, so it stays
out of a batch. The current session's hash is refused at the bridge
before Telegram is touched.
*/
export interface TerminateAuthorizationParams {
  hash: string;
}

export interface TerminateAuthorizationResult {
  hash: string;
  terminated: true;
}

/**
Ends every logged-in session but the current one. A write, so it
stays out of a batch.
*/
export interface ResetOtherAuthorizationsResult {
  reset: true;
}
