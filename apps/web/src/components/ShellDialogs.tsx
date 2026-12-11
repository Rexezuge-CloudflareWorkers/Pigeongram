import type { ShellChatBlocking } from '../useShellChatBlocking';
import type { ShellChatDeletion } from '../useShellChatDeletion';
import type { ShellChatLeaving } from '../useShellChatLeaving';
import type { ShellChatMuting } from '../useShellChatMuting';
import type { ExternalLinkPrompt } from '../useExternalLinkPrompt';
import { BlockUserDialog } from './BlockUserDialog';
import { DeleteChatDialog } from './DeleteChatDialog';
import { ExternalLinkDialog } from './ExternalLinkDialog';
import { LeaveChatDialog } from './LeaveChatDialog';
import { MuteChatDialog } from './MuteChatDialog';

/**
The signed-in shell's action dialogs: the external-link confirmation and the
four chat-action confirmations (block, mute, leave, delete), each owned by
its shell hook and painted here so `SignedInShell` stays under the cap.
*/

interface ShellDialogsProps {
  blocking: ShellChatBlocking;
  muting: ShellChatMuting;
  leaving: ShellChatLeaving;
  deleting: ShellChatDeletion;
  externalLink: ExternalLinkPrompt;
}

export function ShellDialogs({ blocking, muting, leaving, deleting, externalLink }: ShellDialogsProps) {
  return (
    <>
      <ExternalLinkDialog url={externalLink.pendingUrl} onConfirm={externalLink.confirm} onCancel={externalLink.dismiss} />
      <BlockUserDialog {...blocking.dialogProps} returnFocus={() => {}} />
      <MuteChatDialog {...muting.dialogProps} returnFocus={() => {}} />
      <DeleteChatDialog {...deleting.dialogProps} returnFocus={() => {}} />
      <LeaveChatDialog {...leaving.dialogProps} returnFocus={() => {}} />
    </>
  );
}
