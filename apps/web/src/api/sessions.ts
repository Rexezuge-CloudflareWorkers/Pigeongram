import type {
  AuthorizationDto,
  GetAuthorizationsParams,
  GetAuthorizationsResult,
  ResetOtherAuthorizationsResult,
  TerminateAuthorizationResult,
} from '../types';
import { rpc } from './request';

/**
The active-sessions half of the bridge client: the account's logged-in
sessions, read fresh from Telegram, and the two writes that end them.
The read takes no parameters — the account's sessions are the account's —
so the empty params object is named by the contract type rather than
written inline. Terminating names a session by the hash the read carried.
*/
export const getAuthorizations = async (): Promise<AuthorizationDto[]> => {
  const params: GetAuthorizationsParams = {};
  const result = await rpc<GetAuthorizationsResult>('getAuthorizations', { ...params });
  return result.authorizations;
};

export const terminateAuthorization = (hash: string): Promise<TerminateAuthorizationResult> =>
  rpc<TerminateAuthorizationResult>('terminateAuthorization', { hash });

export const resetOtherAuthorizations = (): Promise<ResetOtherAuthorizationsResult> =>
  rpc<ResetOtherAuthorizationsResult>('resetOtherAuthorizations', {});
