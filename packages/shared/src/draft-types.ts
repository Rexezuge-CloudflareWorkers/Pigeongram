/**
The draft half of the RPC contract, split from `rpc-types.ts` so the
contract module stays under the god-file cap. Telegram keeps one draft per
peer: the unsent text and the message it replies to, synced across the
account's devices. The reader's in-progress text therefore lives on
Telegram, not in the browser, and an empty draft is a deleted draft.
*/

import type { PeerId } from './types';

/**
One unsent composer draft, as Telegram holds it. `text` is never empty — an
empty draft does not cross the bridge, because empty means deleted.
`replyToMsgId` names the message the draft replies to, or null when it is a
plain message. For a channel post's comments the draft's peer is the linked
discussion group and the reply target is the thread's root message (or the
comment being replied to).
*/
export interface DraftDto {
  chatId: PeerId;
  text: string;
  replyToMsgId: number | null;
  /**
  The forum topic the draft belongs to (`1` is General), or null/absent for
  the peer's plain draft. Optional because a cached paint from before topic
  drafts existed carries no field; it then reads as the plain draft.
  */
  topicId?: number | null;
  /**
  Unix milliseconds of the draft's last update.
  */
  date: number;
}

/**
Saves or deletes one chat's draft.

An absent, null or empty `text` deletes the draft; a non-empty one replaces
it, with `replyTo` naming the message it replies to. Saving is a write, so
it stays out of a batch.
*/
export interface SaveDraftParams {
  chatId: PeerId;
  text?: string | null;
  replyTo?: number;
  /**
  The forum topic the draft belongs to (`1` is General); absent is the
  peer's plain draft. A named topic above General addresses the save with
  both the reply target (or the topic itself) and the topic id, so the
  draft lands in that topic's composer and nowhere else.
  */
  topicId?: number;
}

/**
The draft state the save left behind, so the engine can echo it to the
account's other tabs without matching on prose. `text: null` is a deletion.
*/
export interface SaveDraftResult {
  chatId: PeerId;
  text: string | null;
  replyToMsgId: number | null;
  /**
  The forum topic the saved draft belongs to, or null for the peer's plain
  draft; absent reads the same way.
  */
  topicId?: number | null;
}

/**
Every draft Telegram holds for the account. A read, so it rides a batch:
the boot asks for it beside the chat list, because a discussion group's
draft (a comment in progress) is in no dialog the list carries.
*/
export interface GetDraftsResult {
  drafts: DraftDto[];
}
