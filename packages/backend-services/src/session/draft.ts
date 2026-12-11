import { getMarkedPeerId, tl } from '@mtcute/core';
import type { TelegramClient } from '@mtcute/core/client.js';
import type { DraftDto } from '../types';
import { EngineError } from './errors';

/**
A chat's unsent draft.

`messages.saveDraft` is the API the official clients use to keep the
composer's half-typed text on Telegram, synced across devices: a non-empty
message replaces the peer's draft, an empty one deletes it. The peer is
resolved server-side, so the browser only names a marked peer id. The draft
carries no entities — the composer holds plain text, and the send path
parses entities when the message is actually sent.

Reading every draft is `messages.getAllDrafts`, which answers with an
updates envelope: one `updateDraftMessage` per peer that holds a draft.
Forum-topic drafts ride the same envelope with the topic id attached, and
the DTO carries it (`topicId`) so each topic's composer restores its own;
monoforum drafts (a `savedPeerId` beside the peer) stay skipped — they are
another peer's conversation, not this chat's.

A topic save above General addresses the draft with both halves of an
`inputReplyToMessage`: the reply target when one is named, the topic
itself when it is not, and `topMsgId` either way — the same addressing a
send into the topic carries. General and plain chats keep the old call
byte-for-byte.
*/
export async function saveChatDraft(
  client: TelegramClient,
  chatId: number,
  text: string | null,
  replyToMsgId?: number,
  topicId?: number,
): Promise<void> {
  const peer = await client.resolvePeer(chatId);
  const inTopic = topicId !== undefined && topicId > 1;
  await client.call({
    _: 'messages.saveDraft',
    peer,
    message: text ?? '',
    ...(inTopic
      ? { replyTo: { _: 'inputReplyToMessage', replyToMsgId: replyToMsgId ?? topicId, topMsgId: topicId } }
      : replyToMsgId !== undefined && { replyTo: { _: 'inputReplyToMessage', replyToMsgId } }),
  });
}

/**
Every draft Telegram holds for the account, oldest evidence first.

The dialog read already carries each listed chat's draft, so this read
exists for the peers no dialog names — a comment in progress in a linked
discussion group above all. An empty draft in the envelope is a deletion
that raced the read; it answers with no entry, which is the same state.
*/
export async function readAllDrafts(client: TelegramClient): Promise<DraftDto[]> {
  const updates = await client.call({ _: 'messages.getAllDrafts' });
  const drafts: DraftDto[] = [];
  if (updates._ !== 'updates') return drafts;
  for (const update of updates.updates) {
    // A monoforum draft names its saved peer beside the chat: another
    // conversation entirely, still skipped. A forum topic names `topMsgId`
    // and folds in under it.
    if (update._ !== 'updateDraftMessage' || update.savedPeerId !== undefined) continue;
    const draft = draftFromRaw(getMarkedPeerId(update.peer), update.draft, update.topMsgId);
    if (draft !== null) drafts.push(draft);
  }
  return drafts;
}

/**
Reads one raw draft onto the bridge shape, or null for an empty one.

Both envelopes carry the same TL object: the `getAllDrafts` updates and the
`updateDraftMessage` update, and a dialog's draft through mtcute's
`DraftMessage.raw`.
*/
export function draftFromRaw(chatId: number, draft: tl.TypeDraftMessage, topicId?: number): DraftDto | null {
  if (draft._ !== 'draftMessage' || draft.message.length === 0) return null;
  const replyTo = draft.replyTo;
  // The raw reply header names the topic when the draft sits in one; the
  // explicit `topicId` (the update envelope's `topMsgId`) is the fallback
  // for a header that carries only the reply target.
  const rawTopMsgId = replyTo?._ === 'inputReplyToMessage' ? replyTo.topMsgId : undefined;
  const resolvedTopicId = rawTopMsgId ?? topicId ?? null;
  const rawReplyToMsgId = replyTo?._ === 'inputReplyToMessage' ? replyTo.replyToMsgId : null;
  // A plain topic draft is addressed with the topic as its own reply target
  // ({replyToMsgId: T, topMsgId: T} — see saveChatDraft), so that pairing
  // is topic addressing, not a user reply: it reads back with no reply
  // target, or the SPA would restore a spurious quote on the topic's
  // opening service message. A genuine reply to that opening message is
  // indistinguishable on the wire and reads back the same way, which is
  // the official clients' reading too. A reply target inside the topic
  // (replyToMsgId ≠ topMsgId) is real and kept.
  return {
    chatId,
    text: draft.message,
    replyToMsgId: rawReplyToMsgId === resolvedTopicId ? null : rawReplyToMsgId,
    topicId: resolvedTopicId,
    date: draft.date * 1000,
  };
}

/**
A draft's text as the bridge accepts it: absent, null or blank all mean
"delete the draft", and anything else is the text exactly as typed (the
composer restores it verbatim). Longer than a message is a 400 before
Telegram is touched.
*/
export function draftTextOf(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') {
    throw new EngineError('text must be a string', 400);
  }
  if (value.length > 4096) {
    throw new EngineError('text must be at most 4096 characters', 400);
  }
  return value.trim().length === 0 ? null : value;
}
