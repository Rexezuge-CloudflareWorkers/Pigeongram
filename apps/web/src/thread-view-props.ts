import type { PendingMessage } from './outbox';
import type { ActiveReplyKeyboard } from './reply-keyboard';
import type { ThreadPositionMemory } from './thread-position';
import type {
  BotCommandDto,
  ChatDto,
  DraftDto,
  MessageButtonDto,
  MessageDto,
  MessageReactionDto,
  MessageReplyKeyboardButtonDto,
  PeerId,
  PollDraft,
  PresenceDto,
  StickerDto,
} from './types';
import type { TypingIndicator } from './state/typing';
import type { UploadRequest } from './upload';

/**
The thread screen's props, split from `ThreadView.tsx` to keep that component
under the god-file cap. The contract is what `App` forwards from the thread
controller plus the view-only unread and focus anchors.
*/
export interface ThreadViewProps {
  chat: ChatDto | null;
  /**
  The open chat's live presence. It rides beside the chat rather than inside
  it, so a peer coming online does not replace the chat object the view's
  effects depend on.
  */
  presence: PresenceDto | null;
  /**
  Who is composing in the open chat right now, while anyone is. It rides
  beside the presence for the same reason: an ephemeral live state must not
  replace the chat object underneath it.
  */
  typing: TypingIndicator | null;
  /**
  The open forum topic's title, under the chat name while nobody types.
  Null outside a topic (and on a deep link that named only the topic id).
  */
  topicTitle?: string | null;
  /**
  The forum topic this thread shows (`1` is General, null a plain chat): the
  pending rows filter to the open topic's own sends, never another topic's.
  */
  topicId?: number | null;
  /**
  Whether the open chat sits in the account's archive. The header offers the
  move in the direction the chat is not in: an archived chat can be brought
  back, a chat in the list can be put away.
  */
  archived: boolean;
  /**
  The open chat as a public preview, when the account has not joined it:
  Join takes the composer's place, and the message actions that would write
  (reply, react, vote, press a callback) are not offered. Null for a chat in
  the account's list.
  */
  preview: { joining: boolean; requested: boolean } | null;
  /**
  Joins the preview chat, or sends the join request an admin has to approve.
  */
  onJoin: () => void;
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
  /**
  Whether the open chat carries the manual unread mark.
  */
  unreadMarked?: boolean;
  /**
  Marks the open chat as unread, or clears its mark. Absent where the chat
  has no dialog in the loaded list to fold the mark into.
  */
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
  Reports a failure to the shell's toast: the header's profile editor has
  no toast of its own.
  */
  onError: (message: string) => void;
  /**
  Whether the open chat's peer is blocked: the composer is replaced by the
  blocked notice with an Unblock action.
  */
  blocked: boolean;
  /**
  Whether the peer may be blocked or unblocked from the open chat: the
  capability and a dialog in the loaded list.
  */
  canBlock: boolean;
  /**
  Asks to block or unblock the open chat's peer. The shell owns the
  confirmation (blocking) and the write; unblocking writes at once.
  */
  onRequestBlock: () => void;
  /**
  Whether the open chat is one the account can leave: a joined group or
  channel it did not create.
  */
  canLeave: boolean;
  /**
  Opens the search overlay scoped to the open chat.
  */
  onSearch: () => void;
  messages: MessageDto[];
  loading: boolean;
  loadingOlder: boolean;
  loadingNewer: boolean;
  /**
  Whether a page older than the loaded window may still exist. When false,
  the top of the thread is the start of the chat's history.
  */
  hasMoreOlder: boolean;
  /**
  Ids of messages that arrived after the window landed and so animate in.
  The view passes each group through as `isNew` when its first member is in
  this set; history, paging and cache paints render without motion.
  */
  newMessageIds: ReadonlySet<number>;
  /**
  Ids of messages playing their delete exit beat; their rows fade in place
  until the deletion fold removes them.
  */
  exitingIds: ReadonlySet<number>;
  /**
  Messages still on their way to Telegram, in submission order. The view
  filters them to the open chat and renders them after the loaded list.
  */
  pending: readonly PendingMessage[];
  /**
  The failure of an open that painted nothing: the pane shows the
  load-failed card in the list's place. Background failures go to the
  shell's toast instead.
  */
  error: string | null;
  /**
  Re-runs the last open, for the load-failed card's Try Again.
  */
  onRetryOpen: () => void;
  /**
  Whether the chat is one Telegram no longer offers to this account: the pane
  replaces the message list and the composer with the unavailable card, since
  no retry could bring the chat back.
  */
  unavailable: boolean;
  /**
  The slash-command menu of the open chat, empty for a chat without one.
  It is read together with the thread's window, so the composer offers the
  menu as soon as the thread is there.
  */
  botCommands: readonly BotCommandDto[];
  /**
  The text Telegram shows in an empty chat: a bot's description, or a
  group's description. Null when the chat has none.
  */
  description: string | null;
  /**
  The chat's active reply keyboard, or null when it shows none. The active
  one is the newest message's markup, which may sit outside the loaded
  window.
  */
  replyKeyboard: ActiveReplyKeyboard | null;
  /**
  Message ids with a reaction request in flight; their chips are disabled.
  */
  reactingIds: ReadonlySet<number>;
  /**
  Message ids with a vote in flight; their polls' answers are disabled.
  */
  votingIds: ReadonlySet<number>;
  /**
  Message ids with a callback button press in flight.
  */
  pressingButtonIds: ReadonlySet<number>;
  /**
  Id of the last outgoing message the peer has read. Own messages up to it
  render a double check; later ones a single sent check.
  */
  readOutboxMaxId: number;
  /**
  The message the unread divider sits above: the first unread message of the
  window the chat opened with. Reading advances the watermark but not the
  line, and the line stays for as long as the chat is open; reopening the
  chat computes a fresh one. Null when the chat opened fully read.
  */
  unreadDividerId: number | null;
  /**
  A linked post the chat was opened for: the first window lands on it (and
  flashes it) instead of on the first unread message; null when the chat was
  opened normally.
  */
  focusMessageId: number | null;
  /**
  The chat's newest pinned message, or null when it holds none. The view's
  banner names it; opening the pinned list is the reader's next tap.
  */
  pinnedMessage: MessageDto | null;
  /**
  Whether the loaded range reaches the chat's newest known message. False
  while an unread backlog or an older linked post leaves messages beyond the
  window: the view holds the pin back and reads the next newer page as the
  reader approaches the end, with "Load Newer Messages" as its fallback.
  */
  atLatest: boolean;
  /**
  The open thread's remembered place, so returning from the comments screen
  lands where the reader left instead of at the divider or the bottom.
  */
  positions: ThreadPositionMemory;
  onBack: () => void;
  /**
  Leaves the open topic for the forum's topics list; the header's back
  affordance uses it instead of `onBack` while a topic is open.
  */
  onBackToTopics?: () => void;
  /**
  Asks to leave the open chat. The shell owns the confirmation and the write.
  */
  onLeaveChat: () => void;
  /**
  Asks for the open chat to be deleted: a private chat's history, or a
  group or channel the account created. Absent for other groups, channels
  and previews, which have no such write.
  */
  onDeleteChat?: () => void;
  /**
  Moves the open chat into the archive, or back out of it. The promise
  settles when the move is done.
  */
  onSetArchived: (archived: boolean) => Promise<void>;
  /**
  Starts a voice call to the open chat. The header only offers it for a
  person, so the callback is never asked to call a group.
  */
  onCall: () => void;
  /**
  Whether a call is already up. The header's call button is disabled then:
  the controller refuses the second call anyway, but a disabled button says
  so before the tap.
  */
  callActive: boolean;
  onLoadOlder: () => void;
  /**
  Reads the page after the loaded window, towards the chat's newest message.
  */
  onLoadNewer: () => void;
  /**
  Marks the chat read and reads the newest window, for the down-arrow jump:
  a backlog or an older linked post is left behind in one action.
  */
  onJumpToLatest: () => Promise<void>;
  onSend: (text: string, replyTo?: number) => Promise<void>;
  /**
  Queues the draft for a future send time instead of sending it now.
  */
  onSchedule: (text: string, scheduleDate: number, replyTo?: number) => Promise<void>;
  /**
  Opens the chat's scheduled queue from the header's menu.
  */
  onOpenScheduled: () => void;
  /**
  Opens a member's 1:1 chat from the participant list.
  */
  onOpenChat: (chat: ChatDto) => void;
  /**
  The account's own user id, for the member list's self row.
  */
  selfId: PeerId | null;
  /**
  The latest live member change the shell folded: the participant list in
  the header re-reads when the change is for the open chat.
  */
  memberChange: { chatId: PeerId; seq: number } | null;
  /**
  The message the composer is editing, or null when it is composing a new
  message.
  */
  editing: MessageDto | null;
  /**
  Starts editing a message: the composer pre-fills its text and saves the
  edit instead of sending. Reply and edit are exclusive, so starting one
  clears the other.
  */
  onEdit: (message: MessageDto) => void;
  /**
  Pins a message in its chat, or unpins it.
  */
  onPin: (message: MessageDto, pinned: boolean) => void;
  onCancelEdit: () => void;
  /**
  Saves the edited message's text; the composer keeps its draft until this
  resolves.
  */
  onSaveEdit: (text: string) => Promise<void>;
  onAttach: (request: UploadRequest) => Promise<void>;
  /**
  Sends a sticker the composer's picker offered, with the open reply target
  and the pack identity the engine can fall back to.
  */
  onSendSticker: (sticker: StickerDto, set: { id: string; accessHash: string } | null, replyTo?: number) => Promise<void>;
  /**
  Creates a poll from the composer's dialog. The view offers it only in a
  group or channel — a user account cannot poll a private chat — and only
  where the caller supplies it.
  */
  onCreatePoll?: (draft: PollDraft, replyTo?: number) => Promise<void>;
  onRetryPending: (key: string) => void;
  onDiscardPending: (key: string) => void;
  onReact: (message: MessageDto, reaction: MessageReactionDto) => void;
  /**
  Starts forwarding a display group; an album forwards every member.
  */
  onForward: (messages: readonly MessageDto[]) => void;
  /**
  Asks to delete a display group for everyone: the confirmation and the
  request belong to the shell, which owns the dialog both screens share.
  */
  onDelete: (messages: readonly MessageDto[]) => void;
  /**
  Casts a vote in a poll message, or retracts it with `null`.
  */
  onVote: (message: MessageDto, options: number[] | null) => void;
  /**
  Presses an inline callback or copy button on a message.
  */
  onPressButton: (message: MessageDto, button: MessageButtonDto) => void;
  /**
  Presses a reply keyboard button. A text button sends its text; `replyTo`
  carries the composer's reply target so the send matches a typed one.
  */
  onPressReplyKeyboard: (button: MessageReplyKeyboardButtonDto, replyTo?: number) => void;
  /**
  The draft Telegram holds for the open chat, restored into the composer:
  the text seeds the box and the reply target is rehydrated once the loaded
  window holds it. Null when Telegram holds none (or in a preview).
  */
  draft: DraftDto | null;
  /**
  Keeps the server draft in step with the composer while composing.
  */
  onDraftSync: (chatId: PeerId, text: string, replyToId?: number) => void;
  onOpenComments: (message: MessageDto) => void;
  /**
  Opens the pinned list, where every pin is a row that jumps to its post.
  */
  onOpenPinned: () => void;
  /**
  Opens the full-page viewer at a message's media (an album opens at the
  clicked member).
  */
  onOpenMedia: (messageId: number) => void;
  /**
  Reports the highest message id the viewport proves read, for the chat the
  watermark was measured in (a pending report can outlive a switch).
  */
  onReadThrough: (chatId: PeerId, maxId: number) => void;
}
