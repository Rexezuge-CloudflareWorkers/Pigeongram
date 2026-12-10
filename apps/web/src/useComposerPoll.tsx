import { useState } from 'react';
import type { ReactNode } from 'react';
import { CreatePollDialog } from './components/CreatePollDialog';
import { Presence } from './components/Presence';
import { randomMessageId } from './outbox';
import type { PollDraft } from './types';

/**
The composer's poll dialog wiring, split out of `Composer.tsx` so that
file stays under the god-file cap: the open state, the idempotency key
(one per opening — a retry after a refusal reuses it, the next opening
draws a new one), the confirm (which clears the reply on success only),
and the dialog element itself.
*/

interface UseComposerPollOptions {
  onCreatePoll?: (draft: PollDraft, replyTo?: number) => Promise<void>;
  replyTargetId?: number;
  onCancelReply: () => void;
  returnFocus: () => void;
}

export function useComposerPoll({ onCreatePoll, replyTargetId, onCancelReply, returnFocus }: UseComposerPollOptions): {
  openPoll: () => void;
  pollDialog: ReactNode;
} {
  const [open, setOpen] = useState(false);
  const [randomId, setRandomId] = useState('');

  const openPoll = (): void => {
    setRandomId(randomMessageId());
    setOpen(true);
  };

  const confirmPoll = async (draft: PollDraft): Promise<void> => {
    await onCreatePoll?.(draft, replyTargetId);
    onCancelReply();
  };

  const pollDialog = (
    <Presence visible={open}>
      {open ? (
        <CreatePollDialog randomId={randomId} onClose={() => setOpen(false)} onConfirm={confirmPoll} returnFocus={returnFocus} />
      ) : null}
    </Presence>
  );

  return { openPoll, pollDialog };
}
