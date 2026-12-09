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
Forum-topic and monoforum drafts ride the same envelope with a topic or
saved peer attached; this client has no topic surface, so they are skipped
rather than misfiled under their parent peer.
*/
export async function saveChatDraft(client: TelegramClient, chatId: number, text: string | null, replyToMsgId?: number): Promise<void> {
  const peer = await client.resolvePeer(chatId);
  await client.call({
    _: 'messages.saveDraft',
    peer,
    message: text ?? '',
    ...(replyToMsgId !== undefined && { replyTo: { _: 'inputReplyToMessage', replyToMsgId } }),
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
    if (update._ !== 'updateDraftMessage' || update.topMsgId !== undefined || update.savedPeerId !== undefined) continue;
    const draft = draftFromRaw(getMarkedPeerId(update.peer), update.draft);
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
export function draftFromRaw(chatId: number, draft: tl.TypeDraftMessage): DraftDto | null {
  if (draft._ !== 'draftMessage' || draft.message.length === 0) return null;
  const replyTo = draft.replyTo;
  return {
    chatId,
    text: draft.message,
    replyToMsgId: replyTo?._ === 'inputReplyToMessage' ? replyTo.replyToMsgId : null,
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
