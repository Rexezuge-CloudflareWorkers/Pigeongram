import type { PushSubscriptionDto } from '../types';
import { contractApi } from './request';

/**
The two device-local calls behind the notification toggle. Both go through
the Access-gated account plane: a subscription belongs to the signed-in
account's Durable Object, never to the public `/api/*` surface.
*/
export const subscribePush = (subscription: PushSubscriptionDto): Promise<{ ok: true }> =>
  contractApi.subscribePush({ body: subscription });

export const unsubscribePush = (endpoint: string): Promise<{ ok: true }> => contractApi.unsubscribePush({ body: { endpoint } });
