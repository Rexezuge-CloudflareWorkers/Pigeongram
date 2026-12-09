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
  useEffect(() => {
    if (!chat || editing || replyingTo?.chatId === chat.id) return;
    const targetId = draft?.replyToMsgId;
    if (targetId === null || targetId === undefined) return;
    const message = messageById.get(targetId);
    if (!message) return;
    const attemptKey = `${chat.id}:${draft?.date ?? 0}:${targetId}`;
    if (attempted.current === attemptKey) return;
    attempted.current = attemptKey;
    setReplyingTo({ chatId: chat.id, message });
  }, [chat, draft, editing, messageById, replyingTo, setReplyingTo]);
}
