import { useEffect, useRef } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { ChatDto, DraftDto, MessageDto } from './types';

/**
Rehydrates a restored draft's reply target in the thread composer.

The draft's text seeds the box on mount, but its reply half can only show
once the loaded window holds the message it names: until then the text
alone sits in the box, and a target the window never loads stays dropped
rather than blocking the draft. The attempt is keyed by the draft's own
timestamp, so cancelling the restored reply does not resurrect it before
the debounced save (which clears the target) lands. An edit in progress
owns the box, so nothing restores over it.

A reply the reader selected by hand is held to the same rule. Typing syncs
a draft naming that target, and the send that clears the selection cannot
wait for the debounced empty save to land first — so leaving a selection
(send, cancel, replacing it, starting an edit) dismisses that target:
the still-unsynced draft, or a late echo of the pre-send save, names it
with a timestamp no later than the clear and must not bring the quote
back. Re-selecting the message by hand lifts the dismissal, and a draft
saved after the clear (another tab, say) restores as usual.
*/
export function useDraftReplyRestore(
  chat: ChatDto | null,
  draft: DraftDto | null,
  editing: MessageDto | null,
  replyingTo: { chatId: number; message: MessageDto } | null,
  messageById: ReadonlyMap<number, MessageDto>,
  setReplyingTo: Dispatch<SetStateAction<{ chatId: number; message: MessageDto } | null>>,
): void {
  const attempted = useRef<string | null>(null);
  // `chatId:targetId` -> when the reader's selection of it was cleared.
  const dismissed = useRef<Map<string, number>>(new Map());
  const previous = useRef<{ chatId: number; targetId: number } | null>(null);
  useEffect(() => {
    const prior = previous.current;
    previous.current = replyingTo ? { chatId: replyingTo.chatId, targetId: replyingTo.message.id } : null;
    if (!chat) return;
    const draftTargetId = draft?.replyToMsgId ?? null;
    const draftDate = draft?.date ?? 0;
    const draftKey = draftTargetId === null ? null : `${chat.id}:${draftDate}:${draftTargetId}`;

    // The selection left this message — cleared, replaced, or handed to an
    // edit. Dismiss the draft's claim on it, and consume the draft version
    // currently held so the restore below cannot resurrect either.
    if (
      prior !== null &&
      prior.chatId === chat.id &&
      (replyingTo === null || replyingTo.chatId !== chat.id || replyingTo.message.id !== prior.targetId)
    ) {
      dismissed.current.set(`${chat.id}:${prior.targetId}`, Date.now());
      if (draftKey !== null) attempted.current = draftKey;
    }

    if (replyingTo?.chatId === chat.id) {
      // A live selection — the reader's own, or one this hook just restored —
      // supersedes any dismissal for the same target, and holds the current
      // draft version consumed for when the selection is cleared.
      dismissed.current.delete(`${chat.id}:${replyingTo.message.id}`);
      if (draftKey !== null) attempted.current = draftKey;
      return;
    }
    if (editing || draftTargetId === null) return;
    const message = messageById.get(draftTargetId);
    if (!message) return;
    const attemptKey = `${chat.id}:${draftDate}:${draftTargetId}`;
    if (attempted.current === attemptKey) return;
    const dismissedAt = dismissed.current.get(`${chat.id}:${draftTargetId}`);
    if (dismissedAt !== undefined && draftDate <= dismissedAt) return;
    attempted.current = attemptKey;
    setReplyingTo({ chatId: chat.id, message });
  }, [chat, draft, editing, messageById, replyingTo, setReplyingTo]);
}
