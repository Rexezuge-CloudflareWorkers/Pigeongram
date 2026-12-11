import { getMarkedPeerId, Long, Message, PeersIndex } from '@mtcute/core';
import type { tl } from '@mtcute/core';
import type { TelegramClient } from '@mtcute/core/client.js';
import { describe, expect, it, vi } from 'vitest';
import { parseSendPollSpec } from '../../packages/backend-services/src/session/poll-params';
import { rpc } from './rpc-dispatch';

/**
Poll creation: the form's validation (Telegram's own bounds, the quiz
rules) and the three send routes — a plain chat, a comment into an
existing discussion thread, and a first comment through `commentMedia`.
*/

const CHANNEL_ID = getMarkedPeerId(20, 'channel');
const GROUP_ID = getMarkedPeerId(30, 'channel');

const rawUser = {
  _: 'user',
  id: 1,
  firstName: 'Ada',
  lastName: 'Lovelace',
  username: 'ada',
} as unknown as tl.RawUser;

const rawChannel = {
  _: 'channel',
  id: 20,
  title: 'Announcements',
  username: 'announce',
  broadcast: true,
  megagroup: false,
  date: 1_700_000_000,
  accessHash: Long.fromNumber(20_000),
} as unknown as tl.RawChannel;

const rawGroup = {
  ...rawChannel,
  id: 30,
  title: 'Announcements Chat',
  username: undefined,
  broadcast: false,
  megagroup: true,
  accessHash: Long.fromNumber(30_000),
} as unknown as tl.RawChannel;

const peers = PeersIndex.from({ users: [rawUser], chats: [rawChannel, rawGroup] });

function rawMessage(id: number, extra: Record<string, unknown> = {}): tl.RawMessage {
  return {
    _: 'message',
    id,
    peerId: { _: 'peerChannel', channelId: 30 },
    fromId: { _: 'peerUser', userId: 1 },
    date: 1_700_000_000,
    message: `message ${id}`,
    out: false,
    ...extra,
  } as unknown as tl.RawMessage;
}

function message(id: number): Message {
  return new Message(rawMessage(id), peers);
}

function channelPost(): Message {
  return new Message(
    rawMessage(7, {
      peerId: { _: 'peerChannel', channelId: 20 },
      fromId: null,
      message: 'news',
      replies: { _: 'messageReplies', comments: true, replies: 0, channelId: 30 },
    }),
    peers,
  );
}

function discussionEmpty(): tl.messages.RawDiscussionMessage {
  return {
    _: 'messages.discussionMessage',
    messages: [{ _: 'messageEmpty', id: 0 }],
    maxId: 0,
    unreadCount: 0,
    chats: [rawGroup],
    users: [rawUser],
  } as unknown as tl.messages.RawDiscussionMessage;
}

function discussion(): tl.messages.RawDiscussionMessage {
  return {
    _: 'messages.discussionMessage',
    messages: [rawMessage(10)],
    maxId: 10,
    unreadCount: 0,
    chats: [rawGroup],
    users: [rawUser],
  } as unknown as tl.messages.RawDiscussionMessage;
}

describe('parseSendPollSpec', () => {
  it('defaults a plain poll and trims the form', () => {
    expect(parseSendPollSpec({ question: '  Tea or coffee? ', answers: [' Tea ', 'Coffee'] })).toEqual({
      question: 'Tea or coffee?',
      answers: ['Tea', 'Coffee'],
      multiple: false,
      quiz: false,
    });
  });

  it('keeps multiple on a plain poll', () => {
    expect(parseSendPollSpec({ question: 'Q', answers: ['A', 'B'], multiple: true }).multiple).toBe(true);
  });

  it('carries a quiz answer and solution, and forces single choice', () => {
    expect(
      parseSendPollSpec({ question: 'Q', answers: ['A', 'B'], quiz: true, correctIndex: 1, solution: 'Because.', multiple: true }),
    ).toEqual({
      question: 'Q',
      answers: ['A', 'B'],
      multiple: false,
      quiz: true,
      correctIndex: 1,
      solution: 'Because.',
    });
  });

  it('refuses an empty or over-long question', () => {
    expect(() => parseSendPollSpec({ question: '  ', answers: ['A', 'B'] })).toThrow('question must be a non-empty string');
    expect(() => parseSendPollSpec({ question: 'x'.repeat(256), answers: ['A', 'B'] })).toThrow('question must be at most 255 characters');
  });

  it('refuses the wrong number of answers and blank, long or repeated ones', () => {
    expect(() => parseSendPollSpec({ question: 'Q', answers: 'AB' })).toThrow('answers must be an array');
    expect(() => parseSendPollSpec({ question: 'Q', answers: ['A'] })).toThrow('between 2 and 10');
    expect(() => parseSendPollSpec({ question: 'Q', answers: Array.from({ length: 11 }, (_, i) => `A${i}`) })).toThrow('between 2 and 10');
    expect(() => parseSendPollSpec({ question: 'Q', answers: ['A', ' '] })).toThrow('answers[1] must be a non-empty string');
    expect(() => parseSendPollSpec({ question: 'Q', answers: ['A', 'x'.repeat(101)] })).toThrow(
      'answers[1] must be at most 100 characters',
    );
    expect(() => parseSendPollSpec({ question: 'Q', answers: ['Tea', ' Tea '] })).toThrow('must not repeat');
  });

  it('refuses a quiz without (or with a stray) correct answer, and a stray solution', () => {
    expect(() => parseSendPollSpec({ question: 'Q', answers: ['A', 'B'], quiz: true })).toThrow('correctIndex is required for a quiz');
    expect(() => parseSendPollSpec({ question: 'Q', answers: ['A', 'B'], quiz: true, correctIndex: 2 })).toThrow(
      'correctIndex must name one of the answers',
    );
    expect(() => parseSendPollSpec({ question: 'Q', answers: ['A', 'B'], correctIndex: 0 })).toThrow('correctIndex is only for a quiz');
    expect(() => parseSendPollSpec({ question: 'Q', answers: ['A', 'B'], solution: 'Because.' })).toThrow('solution is only for a quiz');
  });

  it('refuses non-boolean flags', () => {
    expect(() => parseSendPollSpec({ question: 'Q', answers: ['A', 'B'], quiz: 'yes' })).toThrow('quiz must be a boolean');
    expect(() => parseSendPollSpec({ question: 'Q', answers: ['A', 'B'], multiple: 1 })).toThrow('multiple must be a boolean');
  });
});

describe('sendPoll RPC', () => {
  it('sends a plain poll with reply and random id, and answers with the message', async () => {
    const sendMedia = vi.fn(async () => message(41));
    const result = (await rpc({ sendMedia } as unknown as TelegramClient, 'sendPoll', {
      chatId: GROUP_ID,
      question: 'Tea or coffee?',
      answers: ['Tea', 'Coffee'],
      multiple: true,
      replyTo: 9,
      randomId: '1234',
    })) as { message: { id: number } };
    expect(sendMedia).toHaveBeenCalledWith(
      GROUP_ID,
      { type: 'poll', question: 'Tea or coffee?', answers: ['Tea', 'Coffee'], multiple: true },
      { replyTo: 9, randomId: Long.fromNumber(1234) },
    );
    expect(result.message.id).toBe(41);
  });

  it('sends a quiz through the quiz media', async () => {
    const sendMedia = vi.fn(async () => message(42));
    await rpc({ sendMedia } as unknown as TelegramClient, 'sendPoll', {
      chatId: GROUP_ID,
      question: 'Q',
      answers: ['A', 'B'],
      quiz: true,
      correctIndex: 1,
      solution: 'Because.',
    });
    expect(sendMedia).toHaveBeenCalledWith(
      GROUP_ID,
      { type: 'quiz', question: 'Q', answers: ['A', 'B'], correct: 1, solution: 'Because.' },
      {},
    );
  });

  it('refuses an invalid form before Telegram is touched', async () => {
    const sendMedia = vi.fn(async () => message(43));
    await expect(
      rpc({ sendMedia } as unknown as TelegramClient, 'sendPoll', { chatId: GROUP_ID, question: 'Q', answers: ['Only'] }),
    ).rejects.toThrow('between 2 and 10');
    expect(sendMedia).not.toHaveBeenCalled();
  });

  it('carries a thread id for a named topic on the plain-chat branch', async () => {
    const sendMedia = vi.fn(async () => message(44));
    await rpc({ sendMedia } as unknown as TelegramClient, 'sendPoll', {
      chatId: GROUP_ID,
      question: 'Q',
      answers: ['A', 'B'],
      topicId: 9,
      replyTo: 3,
    });
    expect(sendMedia).toHaveBeenCalledWith(
      GROUP_ID,
      { type: 'poll', question: 'Q', answers: ['A', 'B'], multiple: false },
      { threadId: 9, replyTo: 3 },
    );
  });

  it('passes nothing for General and refuses a malformed topic id', async () => {
    const sendMedia = vi.fn(async () => message(45));
    await rpc({ sendMedia } as unknown as TelegramClient, 'sendPoll', {
      chatId: GROUP_ID,
      question: 'Q',
      answers: ['A', 'B'],
      topicId: 1,
    });
    expect(sendMedia).toHaveBeenCalledWith(GROUP_ID, expect.objectContaining({ type: 'poll' }), {});
    await expect(
      rpc({ sendMedia } as unknown as TelegramClient, 'sendPoll', { chatId: GROUP_ID, question: 'Q', answers: ['A', 'B'], topicId: 0 }),
    ).rejects.toThrow('topicId must be a positive forum topic id');
  });

  function commentClient(discussionResult: tl.messages.RawDiscussionMessage) {
    const sent: Array<{ peer: unknown; media: unknown; params: unknown }> = [];
    const commented: Array<{ postId: number; media: unknown; params: unknown }> = [];
    const client = {
      resolvePeer: async () => ({ _: 'inputPeerChannel', channelId: 20, accessHash: Long.fromNumber(20_000) }),
      call: async (request: { _: string }) => {
        if (request._ === 'messages.getDiscussionMessage') return discussionResult;
        throw new Error(`unexpected call ${request._}`);
      },
      getMessages: async () => [channelPost()],
      sendMedia: async (peer: unknown, media: unknown, params: unknown) => {
        sent.push({ peer, media, params });
        return message(51);
      },
      commentMedia: async (post: Message, media: unknown, params: unknown) => {
        commented.push({ postId: post.id, media, params });
        return message(52);
      },
    } as unknown as TelegramClient;
    return { client, sent, commented };
  }

  it('comments a poll into a thread that does not exist yet through commentMedia', async () => {
    const { client, sent, commented } = commentClient(discussionEmpty());
    const result = (await rpc(client, 'sendPoll', {
      chatId: CHANNEL_ID,
      commentTo: 7,
      question: 'Q',
      answers: ['A', 'B'],
      randomId: '77',
    })) as { message: { id: number } };
    expect(sent).toEqual([]);
    expect(commented).toEqual([
      {
        postId: 7,
        media: { type: 'poll', question: 'Q', answers: ['A', 'B'], multiple: false },
        params: { randomId: Long.fromNumber(77) },
      },
    ]);
    expect(result.message.id).toBe(52);
  });

  it('replies a top-level poll comment to the thread root', async () => {
    const { client, sent, commented } = commentClient(discussion());
    await rpc(client, 'sendPoll', { chatId: CHANNEL_ID, commentTo: 7, question: 'Q', answers: ['A', 'B'] });
    expect(commented).toEqual([]);
    expect(sent).toEqual([
      {
        peer: { _: 'inputPeerChannel', channelId: 30, accessHash: Long.fromNumber(30_000) },
        media: { type: 'poll', question: 'Q', answers: ['A', 'B'], multiple: false },
        params: { replyTo: 10 },
      },
    ]);
  });

  it('replies a poll comment to the named comment', async () => {
    const { client, sent } = commentClient(discussion());
    await rpc(client, 'sendPoll', { chatId: CHANNEL_ID, commentTo: 7, replyTo: 55, question: 'Q', answers: ['A', 'B'] });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.params).toEqual({ replyTo: 55 });
  });

  it('omits a topic address on the comment path, where the discussion group wins', async () => {
    const { client, sent } = commentClient(discussion());
    await rpc(client, 'sendPoll', { chatId: CHANNEL_ID, commentTo: 7, replyTo: 55, topicId: 9, question: 'Q', answers: ['A', 'B'] });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.params).toEqual({ replyTo: 55 });
  });
});
