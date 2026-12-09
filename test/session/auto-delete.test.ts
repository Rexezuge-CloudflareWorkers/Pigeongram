import type { TelegramClient } from '@mtcute/core/client.js';
import { describe, expect, it, vi } from 'vitest';
import { CallRegistry } from '../../packages/backend-services/src/session/call-registry';
import type { EngineError } from '../../packages/backend-services/src/session/errors';
import { dispatchRpc } from '../../packages/backend-services/src/session/rpc';
import { StickerRegistry } from '../../packages/backend-services/src/session/sticker-registry';
import { albumLedger } from './rpc-dispatch';

/**
The auto-delete write across the real dispatch path: the TL call it sends,
the result it reports, and the periods it refuses before Telegram sees them.
The browser only ever names a marked peer id and a period in seconds.
*/
function stubClient(): { client: TelegramClient; call: ReturnType<typeof vi.fn>; resolvePeer: ReturnType<typeof vi.fn> } {
  const call = vi.fn(async () => ({}));
  const resolvePeer = vi.fn(async (id: number) => ({ _: 'inputPeerUser', userId: id, accessHash: 1n }));
  return { client: { call, resolvePeer } as unknown as TelegramClient, call, resolvePeer };
}

function dispatch(target: TelegramClient, method: string, params: Record<string, unknown>): Promise<unknown> {
  return dispatchRpc(target, method, params, albumLedger(), new CallRegistry(), new StickerRegistry());
}

describe('setAutoDelete dispatch', () => {
  it('sends messages.setHistoryTTL with the resolved peer and the period', async () => {
    const { client, call } = stubClient();
    await expect(dispatch(client, 'setAutoDelete', { chatId: 7, periodSeconds: 604_800 })).resolves.toEqual({
      chatId: 7,
      periodSeconds: 604_800,
      autoDelete: true,
    });
    expect(call).toHaveBeenCalledWith({
      _: 'messages.setHistoryTTL',
      peer: { _: 'inputPeerUser', userId: 7, accessHash: 1n },
      period: 604_800,
    });
  });

  it('clears the timer with a zero period', async () => {
    const { client, call } = stubClient();
    await expect(dispatch(client, 'setAutoDelete', { chatId: 7, periodSeconds: 0 })).resolves.toEqual({
      chatId: 7,
      periodSeconds: 0,
      autoDelete: true,
    });
    expect(call.mock.calls[0]?.[0]).toMatchObject({ _: 'messages.setHistoryTTL', period: 0 });
  });

  it('accepts the one-year preset', async () => {
    const { client, call } = stubClient();
    await dispatch(client, 'setAutoDelete', { chatId: 7, periodSeconds: 31_536_000 });
    expect(call.mock.calls[0]?.[0]).toMatchObject({ period: 31_536_000 });
  });

  it('refuses a malformed period before Telegram sees it', async () => {
    const { client, call } = stubClient();
    for (const periodSeconds of [-1, 1.5, '604800', 31_536_001, undefined, null]) {
      await expect(dispatch(client, 'setAutoDelete', { chatId: 7, periodSeconds })).rejects.toMatchObject({
        status: 400,
      } satisfies Partial<EngineError>);
    }
    await expect(dispatch(client, 'setAutoDelete', { chatId: 0, periodSeconds: 604_800 })).rejects.toMatchObject({ status: 400 });
    expect(call).not.toHaveBeenCalled();
  });

  it('stays out of a batch, like the other chat writes', async () => {
    const { client } = stubClient();
    await expect(
      dispatch(client, 'batch', { calls: [{ method: 'setAutoDelete', params: { chatId: 7, periodSeconds: 0 } }] }),
    ).rejects.toThrow('batchable read method');
  });
});
