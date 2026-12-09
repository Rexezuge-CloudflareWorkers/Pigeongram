import { useShellChatBlocking } from './useShellChatBlocking';
import type { ShellChatBlocking, ShellChatBlockingOptions } from './useShellChatBlocking';
import { useShellChatDeletion } from './useShellChatDeletion';
import type { ShellChatDeletion, ShellChatDeletionOptions } from './useShellChatDeletion';
import { useShellChatLeaving } from './useShellChatLeaving';
import type { ShellChatLeaving, ShellChatLeavingOptions } from './useShellChatLeaving';
import { useShellChatMuting } from './useShellChatMuting';
import type { ShellChatMuting, ShellChatMutingOptions } from './useShellChatMuting';

/**
The shell's four chat actions — leave, block, mute and delete — composed
behind the two menus that ask for them. Each action keeps its own hook and
dialog beside the shell; this composition is only the wiring (the chats
they act on, the writes they fold through), kept out of `SignedInShell` so
that file stays under the god-file cap.
*/
export type ShellChatActionsOptions = ShellChatLeavingOptions &
  ShellChatDeletionOptions &
  ShellChatBlockingOptions &
  ShellChatMutingOptions;

export interface ShellChatActions {
  leaving: ShellChatLeaving;
  blocking: ShellChatBlocking;
  muting: ShellChatMuting;
  deleting: ShellChatDeletion;
}

export function useShellChatActions(options: ShellChatActionsOptions): ShellChatActions {
  const leaving = useShellChatLeaving(options);
  const blocking = useShellChatBlocking(options);
  const muting = useShellChatMuting(options);
  const deleting = useShellChatDeletion(options);
  return { leaving, blocking, muting, deleting };
}
