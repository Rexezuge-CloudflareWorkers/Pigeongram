import type { TelegramClient } from '@mtcute/core/client.js';
import { describe, expect, it, vi } from 'vitest';
import { CallRegistry } from '../../packages/backend-services/src/session/call-registry';
import type { EngineError } from '../../packages/backend-services/src/session/errors';
import { dispatchRpc } from '../../packages/backend-services/src/session/rpc';
import { echoEvent } from '../../packages/backend-services/src/session/updates';
import { StickerRegistry } from '../../packages/backend-services/src/session/sticker-registry';
import { albumLedger } from './rpc-dispatch';

/**
Leaving is a membership write on the chat-list half of the bridge. The peer
is resolved by mtcute's high-level helper, so this pins the call the engine
makes and the echo another tab needs to drop the row.
*/
function stubClient(): { client: TelegramClient; leaveChat: ReturnType<typeof vi.fn> } {
  const leaveChat = vi.fn(async () => {});
  return { client: { leaveChat } as unknown as TelegramClient, leaveChat };
}

function dispatch(target: TelegramClient, params: Record<string, unknown>): Promise<unknown> {
  return dispatchRpc(target, 'leaveChat', params, albumLedger(), new CallRegistry(), new StickerRegistry());
}

describe('leaveChat', () => {
  it('leaves by marked id and answers with the chat it removed', async () => {
    const { client, leaveChat } = stubClient();
    await expect(dispatch(client, { chatId: 42 })).resolves.toEqual({ chatId: 42, left: true });
    expect(leaveChat).toHaveBeenCalledWith(42);
  });

  it('refuses a malformed id before Telegram sees it', async () => {
    const { client, leaveChat } = stubClient();
    await expect(dispatch(client, { chatId: 0 })).rejects.toMatchObject({ status: 400 } satisfies Partial<EngineError>);
    expect(leaveChat).not.toHaveBeenCalled();
  });

  it('passes a Telegram refusal through to the boundary instead of masking it', async () => {
    const { client, leaveChat } = stubClient();
    const refusal = Object.assign(new Error('USER_CREATOR'), { text: 'USER_CREATOR' });
    leaveChat.mockRejectedValueOnce(refusal);
    await expect(dispatch(client, { chatId: 42 })).rejects.toBe(refusal);
  });

  it('echoes a left event so another tab drops the chat', () => {
    expect(echoEvent('leaveChat', { chatId: 42, left: true })).toEqual({ type: 'left', chatId: 42 });
    expect(echoEvent('leaveChat', { chatId: 42 })).toBeNull();
    expect(echoEvent('setArchived', { chatId: 42, left: true })).toBeNull();
  });
});
