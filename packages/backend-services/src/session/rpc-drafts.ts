import { draftTextOf, readAllDrafts, saveChatDraft } from './draft';
import { optionalMessageId, optionalTopicId, requirePeerId } from './params';
import type { PartialMethodTable } from './rpc-methods';

/**
The draft half of the bridge, split from rpc-dialogs.ts so that module
stays under the god-file cap: every draft Telegram holds, and the
composer's debounced save (topic-addressed above General).
*/
export const draftsRpcMethods = {
  getDrafts: {
    // Every draft Telegram holds, including peers no dialog names (a comment
    // in progress) and every forum topic's own. A read, so it rides the
    // boot batch.
    readOnly: true,
    run: async (context) => ({ drafts: await readAllDrafts(context.client) }),
  },

  saveDraft: {
    // The composer's debounced typing save: a write with no defined place in
    // a concurrent batch. An empty text deletes the peer's (or topic's)
    // draft.
    readOnly: false,
    run: async (context, params) => {
      const chatId = requirePeerId(params.chatId);
      const text = draftTextOf(params.text);
      const replyTo = text === null ? undefined : optionalMessageId(params.replyTo);
      // A topic above General with a reply target is legal (the reply sits
      // in the topic); an empty-text delete keeps the same addressing, so
      // it clears that topic's draft and no other.
      const topicId = optionalTopicId(params.topicId);
      await saveChatDraft(context.client, chatId, text, replyTo, topicId);
      return { chatId, text, replyToMsgId: replyTo ?? null, topicId: topicId ?? null };
    },
  },
} as const satisfies PartialMethodTable;
