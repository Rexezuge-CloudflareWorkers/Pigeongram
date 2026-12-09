import { getMarkedPeerId, PeersIndex, RawUpdateInfo } from '@mtcute/core';
import type { TelegramClient } from '@mtcute/core/client.js';
import type { tl } from '@mtcute/core';
import { describe, expect, it, vi } from 'vitest';
import { CallRegistry } from '../../packages/backend-services/src/session/call-registry';
import type { EngineError } from '../../packages/backend-services/src/session/errors';
import { draftFromRaw } from '../../packages/backend-services/src/session/draft';
import { dispatchRpc } from '../../packages/backend-services/src/session/rpc';
import { StickerRegistry } from '../../packages/backend-services/src/session/sticker-registry';
import { echoEvent, mapRawUpdate } from '../../packages/backend-services/src/session/updates';
import { albumLedger } from './rpc-dispatch';

/**
Drafts ride Telegram's own sync: a save replaces the peer's draft, an empty
text deletes it, and the read answers every peer's draft in one updates
envelope. The engine echoes a save the way it echoes a mute, because
Telegram may turn the save's own update into a quiet pts step.
*/
const USER_PEER = { _: 'inputPeerUser', userId: 7, accessHash: 1n };

function stubClient(getAllDrafts?: () => unknown): {
  client: TelegramClient;
  call: ReturnType<typeof vi.fn>;
} {
  const call = vi.fn(async (request: { _: string }) => {
    if (request._ === 'messages.getAllDrafts') return getAllDrafts?.();
    return true;
  });
  const resolvePeer = vi.fn(async () => USER_PEER);
  return { client: { call, resolvePeer } as unknown as TelegramClient, call };
}

function dispatch(target: TelegramClient, method: string, params: Record<string, unknown>): Promise<unknown> {
  return dispatchRpc(target, method, params, albumLedger(), new CallRegistry(), new StickerRegistry());
}

function info(update: Record<string, unknown>): RawUpdateInfo {
  return new RawUpdateInfo(update as unknown as tl.TypeUpdate, PeersIndex.from({ users: [], chats: [] }));
}

describe('saveDraft', () => {
  it('saves text and reply target for the chat the SPA names', async () => {
    const { client, call } = stubClient();
    await expect(dispatch(client, 'saveDraft', { chatId: 7, text: 'half typed', replyTo: 42 })).resolves.toEqual({
      chatId: 7,
      text: 'half typed',
      replyToMsgId: 42,
    });
    expect(call).toHaveBeenCalledWith({
      _: 'messages.saveDraft',
      peer: USER_PEER,
      message: 'half typed',
      replyTo: { _: 'inputReplyToMessage', replyToMsgId: 42 },
    });
  });

  it('deletes the draft on empty or blank text', async () => {
    const { client, call } = stubClient();
    await expect(dispatch(client, 'saveDraft', { chatId: 7, text: ' '.repeat(3), replyTo: 42 })).resolves.toEqual({
      chatId: 7,
      text: null,
      replyToMsgId: null,
    });
    expect(call).toHaveBeenCalledWith({ _: 'messages.saveDraft', peer: USER_PEER, message: '' });
    await expect(dispatch(client, 'saveDraft', { chatId: 7 })).resolves.toEqual({
      chatId: 7,
      text: null,
      replyToMsgId: null,
    });
  });

  it('refuses oversize and non-string text before Telegram sees it', async () => {
    const { client, call } = stubClient();
    await expect(dispatch(client, 'saveDraft', { chatId: 7, text: 'x'.repeat(4097) })).rejects.toMatchObject({
      status: 400,
    } satisfies Partial<EngineError>);
    await expect(dispatch(client, 'saveDraft', { chatId: 7, text: 12 })).rejects.toMatchObject({
      status: 400,
    } satisfies Partial<EngineError>);
    expect(call).not.toHaveBeenCalled();
  });

  it('echoes the saved state for the other tabs', () => {
    expect(echoEvent('saveDraft', { chatId: 7, text: 'hi', replyToMsgId: null })).toMatchObject({
      type: 'draft',
      chatId: 7,
      text: 'hi',
      replyToMsgId: null,
    });
    expect(echoEvent('saveDraft', { chatId: 7, text: null, replyToMsgId: null })).toMatchObject({ type: 'draft', text: null });
    expect(echoEvent('saveDraft', { nope: true })).toBeNull();
  });
});

describe('getDrafts', () => {
  it('reads every live draft out of the updates envelope', async () => {
    const { client } = stubClient(() => ({
      _: 'updates',
      updates: [
        {
          _: 'updateDraftMessage',
          peer: { _: 'peerUser', userId: 7 },
          draft: {
            _: 'draftMessage',
            message: 'hello',
            date: 1_700_000_000,
            replyTo: { _: 'inputReplyToMessage', replyToMsgId: 42 },
          },
        },
        {
          _: 'updateDraftMessage',
          peer: { _: 'peerChannel', channelId: 20 },
          draft: { _: 'draftMessageEmpty', date: 1_700_000_000 },
        },
        {
          _: 'updateDraftMessage',
          peer: { _: 'peerUser', userId: 7 },
          topMsgId: 9,
          draft: { _: 'draftMessage', message: 'topic draft', date: 1_700_000_000 },
        },
        { _: 'updateUserStatus', userId: 7, status: { _: 'userStatusEmpty' } },
      ],
      users: [],
      chats: [],
      date: 1_700_000_000,
      seq: 1,
    }));
    await expect(dispatch(client, 'getDrafts', {})).resolves.toEqual({
      drafts: [{ chatId: 7, text: 'hello', replyToMsgId: 42, date: 1_700_000_000_000 }],
    });
  });
});

describe('draft updates', () => {
  it('maps a draft update onto the bridge event', () => {
    expect(
      mapRawUpdate(
        info({
          _: 'updateDraftMessage',
          peer: { _: 'peerChannel', channelId: 20 },
          draft: {
            _: 'draftMessage',
            message: 'a comment',
            date: 1_700_000_100,
          },
        }),
      ),
    ).toEqual({
      type: 'draft',
      chatId: getMarkedPeerId({ _: 'peerChannel', channelId: 20 } as tl.TypePeer),
      text: 'a comment',
      replyToMsgId: null,
      date: 1_700_000_100_000,
    });
  });

  it('maps an empty draft to a deletion and skips topic drafts', () => {
    expect(
      mapRawUpdate(
        info({
          _: 'updateDraftMessage',
          peer: { _: 'peerUser', userId: 7 },
          draft: { _: 'draftMessageEmpty' },
        }),
      ),
    ).toEqual({ type: 'draft', chatId: 7, text: null, replyToMsgId: null, date: 0 });

    expect(
      mapRawUpdate(
        info({
          _: 'updateDraftMessage',
          peer: { _: 'peerUser', userId: 7 },
          topMsgId: 3,
          draft: { _: 'draftMessage', message: 'topic', date: 1 },
        }),
      ),
    ).toBeNull();
  });

  it('reads a raw draft, keeping only a message reply target', () => {
    expect(draftFromRaw(7, { _: 'draftMessage', message: 'x', date: 5 } as tl.RawDraftMessage)).toEqual({
      chatId: 7,
      text: 'x',
      replyToMsgId: null,
      date: 5000,
    });
    expect(
      draftFromRaw(7, {
        _: 'draftMessage',
        message: 'x',
        date: 5,
        replyTo: { _: 'inputReplyToStory', storyId: 1, peer: { _: 'peerUser', userId: 7 } },
      } as unknown as tl.RawDraftMessage),
    ).toMatchObject({ replyToMsgId: null });
  });
});
