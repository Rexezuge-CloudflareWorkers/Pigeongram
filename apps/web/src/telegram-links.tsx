import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';
import type { HashtagClickHandler, LinkClickHandler } from './richtext';
import type { MessageForwardDto } from './types';

/**
The app's router for Telegram navigation points inside message bubbles.

`App` provides the link handler: it returns `true` when it claimed the link
(a Telegram chat this client knows, or a handoff to the installed app) and
`false` for ordinary web links, which keep their default new-tab behavior.
The hashtag handler turns a tapped tag into a search for it, and the forward
handler opens the chat a "Forwarded from …" header credits.

Contexts because the deep components that render message text (`MessageRow`,
its album captions and reply quotes) and the forward header would otherwise
all thread handlers through their props.
*/

type ForwardOriginHandler = (forward: MessageForwardDto) => void;

/**
The shared empty pending set: no link is resolving, so renders stay memo-stable.
*/
const NO_PENDING_LINKS: ReadonlySet<string> = new Set();

const TelegramLinkContext = createContext<LinkClickHandler | null>(null);
const HashtagContext = createContext<HashtagClickHandler | null>(null);
const ForwardOriginContext = createContext<ForwardOriginHandler | null>(null);
const PendingLinksContext = createContext<ReadonlySet<string>>(NO_PENDING_LINKS);

export function TelegramLinkProvider({
  handler,
  pendingHrefs,
  onHashtag,
  onOpenForward,
  children,
}: {
  handler: LinkClickHandler;
  /**
  Hrefs whose resolution is in flight; message links matching one render
  pending while the bridge answers.
  */
  pendingHrefs?: ReadonlySet<string>;
  onHashtag?: HashtagClickHandler;
  onOpenForward?: ForwardOriginHandler;
  children: ReactNode;
}) {
  return (
    <TelegramLinkContext.Provider value={handler}>
      <PendingLinksContext.Provider value={pendingHrefs ?? NO_PENDING_LINKS}>
        <HashtagContext.Provider value={onHashtag ?? null}>
          <ForwardOriginContext.Provider value={onOpenForward ?? null}>{children}</ForwardOriginContext.Provider>
        </HashtagContext.Provider>
      </PendingLinksContext.Provider>
    </TelegramLinkContext.Provider>
  );
}

export function useTelegramLinkHandler(): LinkClickHandler | null {
  return useContext(TelegramLinkContext);
}

/**
The hrefs with a router-side resolution in flight (empty when idle). A
message link whose href is in the set renders its pending treatment.
*/
export function usePendingLinkHrefs(): ReadonlySet<string> {
  return useContext(PendingLinksContext);
}

export function useHashtagHandler(): HashtagClickHandler | null {
  return useContext(HashtagContext);
}

export function useForwardOriginHandler(): ForwardOriginHandler | null {
  return useContext(ForwardOriginContext);
}
