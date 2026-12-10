import { useTranslation } from 'react-i18next';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { formatDay, isSameDay } from '../format';
import { groupMessages, messageRowSelector } from '../groups';
import { commentWebLink, messageWebLink } from '../links';
import type { PendingMessage } from '../outbox';
import type { ActiveReplyKeyboard } from '../reply-keyboard';
import type { CommentsThread } from '../state';
import { isNearTop, usePrependAnchor } from '../thread-paging';
import { settleToBottom } from '../thread-position';
import type { MessageButtonDto, MessageDto, MessageReactionDto, MessageReplyKeyboardButtonDto, PollDraft } from '../types';
import type { UploadRequest } from '../upload';
import type { DraftsController } from '../useDrafts';
import { Avatar } from './Avatar';
import { Composer } from './Composer';
import { InlineError } from './InlineError';
import { DayPill } from './DayPill';
import { Icon } from './Icon';
import { MessageRow } from './MessageRow';
import { MessageSkeleton } from './MessageSkeleton';
import { PendingMessageRow } from './PendingMessageRow';
import { Spinner } from './Spinner';

interface CommentsViewProps {
  thread: CommentsThread;
  loading: boolean;
  loadingOlder: boolean;
  /**
  Comments still on their way to Telegram, in submission order.
  */
  pending: readonly PendingMessage[];
  /**
  The failure of an open that painted no comments: the screen's inline error
  beside its retry. A failed page goes to the shell's toast instead.
  */
  error: string | null;
  /**
  Re-runs the read that failed; absent where there is nothing to re-run.
  */
  onRetry?: () => void;
  /**
  Comment ids playing their delete exit beat; their rows fade until the fold lands.
  */
  exitingIds: ReadonlySet<number>;
  /**
  Comment (or pinned post) ids with a reaction request in flight; their chips
  are disabled.
  */
  reactingIds: ReadonlySet<number>;
  /**
  Comment (or pinned post) ids with a vote in flight; their poll's answers are
  disabled.
  */
  votingIds: ReadonlySet<number>;
  /**
  Comment (or pinned post) ids with a callback button press in flight.
  */
  pressingButtonIds: ReadonlySet<number>;
  onBack: () => void;
  onLoadOlder: () => void;
  onSend: (text: string, replyTo?: number) => Promise<void>;
  onAttach: (request: UploadRequest) => Promise<void>;
  /**
  Creates a poll comment from the composer's dialog, into the discussion
  group this screen already posts into.
  */
  onCreatePoll: (draft: PollDraft, replyTo?: number) => Promise<void>;
  onRetryPending: (key: string) => void;
  onDiscardPending: (key: string) => void;
  onReact: (message: MessageDto, reaction: MessageReactionDto) => void;
  /**
  Starts forwarding a display group; an album forwards every member.
  */
  onForward: (messages: readonly MessageDto[]) => void;
  /**
  Asks to delete a comment for everyone. The confirmation is the shell's,
  shared with the thread; only the account's own comments are offered,
  because this screen does not carry the discussion group's rights.
  */
  onDelete: (messages: readonly MessageDto[]) => void;
  /**
  Casts a vote in a poll comment, or retracts it with `null`.
  */
  onVote: (message: MessageDto, options: number[] | null) => void;
  /**
  Presses an inline callback or copy button on the post or a comment.
  */
  onPressButton: (message: MessageDto, button: MessageButtonDto) => void;
  /**
  The discussion group's active reply keyboard, or null when it shows none.
  */
  replyKeyboard: ActiveReplyKeyboard | null;
  /**
  Presses a reply keyboard button. The reply target rides along, so a
  keyboard send matches a typed one.
  */
  onPressReplyKeyboard: (button: MessageReplyKeyboardButtonDto, replyTo?: number) => void;
  /**
  Opens the full-page viewer at a message's media (an album opens at the
  clicked member).
  */
  onOpenMedia: (messageId: number) => void;
  /**
  The account's drafts: the composer's restore seed and its saves. A draft
  saved before the thread existed is held locally until this screen
  resolves the discussion group, then flushed to the server draft.
  */
  drafts: DraftsController;
}

/**
The comments screen: the post being discussed, its thread from the linked
discussion group (oldest first, newest window on open) and a composer that
posts into the group. Replying to a comment rides the same composer.
*/
export function CommentsView({
  thread,
  loading,
  loadingOlder,
  pending,
  error,
  onRetry,
  exitingIds,
  reactingIds,
  votingIds,
  pressingButtonIds,
  onBack,
  onLoadOlder,
  onSend,
  onAttach,
  onCreatePoll,
  onRetryPending,
  onDiscardPending,
  onReact,
  onForward,
  onDelete,
  onVote,
  onPressButton,
  replyKeyboard,
  onPressReplyKeyboard,
  onOpenMedia,
  drafts,
}: CommentsViewProps) {
  const { t } = useTranslation();
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  // Like the thread, the reply target carries its post id so switching to
  // another post's thread invalidates a stale banner without an effect.
  const [replyingTo, setReplyingTo] = useState<{ postId: number; message: MessageDto } | null>(null);

  // Older comments are prepended above the viewport; keep the reader's row in
  // place. The post block above the list never changes, so only the first
  // comment's id matters.
  usePrependAnchor(
    scrollRef,
    `${String(thread.chat.id)}:${String(thread.post.id)}`,
    thread.comments[0]?.id ?? null,
    thread.comments.length,
  );

  const comments = thread.comments;
  const lastId = comments.at(-1)?.id ?? 0;
  // The controller scopes comment sends by post; another post's pending
  // entries stay in the outbox without appearing under this one.
  const postScope = `${String(thread.chat.id)}:${String(thread.post.id)}`;
  const pendingForPost = pending.filter((entry) => entry.scope === postScope);
  const lastPendingKey = pendingForPost.at(-1)?.key ?? null;
  useEffect(() => {
    const element = scrollRef.current;
    if (!element || !stickToBottom.current) return;
    element.scrollTop = element.scrollHeight;
  }, [lastId, lastPendingKey, thread.post.id, comments.length]);

  // Media loading after the first paint and the mobile keyboard both change the
  // list's height. A pinned view follows, so the end stays in view.
  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    return settleToBottom(element, () => stickToBottom.current);
    // The scroll node is keyed by the post and remounted on a switch; its
    // observers must follow the new node, not stay on the detached one.
  }, [thread.chat.id, thread.post.id]);

  const replyTarget = replyingTo !== null && replyingTo.postId === thread.post.id ? replyingTo.message : null;
  const discussionChatId = thread.discussionChatId;
  const discussionMessageId = thread.discussionMessageId;
  // The restored draft: the discussion peer's server draft once the thread
  // is resolved, else the local hold from before the thread existed. A
  // top-level draft's reply target is the root, which this screen never
  // shows as a reply chip, so only its text seeds the box.
  const draftSeed =
    discussionChatId === null || discussionMessageId === null
      ? drafts.localFor(thread.chat.id, thread.post.id)?.text
      : drafts.forComments(discussionChatId, discussionMessageId)?.text;
  // Once the thread resolves, a locally held draft becomes the server one.
  useEffect(() => {
    if (discussionChatId !== null && discussionMessageId !== null) {
      void drafts.flushLocal(thread.chat.id, thread.post.id, discussionChatId, discussionMessageId);
    }
  }, [discussionChatId, discussionMessageId, thread.chat.id, thread.post.id, drafts]);
  const commentById = useMemo(() => new Map(comments.map((comment) => [comment.id, comment])), [comments]);
  const groups = useMemo(() => groupMessages(comments), [comments]);
  // The day a pending comment falls on, when it is not the loaded list's last
  // day.
  const lastGroupDate = groups.at(-1)?.[0]?.date ?? null;

  const jumpToComment = (messageId: number): void => {
    const target = scrollRef.current?.querySelector(messageRowSelector(messageId));
    if (!(target instanceof HTMLElement)) return;
    target.scrollIntoView({ block: 'center', behavior: 'smooth' });
    target.classList.add('reply-flash');
    setTimeout(() => target.classList.remove('reply-flash'), 1200);
  };

  const send = (text: string, replyTo?: number): Promise<void> => {
    // The outbox carries the reply preview, so the composer is free for the
    // next comment before this send is acknowledged.
    setReplyingTo(null);
    return onSend(text, replyTo);
  };
  const attach = (request: UploadRequest): Promise<void> => {
    setReplyingTo(null);
    return onAttach(request);
  };
  const pressReplyKeyboard = (button: MessageReplyKeyboardButtonDto, replyTo?: number): void => {
    // A keyboard send consumes the reply target like any other send.
    setReplyingTo(null);
    onPressReplyKeyboard(button, replyTo);
  };

  return (
    <section className="thread comments anim-fade">
      <header className="thread-head">
        <button type="button" className="back" onClick={onBack} aria-label={t('a11y.backToChannel', 'Back To The Channel')}>
          <Icon name="arrow-left" />
        </button>
        <Avatar chatId={thread.chat.id} photo={thread.chat.photo} title={thread.chat.title} kind={thread.chat.kind} small />
        <div className="thread-title">
          <strong>{t('thread.comments', 'Comments')}</strong>
          <span className="muted small">{thread.chat.title}</span>
        </div>
      </header>
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          key={`${thread.chat.id}:${thread.post.id}`}
          className="messages thread-pane-in"
          ref={scrollRef}
          onScroll={(event) => {
            const element = event.currentTarget;
            stickToBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight < 80;
            // Read the next older page before the reader reaches the end of the
            // loaded window; the controller serializes the requests.
            if (thread.nextOffset !== null && !loadingOlder && isNearTop(element)) onLoadOlder();
          }}
        >
          <div className="comments-post">
            <MessageRow
              group={[thread.post]}
              chat={thread.chat}
              link={messageWebLink(thread.chat, thread.post.id)}
              original={null}
              showQuote={false}
              showAvatar={false}
              reacting={reactingIds.has(thread.post.id)}
              onReact={onReact}
              voting={votingIds.has(thread.post.id)}
              onVote={onVote}
              pressingButton={pressingButtonIds.has(thread.post.id)}
              onPressButton={onPressButton}
              onForward={onForward}
              onOpenMedia={onOpenMedia}
            />
          </div>
          <div className="day">{t('thread.commentCount', '{{count, number}} Comments', { count: thread.count })}</div>
          {comments.length > 0 && thread.nextOffset ? (
            <button type="button" className="load-older" disabled={loadingOlder} aria-busy={loadingOlder} onClick={onLoadOlder}>
              {loadingOlder ? (
                <Spinner inline size={14} label={t('common.loading', 'Loading…')} />
              ) : (
                t('thread.loadOlderComments', 'Load Older Comments')
              )}
            </button>
          ) : null}
          {loading && comments.length === 0 ? <MessageSkeleton label={t('thread.loadingComments', 'Loading Comments…')} avatars /> : null}
          {!loading && comments.length === 0 ? (
            <p className="muted pad anim-fade-in">
              {thread.count === 0
                ? t('thread.noComments', 'No Comments Yet — Be The First.')
                : t('thread.noCommentsLoaded', 'No Comments Loaded.')}
            </p>
          ) : null}
          {groups.map((group, index) => {
            const anchor = group[0];
            return (
              <Fragment key={anchor.id}>
                {index === 0 || !isSameDay(groups[index - 1][0].date, anchor.date) ? (
                  <div className="day" data-day-separator>
                    {formatDay(anchor.date)}
                  </div>
                ) : null}
                <MessageRow
                  group={group}
                  chat={thread.chat}
                  link={commentWebLink(thread.chat, thread.post.id, anchor.id)}
                  showAvatar
                  original={
                    anchor.reply?.origin === 'same_chat' && anchor.reply.messageId !== null
                      ? (commentById.get(anchor.reply.messageId) ?? null)
                      : null
                  }
                  showQuote={quoteVisible(anchor, thread, commentById)}
                  isNew={group.some((message) => thread.newMessageIds.has(message.id))}
                  isExiting={group.some((message) => exitingIds.has(message.id))}
                  reacting={reactingIds.has(anchor.id)}
                  onReact={onReact}
                  voting={votingIds.has(anchor.id)}
                  onVote={onVote}
                  pressingButton={group.some((message) => pressingButtonIds.has(message.id))}
                  onPressButton={onPressButton}
                  onReply={(target) => setReplyingTo({ postId: thread.post.id, message: target })}
                  onForward={onForward}
                  onDelete={onDelete}
                  canDeleteOthers={false}
                  onJump={jumpToComment}
                  onOpenMedia={onOpenMedia}
                />
              </Fragment>
            );
          })}
          {pendingForPost.map((entry, index) => (
            <Fragment key={entry.key}>
              {index === 0 && (lastGroupDate === null || !isSameDay(lastGroupDate, entry.createdAt)) ? (
                <div className="day" data-day-separator>
                  {formatDay(entry.createdAt)}
                </div>
              ) : null}
              <PendingMessageRow entry={entry} onRetry={onRetryPending} onDiscard={onDiscardPending} />
            </Fragment>
          ))}
        </div>
        <DayPill scrollRef={scrollRef} scope={`${thread.chat.id}:${thread.post.id}`} />
      </div>
      {error && comments.length === 0 && pendingForPost.length === 0 ? (
        <InlineError message={error} {...(onRetry !== undefined && { onRetry })} className="mx-3 mb-3 rounded-lg" />
      ) : null}
      <Composer
        placeholder={replyKeyboard?.keyboard.placeholder ?? t('a11y.commentPlaceholder', 'Comment')}
        replyTarget={replyTarget}
        botCommands={thread.botCommands}
        replyKeyboard={replyKeyboard}
        onCancelReply={() => setReplyingTo(null)}
        onSend={send}
        onAttach={attach}
        onCreatePoll={onCreatePoll}
        onPressReplyKeyboard={pressReplyKeyboard}
        initialText={draftSeed}
        onDraftSync={(text, replyToId) =>
          void drafts.saveForComments({
            channelId: thread.chat.id,
            postId: thread.post.id,
            discussionChatId,
            rootId: discussionMessageId,
            text,
            replyToId,
          })
        }
      />
    </section>
  );
}

/**
Top-level comments carry a reply header pointing at the thread's root, which
Telegram shows without a quote. Replies to comments render their quote only
when it says something: the loaded original, the original the engine read for
an out-of-window reply, or a named cross-chat sender.
*/
function quoteVisible(comment: MessageDto, thread: CommentsThread, commentsById: Map<number, MessageDto>): boolean {
  const reply = comment.reply;
  if (!reply) return false;
  if (reply.messageId !== null && reply.messageId === thread.discussionMessageId) return false;
  if (reply.origin === 'same_chat') {
    if (reply.messageId === null) return false;
    return commentsById.has(reply.messageId) || reply.text !== '' || reply.mediaKind !== null;
  }
  return true;
}
