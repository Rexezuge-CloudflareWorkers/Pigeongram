import type { MessageDto } from '../types';
import { useExitAnimation } from './useExitAnimation';
import { MediaViewer } from './MediaViewer';

/**
The media viewer layer, kept out of `SignedInShell` so that file stays under
the god-file cap, like `ShellOverlays`. The exit beat lives here with the
viewer it animates out: the shell passes the open request (or null) and the
close callback, and this component holds the last paint until the exit ends.
*/
export function ShellViewer({
  viewer,
  onClose,
}: {
  /**
  The open viewer request, or null when it is closed.
  */
  viewer: { messages: readonly MessageDto[]; initialMessageId: number } | null;
  onClose: () => void;
}) {
  const exit = useExitAnimation(viewer !== null, 240);
  if (!exit.mounted || viewer === null) return null;
  return <MediaViewer messages={viewer.messages} initialMessageId={viewer.initialMessageId} exiting={exit.exiting} onClose={onClose} />;
}
