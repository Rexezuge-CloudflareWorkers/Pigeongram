import { useState } from 'react';
import type { PeerStoriesDto } from './types';
import { useStories } from './useStories';
import type { StoriesController } from './useStories';

/**
The signed-in shell's stories slot: the tray's controller, and the peer a
tray press opened.

The tray and its controller live here so `SignedInShell` only places the
tray and calls this hook. `openPeer` is the viewer's mount point: the
stories viewer (a later phase) renders on this slot and clears it through
`setOpenPeer`, folding each mark-read answer through the controller's
`foldRead`.
*/

interface ShellStoriesController extends StoriesController {
  /**
  The peer whose stories were opened from the tray, or null when the
  viewer is closed. The viewer mounts on this slot.
  */
  openPeer: PeerStoriesDto | null;
  setOpenPeer: (peer: PeerStoriesDto | null) => void;
}

export function useShellStories(): ShellStoriesController {
  const stories = useStories();
  const [openPeer, setOpenPeer] = useState<PeerStoriesDto | null>(null);
  return { ...stories, openPeer, setOpenPeer };
}
