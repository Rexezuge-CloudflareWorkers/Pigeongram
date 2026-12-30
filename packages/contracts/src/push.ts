import { defineContract, defineEndpoint } from '@rexezuge/contracts';
import { z } from 'zod';
import { okSchema } from './session';

/**
What `PushSubscription.toJSON()` produces, or the Android shell's encrypted
FCM subscription (`fcm:<token>`). The engine re-validates it (a public HTTPS
endpoint or an FCM token, key lengths) before storing; the edge only bounds
the sizes.
*/
const pushSubscriptionSchema = z.object({
  endpoint: z.string().min(1).max(1024),
  keys: z.object({ p256dh: z.string().min(1).max(256), auth: z.string().min(1).max(256) }),
  expirationTime: z.number().nullable().optional(),
});

const pushContract = defineContract({
  subscribePush: defineEndpoint({
    method: 'POST',
    path: '/user/push/subscribe',
    summary: 'Register this browser for notifications',
    tags: ['push'],
    auth: 'access',
    body: pushSubscriptionSchema,
    response: okSchema,
  }),
  unsubscribePush: defineEndpoint({
    method: 'POST',
    path: '/user/push/unsubscribe',
    summary: 'Remove this browser from notifications',
    tags: ['push'],
    auth: 'access',
    body: z.object({ endpoint: z.string().min(1).max(1024) }),
    response: okSchema,
  }),
});

export { pushContract, pushSubscriptionSchema };
