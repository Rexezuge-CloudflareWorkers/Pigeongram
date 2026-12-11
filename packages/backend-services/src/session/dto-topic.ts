import type { Message } from '@mtcute/core';

/**
Which forum topic a message belongs to, for `MessageDto.topicId` and
`DialogMessageDto.topicId`: `null` outside a forum supergroup, `1` for the
General topic, and the topic's opening-message id above that.

Split from `dto.ts` (already near the god-file cap) like `dto-chat.ts`; the
message mapping imports it from here.

The read is deliberately **not** mtcute's `replyToMessage.threadId` getter:
that one also answers a discussion thread's top and a plain reply target,
so it would invent topics in ordinary chats. The raw reply header is read
instead, defensively — `message.raw` is not always a plain `message` (a
service message carries the same header fields) — and only inside a chat
the engine can call a forum supergroup for certain: a full (non-`min`)
supergroup with the forum flag, and not a monoforum message (a
`savedPeerId` marks the channel's direct-message space, whose "topics" are
people, not threads).
*/
export function topicIdOf(message: Message): number | null {
  const chat = message.chat;
  if (chat.type !== 'chat' || chat.chatType !== 'supergroup' || !chat.isForum || chat.isMin || message.savedPeerId != null) return null;
  const raw = message.raw;
  // The message that opened a topic belongs to that topic — itself.
  if (raw._ === 'messageService' && raw.action._ === 'messageActionTopicCreate') return message.id;
  const replyTo = raw._ === 'message' || raw._ === 'messageService' ? raw.replyTo : undefined;
  if (replyTo?._ === 'messageReplyHeader') {
    // An explicit reply inside a named topic names its top; that wins over
    // the reply target, which is only the top for an un-replied post.
    if (replyTo.replyToTopId != null) return replyTo.replyToTopId;
    if (replyTo.forumTopic && replyTo.replyToMsgId != null) return replyTo.replyToMsgId;
  }
  // No forum header at all: the General topic, where every forum message
  // without a named topic lives.
  return 1;
}
