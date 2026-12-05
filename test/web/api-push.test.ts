import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
The two push calls go through the contract client, so their bodies are the
only thing this module owns.
*/

const contractApi = vi.hoisted(() => ({
  subscribePush: vi.fn(async () => ({ ok: true as const })),
  unsubscribePush: vi.fn(async () => ({ ok: true as const })),
}));

vi.mock('../../apps/web/src/api/request', () => ({ contractApi }));

const { subscribePush, unsubscribePush } = await import('../../apps/web/src/api/push');

describe('push API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('sends the subscription as the contract body', async () => {
    const subscription = { endpoint: 'https://fcm.googleapis.com/push', keys: { p256dh: 'a', auth: 'b' } };

    await expect(subscribePush(subscription)).resolves.toEqual({ ok: true });
    expect(contractApi.subscribePush).toHaveBeenCalledWith({ body: subscription });
  });

  it('sends the endpoint as the unsubscribe body', async () => {
    await expect(unsubscribePush('https://fcm.googleapis.com/push')).resolves.toEqual({ ok: true });
    expect(contractApi.unsubscribePush).toHaveBeenCalledWith({ body: { endpoint: 'https://fcm.googleapis.com/push' } });
  });
});
