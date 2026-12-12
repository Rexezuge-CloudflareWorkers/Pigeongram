import { useCallback, useState } from 'react';
import { fetchPeerStories } from './api';
import type { PeerId, PeerStoriesDto } from './types';
import { useStories } from './useStories';
import type { StoriesController } from './useStories';

/**
The signed-in shell's stories slot: the tray's controller, and the peer a
tray press — or a carried-story card in a message body — opened.

The tray and its controller live here so `SignedInShell` only places the
tray and calls this hook. `openingStory` is the viewer's mount point: the
stories viewer renders on this slot and clears it through
`setOpeningStory`, folding each mark-read answer through the controller's
`foldRead`. A tray press wraps its peer as `{ peer }` at this boundary; a
carried story arrives through `openStory`, which hydrates the peer naming
the one story and only then opens the slot, so a failed read leaves the
slot exactly as it was and reports to its caller instead.
*/

interface ShellStoriesController extends StoriesController {
  /**
  The peer whose stories are open, and the story to start on when one was
  named (a carried story), or null when the viewer is closed. The viewer
  mounts on this slot.
  */
  openingStory: { peer: PeerStoriesDto; storyId?: number } | null;
  setOpeningStory: (story: { peer: PeerStoriesDto; storyId?: number } | null) => void;
  /**
  Hydrates one peer's stories naming `storyId` and opens the viewer on the
  answer. A failed read propagates to the caller and changes nothing.
  */
  openStory: (chatId: PeerId, storyId: number) => Promise<void>;
}

export function useShellStories(): ShellStoriesController {
  const stories = useStories();
  const [openingStory, setOpeningStory] = useState<{ peer: PeerStoriesDto; storyId?: number } | null>(null);

  const openStory = useCallback(async (chatId: PeerId, storyId: number): Promise<void> => {
    const result = await fetchPeerStories(chatId, storyId);
    setOpeningStory({ peer: result.peerStories, storyId });
  }, []);

  return { ...stories, openingStory, setOpeningStory, openStory };
}
