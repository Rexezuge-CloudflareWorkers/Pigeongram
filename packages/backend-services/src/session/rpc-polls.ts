import { InputMedia } from '@mtcute/core';
import type { InputMediaLike } from '@mtcute/core';
import { resolveCommentTarget } from './comments';
import { toMessageDto } from './dto';
import { optionalMessageId, optionalRandomId, optionalTopicId, requirePeerId, topicThreadFragment } from './params';
import { parseSendPollSpec } from './poll-params';
import type { SendPollSpec } from './poll-params';
import type { PartialMethodTable } from './rpc-methods';

/**
The poll-creation half of the bridge, split from rpc-messages.ts so that
module stays under the god-file cap: `sendPoll` and the media it sends.
*/

/**
The media a `sendPoll` asks mtcute to send: the plain factory for a poll,
the quiz factory (one correct answer, optional explanation) for a quiz.
*/
function pollInputMedia(spec: SendPollSpec): InputMediaLike {
  return spec.quiz
    ? InputMedia.quiz({
        question: spec.question,
        answers: spec.answers,
        correct: spec.correctIndex ?? 0,
        ...(spec.solution !== undefined && { solution: spec.solution }),
      })
    : InputMedia.poll({ question: spec.question, answers: spec.answers, multiple: spec.multiple });
}

export const pollsRpcMethods = {
  /**
  Creates a poll or a quiz. A user account cannot poll a private chat —
  Telegram refuses with `MEDIA_INVALID`, which the boundary maps like any
  other refusal — so the SPA offers it only in groups and channels. With
  `commentTo` the poll lands in a channel post's discussion group instead,
  routed exactly like a comment: the thread root when no comment is named,
  mtcute's `commentMedia` while the thread does not exist yet.
  */
  sendPoll: {
    readOnly: false,
    run: async (context, params) => {
      const chatId = requirePeerId(params.chatId);
      const spec = parseSendPollSpec(params);
      const replyTo = optionalMessageId(params.replyTo);
      const topicId = optionalTopicId(params.topicId);
      const commentTo = optionalMessageId(params.commentTo);
      const randomId = optionalRandomId(params.randomId);
      const media = pollInputMedia(spec);
      if (commentTo === undefined) {
        const message = await context.client.sendMedia(chatId, media, {
          ...topicThreadFragment(topicId),
          ...(replyTo !== undefined && { replyTo }),
          ...(randomId !== undefined && { randomId }),
        });
        return { message: toMessageDto(message) };
      }
      // `commentTo` wins: the poll lands in the discussion group, so a
      // topic address of the channel means nothing there and is omitted
      // (the SPA never sends both).
      const { post, discussion } = await resolveCommentTarget(context.client, chatId, commentTo, replyTo);
      const message =
        discussion === null
          ? await context.client.commentMedia(post, media, { ...(randomId !== undefined && { randomId }) })
          : await context.client.sendMedia(discussion.peer, media, {
              replyTo: replyTo ?? discussion.rootId,
              ...(randomId !== undefined && { randomId }),
            });
      return { message: toMessageDto(message) };
    },
  },
} as const satisfies PartialMethodTable;
