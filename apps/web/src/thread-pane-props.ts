import type { CommentsController } from './comments-controller';
import type { ThreadController } from './thread-controller';
import type { ChatDto, DraftDto, MessageDto, PeerId, PresenceDto, TopicDto } from './types';
import type { DraftsController } from './useDrafts';
import type { TypingIndicator } from './state/typing';
import type { ChatPreview } from './navigation-types';

/**
The conversation pane's props, split from `ThreadPane.tsx` to keep that
component under the god-file cap — the same split `ThreadView` already
makes with `thread-view-props.ts`. The calls half rides beside the props
it shapes.
*/

/**
The calls' half of the app shell, as the conversation pane sees it.
*/
interface ThreadPaneCalls {
  startCall: (chatId: number) => void;
  /**
  Whether a call is already up. The header's call button is disabled then:
  the controller refuses the second call anyway, but a disabled button says
  so before the tap.
  */
  callActive: boolean;
}

export interface ThreadPaneProps {
  threads: ThreadController;
  comments: CommentsController;
  /**
  The open chat, or null while no chat is open.
  */
  selected: ChatDto | null;
  /**
  The open chat's live presence, kept current by the dialogs.
  */
  presence: PresenceDto | null;
  /**
  Who is composing in the open chat right now, while anyone is; the header
  shows it in place of the presence underneath it.
  */
  typing: TypingIndicator | null;
  /**
  Whether the open chat sits in the account's archive.
  */
  archived: boolean;
  /**
  The open chat as a preview when the account has not joined it; Join takes
  the composer's place.
  */
  preview: ChatPreview | null;
  /**
  Joins the open preview chat.
  */
  onJoin: () => void;
  /**
  Whether the open chat is in the loaded list, so the archive move is
  meaningful. A chat reached through search is transient.
  */
  canArchive: boolean;
  /**
  Whether the open chat's notifications are muted.
  */
  muted: boolean;
  /**
  Whether the open chat is in the loaded list, so muting it is meaningful. A
  chat reached through search is transient.
  */
  canMute: boolean;
  /**
  Asks to mute or unmute the open chat's notifications; the shell owns the
  duration picker and the write.
  */
  onRequestMute: () => void;
  /**
  Whether the open chat carries the manual unread mark.
  */
  unreadMarked?: boolean;
  /**
  Marks the open chat as unread, or clears its mark. Absent for a chat with
  no dialog in the loaded list, whose mark has no row to fold into.
  */
  onSetUnreadMarked?: (marked: boolean) => void;
  /**
  The open chat's auto-delete period in seconds, as the loaded dialog carries
  it: `0` when off, null when the read did not carry one.
  */
  autoDeletePeriodSeconds: number | null;
  /**
  Whether the open chat's auto-delete timer may be set (capability and a
  dialog in the loaded list).
  */
  canSetAutoDelete: boolean;
  /**
  Sets the open chat's auto-delete timer, or clears it with `0`.
  */
  onSetAutoDelete: (periodSeconds: number) => Promise<void>;
  /**
  Reports a failure to the shell's toast: the header's profile editor has
  no toast of its own.
  */
  onError: (message: string) => void;
  /**
  Whether the open chat's peer is blocked.
  */
  blocked: boolean;
  /**
  Whether the peer may be blocked or unblocked from the open chat.
  */
  canBlock: boolean;
  /**
  Asks to block or unblock the open chat's peer. The shell owns the
  confirmation and the write.
  */
  onRequestBlock: () => void;
  /**
  Whether the open chat is one the account can leave: a joined group or
  channel it did not create. Telegram's refusal is the backstop.
  */
  canLeave: boolean;
  /**
  Asks to leave the open chat. The shell owns the confirmation and the write.
  */
  onLeaveChat: () => void;
  /**
  Opens a member's 1:1 chat from the participant list.
  */
  onOpenChat: (chat: ChatDto) => void;
  /**
  The account's own user id, for the member list's self row.
  */
  selfId: PeerId | null;
  /**
  The latest live member change the shell folded, for the header's
  participant list to re-read on.
  */
  memberChange: { chatId: PeerId; seq: number } | null;
  /**
  Asks for the open private chat's history to be deleted; absent where the
  chat cannot be written.
  */
  onDeleteChat?: () => void;
  onBack: () => void;
  /**
  Moves the open chat into the archive, or back out of it. The promise
  settles when the move is done.
  */
  onSetArchived: (archived: boolean) => Promise<void>;
  /**
  The account's calls: the header starts one, and a call in progress
  disables the button.
  */
  calls: ThreadPaneCalls;
  /**
  Opens the search overlay scoped to the open chat.
  */
  onSearch: () => void;
  onForward: (messages: readonly MessageDto[]) => void;
  onOpenMedia: (source: 'thread' | 'comments', messageId: number) => void;
  onReadThrough: (chatId: PeerId, maxId: number) => void;
  /**
  Marks the whole chat read, including an unread backlog the thread has not
  loaded. The down-arrow jump uses it before reading the newest window.
  */
  onMarkAllRead: (chatId: PeerId) => void;
  onOpenComments: (message: MessageDto) => void;
  /**
  Opens one of the chat's pinned messages at its post, even when it sits
  outside the loaded window. The shell owns the navigation.
  */
  onOpenPost: (messageId: number) => void;
  /**
  The account's drafts, for the comments composer's restore and saves.
  */
  drafts: DraftsController;
  /**
  The open chat's dialog-row draft, the fallback when the drafts map holds
  none for it (the boot read failed, say).
  */
  selectedDialogDraft: DraftDto | null;
  /**
  The forum chat whose topics list fills the pane instead of a thread, or
  null while a thread shows.
  */
  topicsChat: ChatDto | null;
  /**
  The latest live topic change the shell folded (a topic service message
  for its chat), for the topics pane to re-read its first page on.
  */
  topicsChange?: { chatId: PeerId; seq: number } | null;
  onOpenTopic: (chatId: PeerId, topic: TopicDto) => void;
  /**
  Leaves the open topic for the topics list (the header's back in a topic).
  */
  onBackToTopics: () => void;
}
