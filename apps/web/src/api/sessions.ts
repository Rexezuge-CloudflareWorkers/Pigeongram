import type { AuthorizationDto, GetAuthorizationsParams, GetAuthorizationsResult } from '../types';
import { rpc } from './request';

/**
The active-sessions half of the bridge client: the account's logged-in
sessions, read fresh from Telegram. The read takes no parameters — the
account's sessions are the account's — so the empty params object is
named by the contract type rather than written inline.
*/
export const getAuthorizations = async (): Promise<AuthorizationDto[]> => {
  const params: GetAuthorizationsParams = {};
  const result = await rpc<GetAuthorizationsResult>('getAuthorizations', { ...params });
  return result.authorizations;
};
