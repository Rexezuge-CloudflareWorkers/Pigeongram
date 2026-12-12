import { createContext, useCallback, useContext } from 'react';
import type { ReactNode } from 'react';
import type { PeerId } from './types';

/**
The deep action a carried-story card in a message body asks for: open that
peer's stories at the carried story.

The card sits deep in the message stream (`NonFileMedia`), while the
stories slot lives in the signed-in shell, so the request travels through
context like the Telegram-link routing beside it
(`telegram-links.tsx`). The handler returns nothing: the fetch-then-open
runs behind it in the shell's stories hook, and a failed hydration simply
leaves the viewer closed — the reply is the tray's next refresh, not a
toast over the message the reader was reading.

Null outside the signed-in shell (a preview or a test rendering a message
body on its own), where the card keeps its labelled rendering.
*/

export type StoryOpenHandler = (chatId: PeerId, storyId: number) => void;

/**
The shell's side of the request: hydrate the peer's stories naming one
story, then open the viewer on them. A rejection propagates to the
provider, which swallows it (see the module note).
*/
export type StoryOpenRequest = (chatId: PeerId, storyId: number) => Promise<void>;

const StoryOpenContext = createContext<StoryOpenHandler | null>(null);

export function StoryOpenProvider({ onOpenStory, children }: { onOpenStory: StoryOpenRequest | null; children: ReactNode }) {
  const open = useCallback(
    (chatId: PeerId, storyId: number): void => {
      if (onOpenStory !== null) void onOpenStory(chatId, storyId).catch(() => {});
    },
    [onOpenStory],
  );
  return <StoryOpenContext.Provider value={onOpenStory === null ? null : open}>{children}</StoryOpenContext.Provider>;
}

/**
The carried-story opener, or null where no shell provides one.
*/
export function useStoryOpenHandler(): StoryOpenHandler | null {
  return useContext(StoryOpenContext);
}
