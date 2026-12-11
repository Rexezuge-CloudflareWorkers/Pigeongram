import type { TypingIndicator } from './state/typing';
import type { ChatDto, PeerId, PresenceDto } from './types';

/**
The thread header's props, split from `ThreadHeader.tsx` to keep that
component under the god-file cap — the same split `thread-view-props.ts`
makes for the view.
*/
export interface ThreadHeaderProps {
  chat: ChatDto;
  presence: PresenceDto | null;
  /**
  Who is composing in this chat right now, while anyone is: the subtitle
  shows it in place of the presence underneath, the way the official clients
  do, and hands the line back when the entry expires or cancels.
  */
  typing: TypingIndicator | null;
  /**
  The open topic's title, shown under the chat name when nobody is typing.
  */
  topicTitle?: string | null;
  archived: boolean;
  onBack: () => void;
  /**
  Leaves the open topic for the forum's topics list; absent outside a topic.
  */
  onBackToTopics?: () => void;
  /**
  Moves the chat into the archive, or back out of it. The promise settles
  when the move is done, so the confirmation can wait for it.
  */
  onSetArchived: (archived: boolean) => Promise<void>;
  /**
  Whether the chat is in the loaded list, so the archive move is meaningful.
  A chat reached through search is transient: it has no folder to move.
  */
  canArchive: boolean;
  /**
  Whether the open chat's notifications are muted.
  */
  muted: boolean;
  /**
  Whether the chat is in the loaded list, so muting it is meaningful. A chat
  reached through search is transient: it has no dialog to mute.
  */
  canMute: boolean;
  /**
  Asks to mute or unmute the open chat's notifications. The shell owns the
  duration picker and the write; unmuting writes at once.
  */
  onRequestMute: () => void;
  // Whether the open chat carries the manual unread mark (its menu item reads accordingly).
  unreadMarked?: boolean;
  // Marks the open chat as unread, or clears its mark (absent with no dialog in the loaded list).
  onSetUnreadMarked?: (marked: boolean) => void;
  /**
  The open chat's auto-delete period in seconds, as the loaded dialog carries
  it: `0` when off, null when the read did not carry one.
  */
  autoDeletePeriodSeconds: number | null;
  /**
  Whether the open chat's auto-delete timer may be set: the dialog's
  capability and a chat in the loaded list. A transient preview has neither.
  */
  canSetAutoDelete: boolean;
  /**
  Sets the open chat's auto-delete timer, or clears it with `0`. The promise
  settles when the change is done.
  */
  onSetAutoDelete: (periodSeconds: number) => Promise<void>;
  /**
  Reports a profile-edit failure to the shell's toast.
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
  Whether this is a group or channel the account has joined and can leave.
  Telegram does not let a creator leave, so that case is withheld.
  */
  canLeave: boolean;
  /**
  Asks to leave this chat. The shell owns the confirmation and the write.
  */
  onLeaveChat: () => void;
  /**
  Deletes a private chat, or a group/channel the account created; absent
  for other groups, channels and previews.
  */
  onDeleteChat?: () => void;
  /**
  Opens the search overlay scoped to this chat.
  */
  onSearch: () => void;
  /**
  Starts a voice call to the chat. Only a person can be called, so the
  button is offered for a user and for nobody else.
  */
  onCall: () => void;
  /**
  Whether a call is already up; the button is disabled until it ends.
  */
  callActive: boolean;
  /**
  Opens the chat's scheduled queue.
  */
  onOpenScheduled: () => void;
  /**
  Opens a member's 1:1 chat from the participant list, through the shell's
  own navigation — the same handler the new-chat picker uses.
  */
  onOpenChat: (chat: ChatDto) => void;
  /**
  The account's own user id, so its member row offers no actions.
  */
  selfId: PeerId | null;
  /**
  The latest live member change the shell folded, chat and sequence: the
  participant list re-reads when the change is for the open chat.
  */
  memberChange: { chatId: PeerId; seq: number } | null;
}
