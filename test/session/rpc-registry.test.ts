import type { TelegramClient } from '@mtcute/core/client.js';
import { describe, expect, it } from 'vitest';
import type { RpcMethod } from '../../packages/shared/src/rpc-types';
import { CallRegistry } from '../../packages/backend-services/src/session/call-registry';
import { dispatchRpc } from '../../packages/backend-services/src/session/rpc';
import { BATCHABLE_METHODS, RPC_METHODS } from '../../packages/backend-services/src/session/rpc-methods';
import { StickerRegistry } from '../../packages/backend-services/src/session/sticker-registry';
import { StoryMediaRegistry } from '../../packages/backend-services/src/session/story-media-registry';
import { albumLedger } from './rpc-dispatch';

/**
The method table is the one place the bridge's surface is classified.

The list below is the contract, written out on purpose: it is what a reader
of `rpc-types.ts` sees, and comparing the table against it is what catches a
method added to one side and forgotten on the other. The read-only split is
the batch whitelist, and a write that slipped into it would run with no
defined completion order.
*/
const CONTRACT_METHODS: readonly RpcMethod[] = [
  'getMe',
  'getDialogs',
  'getHistory',
  'getPinnedMessages',
  'getScheduledMessages',
  'sendMessage',
  'editMessage',
  'deleteScheduledMessages',
  'sendScheduled',
  'setMessagePinned',
  'forwardMessages',
  'deleteMessages',
  'readHistory',
  'searchMessages',
  'searchGlobal',
  'sendReaction',
  'sendVote',
  'sendPoll',
  'pressCallbackButton',
  'getPollResults',
  'getComments',
  'sendComment',
  'getBotCommands',
  'setArchived',
  'setPinned',
  'setMuted',
  'setUnreadMarked',
  'setAutoDelete',
  'getDrafts',
  'saveDraft',
  'updateMyProfile',
  'setMyUsername',
  'deleteMyProfilePhoto',
  'updateChatProfile',
  'setChatUsername',
  'deleteChatProfilePhoto',
  'leaveChat',
  'deleteChat',
  'blockUser',
  'setBlocked',
  'getProfile',
  'getChatMembers',
  'getTopics',
  'getStories',
  'getPeerStories',
  'markStoriesRead',
  'createTopic',
  'editTopic',
  'setTopicClosed',
  'setTopicPinned',
  'reorderPinnedTopics',
  'deleteTopicHistory',
  'setGeneralTopicHidden',
  'setChatMemberRole',
  'setChatMemberRestricted',
  'setChatMemberBanned',
  'kickChatMember',
  'getChatInviteLinks',
  'createChatInviteLink',
  'revokeChatInviteLink',
  'regenerateChatInviteLink',
  'editChatInviteLink',
  'getChatJoinRequests',
  'answerChatJoinRequest',
  'getAuthorizations',
  'terminateAuthorization',
  'resetOtherAuthorizations',
  'getPrivacy',
  'setPrivacy',
  'searchContacts',
  'getStickerLibrary',
  'getStickerSet',
  'sendSticker',
  'installStickerSet',
  'resolveChat',
  'joinChat',
  'resolveInvite',
  'joinInvite',
  'getCallDhConfig',
  'requestCall',
  'receivedCall',
  'acceptCall',
  'confirmCall',
  'discardCall',
  'rateCall',
  'batch',
];

const CONTRACT_BATCHABLE: readonly RpcMethod[] = [
  'getMe',
  'getDrafts',
  'getDialogs',
  'getHistory',
  'getPinnedMessages',
  'getScheduledMessages',
  'searchMessages',
  'searchGlobal',
  'getPollResults',
  'getComments',
  'getBotCommands',
  'getProfile',
  'getChatMembers',
  'getTopics',
  'getStories',
  'getPeerStories',
  'getChatInviteLinks',
  'getChatJoinRequests',
  'getAuthorizations',
  'getPrivacy',
  'searchContacts',
  'getStickerLibrary',
  'getStickerSet',
  'resolveChat',
  'resolveInvite',
];

function fakeClient(): TelegramClient {
  return {} as TelegramClient;
}

function dispatch(method: string, params: unknown): Promise<unknown> {
  return dispatchRpc(
    fakeClient(),
    method,
    params,
    albumLedger(),
    new CallRegistry(),
    new StickerRegistry(),
    undefined,
    new StoryMediaRegistry(),
  );
}

describe('RPC method registry', () => {
  it('classifies every contract method exactly once', () => {
    expect(Object.keys(RPC_METHODS).sort()).toEqual([...CONTRACT_METHODS].sort());
  });

  it('derives the batch whitelist from the read-only entries', () => {
    expect([...BATCHABLE_METHODS].sort()).toEqual([...CONTRACT_BATCHABLE].sort());
    for (const method of BATCHABLE_METHODS) {
      expect(RPC_METHODS[method].readOnly, method).toBe(true);
    }
  });

  it('classifies every method outside the whitelist as a write', () => {
    const batchable = new Set<string>(BATCHABLE_METHODS);
    for (const method of CONTRACT_METHODS) {
      if (batchable.has(method)) continue;
      expect(RPC_METHODS[method].readOnly, method).toBe(false);
    }
  });

  it('keeps the watermark read, the archive move, both pin moves and the membership writes out of a batch', () => {
    expect(BATCHABLE_METHODS).not.toContain('readHistory');
    expect(BATCHABLE_METHODS).not.toContain('markStoriesRead');
    expect(BATCHABLE_METHODS).not.toContain('setArchived');
    expect(BATCHABLE_METHODS).not.toContain('setPinned');
    expect(BATCHABLE_METHODS).not.toContain('setMuted');
    expect(BATCHABLE_METHODS).not.toContain('setUnreadMarked');
    expect(BATCHABLE_METHODS).not.toContain('setAutoDelete');
    expect(BATCHABLE_METHODS).not.toContain('setMessagePinned');
    expect(BATCHABLE_METHODS).not.toContain('joinChat');
    expect(BATCHABLE_METHODS).not.toContain('joinInvite');
    expect(BATCHABLE_METHODS).not.toContain('leaveChat');
    expect(BATCHABLE_METHODS).not.toContain('deleteChat');
    expect(BATCHABLE_METHODS).not.toContain('blockUser');
    expect(BATCHABLE_METHODS).not.toContain('updateMyProfile');
    expect(BATCHABLE_METHODS).not.toContain('setMyUsername');
    expect(BATCHABLE_METHODS).not.toContain('deleteMyProfilePhoto');
    expect(BATCHABLE_METHODS).not.toContain('updateChatProfile');
    expect(BATCHABLE_METHODS).not.toContain('setChatUsername');
    expect(BATCHABLE_METHODS).not.toContain('deleteChatProfilePhoto');
  });

  it('refuses a batch that carries a write', async () => {
    for (const method of [
      'sendMessage',
      'readHistory',
      'markStoriesRead',
      'setArchived',
      'setPinned',
      'setMuted',
      'setUnreadMarked',
      'setAutoDelete',
      'setMessagePinned',
      'joinChat',
      'joinInvite',
      'leaveChat',
      'deleteChat',
      'blockUser',
      'createChatInviteLink',
      'revokeChatInviteLink',
      'regenerateChatInviteLink',
      'editChatInviteLink',
      'answerChatJoinRequest',
      'terminateAuthorization',
      'resetOtherAuthorizations',
      'setPrivacy',
      'requestCall',
      'batch',
    ]) {
      await expect(dispatch('batch', { calls: [{ method }] })).rejects.toThrow('batchable read method');
    }
  });

  it('404s a method the table does not carry, including a prototype name', async () => {
    for (const method of ['doesNotExist', 'constructor', 'toString']) {
      await expect(dispatch(method, {})).rejects.toMatchObject({ status: 404 });
    }
  });
});
