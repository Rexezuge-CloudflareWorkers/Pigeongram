import type { CommentsController } from './comments-controller';
import type { TelegramChatTarget, TelegramLink } from './links';
import type { Route, SettingsSection } from './routes';
import type { ThreadController } from './thread-controller';
import type { ChatDto, ChatInvitePreviewDto, MessageDto, MessageForwardDto, PeerId, TopicDto } from './types';
import type { DialogsController } from './useDialogs';
import type { ExternalLinkPrompter } from './useExternalLinkPrompt';
import type { MediaViewerController } from './useMediaViewer';
import type { Router } from './useRouter';

/**
The signed-in navigation's contract, split from `useSignedInNavigation.ts`
to keep the hook under the god-file cap (the same shape as
`thread-view-props.ts`).
*/

/**
A chat the bridge resolved but the account has not joined: the thread reads
as a preview, with Join where the composer would be.

It is memory-only, exactly like the transient dialogs beside it: a reload
has no dialog to resolve it again, because Telegram is the only source for
that and the account's own list does not carry the chat.
*/
export interface ChatPreview {
  chatId: PeerId;
  /**
  The bridge address the chat was resolved by, so Join can address it the
  same way even when its username is not what the link carried.
  */
  target: TelegramChatTarget;
  /**
  A join request is in flight; the Join button is disabled.
  */
  joining: boolean;
  /**
  Telegram accepted the join request and an admin has to approve it.
  */
  requested: boolean;
}

/**
A private invite link whose chat the account is not in.

Telegram describes such a chat without an id, so there is nothing to open
before the join succeeds: the card is the reader's decision, and it sits
outside the route and the history on purpose. The link is kept beside the
preview because it is the only address a guard bot's web view can be handed
to the installed app with.
*/
export interface PendingInvite {
  preview: ChatInvitePreviewDto;
  link: TelegramLink;
  /**
  A join is in flight; both actions are disabled.
  */
  joining: boolean;
  /**
  Telegram accepted the join request and an admin has to approve it.
  */
  requested: boolean;
}

export interface UseSignedInNavigationOptions {
  /**
  The live dialogs: the router looks its chat up before React has committed
  the boot read.
  */
  dialogs: Pick<DialogsController, 'all' | 'find' | 'applyRead' | 'applyReadAll' | 'load' | 'loadArchive'>;
  threads: ThreadController;
  comments: CommentsController;
  /**
  Whether the sidebar is browsing the archive. The route owns the archive
  screen, and a chat opened from it keeps the context.
  */
  onArchiveContext: (archived: boolean) => void;
  /**
  Reports a failed resolution or join. A chat Telegram does not know is not a
  failure: it is handed to the installed app.
  */
  onError: (failure: unknown) => void;
  /**
  Shows the outcome of a join that needs the reader's attention (a pending
  request, or a guard bot's web view).
  */
  onNotice: (text: string) => void;
  /**
  Claims an HTTP(S) link outside the Telegram hosts for the confirmation
  dialog the shell paints. Owned by the shell (created before the thread
  and comments controllers, which ask through it for bot callback URLs);
  absent, such links keep their default new-tab behavior.
  */
  promptExternalLink?: ExternalLinkPrompter;
}

export interface SignedInNavigation {
  router: Router;
  /**
  Resolves the initial deep-link chat before the main dialog bootstrap is
  complete, allowing the thread to open while the sidebar loads.
  */
  prepareInitialRoute: (route: Route) => Promise<void>;
  /**
  Whether the route names something the signed-in account can open. The boot
  asks before it reads the archive for a shared link.
  */
  canOpen: (route: Route) => boolean;
  viewer: MediaViewerController;
  openViewer: (source: 'thread' | 'comments', messageId: number) => void;
  closeViewer: () => void;
  openChat: (chat: ChatDto, target?: { postId?: number; commentId?: number; topicId?: number }) => void;
  /**
  The forum chat whose topics list the thread pane is showing, or null when
  a thread (or nothing) is showing. Set by the route application: a forum
  chat route without a topic is the list, not a thread.
  */
  topicsChat: ChatDto | null;
  /**
  Opens one topic of a forum from its topics list: remembers the topic's
  title and read watermark for the open, then navigates to the topic route.
  */
  openTopic: (chatId: PeerId, topic: TopicDto) => void;
  /**
  Leaves the open topic thread for its forum's topics list.
  */
  backToTopics: () => void;
  /**
  Opens a search hit: the message's chat at the message itself. A chat the
  loaded list does not carry (a global hit) is kept as a transient dialog
  for this session, so the route and the thread can resolve it.
  */
  openSearchResult: (chat: ChatDto, message: MessageDto) => void;
  openForwardOrigin: (forward: MessageForwardDto) => void;
  /**
  Opens a chat the new-message picker found. A chat outside the loaded list
  is resolved like a Telegram link, so a public chat the account has not
  joined opens as its preview.
  */
  openFoundChat: (chat: ChatDto) => void;
  openArchive: () => void;
  leaveArchive: () => void;
  /**
  The settings screen's route, or null when it is closed. The section is null
  on the index (`/settings`); the screen decides what a null section shows at
  its width.
  */
  settings: { section: SettingsSection | null } | null;
  /**
  Opens settings over the current screen. The thread behind it stays mounted.
  */
  openSettings: () => void;
  /**
  Moves to a section. `replace` swaps the current entry instead of pushing
  one: the desktop rail is a tab switch, so leaving settings stays one back
  press, while the mobile index pushes and back returns to it.
  */
  openSettingsSection: (section: SettingsSection, options?: { replace?: boolean }) => void;
  /**
  Steps out of settings: a section returns to the index on a narrow screen,
  and the index (or the rail) leaves for the screen behind.
  */
  closeSettings: () => void;
  handleTelegramLink: (url: string) => boolean;
  /**
  The hrefs a claimed link is still resolving (an unknown chat, an invite,
  a sticker install). Message links matching one render pending; the set is
  empty the moment every resolution settles.
  */
  pendingLinkHrefs: ReadonlySet<string>;
  /**
  The open chat as a preview, or null when it is in the account's list. The
  thread renders Join instead of a composer then.
  */
  preview: ChatPreview | null;
  /**
  The private invite card, or null when none is open.
  */
  invite: PendingInvite | null;
  /**
  Joins the chat the invite card describes. A successful join replaces the
  card with the chat Telegram returned and refreshes the list; a pending
  request or a guard bot's web view is reported.
  */
  joinInvite: () => void;
  /**
  Closes the invite card without joining.
  */
  dismissInvite: () => void;
  /**
  Joins the open preview chat. A successful join replaces the preview with
  the chat Telegram returned and refreshes the list; a pending request or a
  guard bot's web view stays on the preview and is reported.
  */
  joinPreview: () => void;
  markRead: (chatId: PeerId, maxId: number) => void;
  /**
  Marks the whole chat read, including an unread backlog the thread has not
  loaded. A no-op when the chat has nothing unread.
  */
  markAllRead: (chatId: PeerId) => void;
}

/**
What a resolved target should open, beyond the chat itself.
*/
export interface ResolveRequest {
  postId?: number;
  commentId?: number;
  topicId?: number;
  /**
  The link that asked for the chat, whose own address is the most faithful
  handoff when the bridge cannot resolve it.
  */
  link?: TelegramLink;
}
