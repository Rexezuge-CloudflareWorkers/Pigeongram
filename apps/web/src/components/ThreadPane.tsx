import { useDataSaver } from '../data-saver';
import { threadReachesLatest } from '../thread-state';
import type { ThreadPaneProps } from '../thread-pane-props';
import { draftMatchesTopic } from '../state/draft';
import { usePinnedMessages } from '../usePinnedMessages';
import { CommentsView } from './CommentsView';
import { DeleteMessagesDialog } from './DeleteMessagesDialog';
import { PinnedMessagesDialog } from './PinnedMessagesDialog';
import { ScheduledMessagesDialog } from './ScheduledMessagesDialog';
import { ThreadView } from './ThreadView';
import { TopicsView } from './TopicsView';

/**
The `newMessageIds` of no thread: the state between chats carries no
arrival bookkeeping, so nothing animates there.
*/
const NO_NEW_MESSAGE_IDS: ReadonlySet<number> = new Set();

/**
The conversation pane: the comments screen when it is open, the chat thread
otherwise. Split out of `App.tsx` so the app shell stays readable (and under
the god-file cap) while the two views keep their own props.
*/
export function ThreadPane({
  threads,
  comments,
  selected,
  presence,
  typing,
  archived,
  preview,
  onJoin,
  canArchive,
  muted,
  canMute,
  onRequestMute,
  unreadMarked,
  onSetUnreadMarked,
  autoDeletePeriodSeconds,
  canSetAutoDelete,
  onSetAutoDelete,
  onError,
  blocked,
  canBlock,
  onRequestBlock,
  canLeave,
  onOpenChat,
  selfId,
  memberChange,
  onLeaveChat,
  onDeleteChat,
  onBack,
  onSetArchived,
  calls,
  onSearch,
  onForward,
  onOpenMedia,
  onReadThrough,
  onMarkAllRead,
  onOpenComments,
  onOpenPost,
  drafts,
  selectedDialogDraft,
  topicsChat,
  topicsChange,
  onOpenTopic,
  onBackToTopics,
}: ThreadPaneProps) {
  // The pinned list is the pane's own overlay: it reads on demand and follows
  // the thread's pin revision, so it is instantiated before either branch.
  // The device's data-saver choice gates both its reads and its visibility.
  const threadTopicId = threads.thread?.topicId ?? null;
  const { loadPinnedMessages } = useDataSaver();
  const pinned = usePinnedMessages({
    chatId: threads.thread?.chat.id ?? null,
    topicId: threadTopicId,
    revision: threads.pinnedRevision,
    enabled: loadPinnedMessages,
  });
  if (comments.thread) {
    return (
      <>
        <CommentsView
          thread={comments.thread}
          loading={comments.loading}
          loadingOlder={comments.loadingOlder}
          pending={comments.pending}
          error={comments.error}
          onRetry={() => void comments.retry()}
          exitingIds={comments.deletion.exitingIds}
          reactingIds={comments.reactingIds}
          votingIds={comments.votingIds}
          pressingButtonIds={comments.pressingButtonIds}
          replyKeyboard={comments.replyKeyboard}
          onBack={onBack}
          onLoadOlder={() => void comments.loadOlder()}
          onSend={comments.send}
          onAttach={comments.attach}
          onCreatePoll={comments.sendPoll}
          onRetryPending={comments.retryPending}
          onDiscardPending={comments.discardPending}
          onReact={comments.react}
          onForward={onForward}
          onDelete={comments.deletion.request}
          onVote={comments.vote}
          onPressButton={comments.pressButton}
          onPressReplyKeyboard={comments.pressReplyKeyboardButton}
          onOpenMedia={(messageId) => onOpenMedia('comments', messageId)}
          drafts={drafts}
        />
        <DeleteMessagesDialog deletion={comments.deletion} />
      </>
    );
  }
  if (topicsChat !== null) {
    const topicRevision = topicsChange && topicsChange.chatId === topicsChat.id ? topicsChange.seq : 0;
    return <TopicsView chat={topicsChat} onBack={onBack} onOpenTopic={onOpenTopic} onError={onError} topicRevision={topicRevision} />;
  }
  return (
    <>
      <ThreadView
        chat={selected}
        presence={presence}
        typing={typing}
        topicTitle={threads.thread?.topicId ? (threads.thread.topicTitle ?? null) : null}
        topicId={threads.thread?.topicId ?? null}
        onBackToTopics={threads.thread?.topicId ? onBackToTopics : undefined}
        archived={archived}
        preview={preview === null ? null : { joining: preview.joining, requested: preview.requested }}
        onJoin={onJoin}
        canArchive={canArchive}
        muted={muted}
        canMute={canMute}
        onRequestMute={onRequestMute}
        unreadMarked={unreadMarked}
        onSetUnreadMarked={onSetUnreadMarked}
        autoDeletePeriodSeconds={autoDeletePeriodSeconds}
        canSetAutoDelete={canSetAutoDelete}
        onSetAutoDelete={onSetAutoDelete}
        onError={onError}
        blocked={blocked}
        canBlock={canBlock}
        onRequestBlock={onRequestBlock}
        canLeave={canLeave}
        messages={threads.thread?.messages ?? []}
        loading={threads.loading}
        loadingOlder={threads.loadingOlder}
        loadingNewer={threads.loadingNewer}
        hasMoreOlder={threads.thread?.hasMoreOlder ?? false}
        newMessageIds={threads.thread?.newMessageIds ?? NO_NEW_MESSAGE_IDS}
        exitingIds={threads.deletion.exitingIds}
        pending={threads.pending}
        error={threads.error}
        onRetryOpen={() => void threads.retryOpen()}
        unavailable={threads.unavailable}
        botCommands={threads.botCommands}
        description={threads.description}
        replyKeyboard={threads.replyKeyboard}
        reactingIds={threads.reactingIds}
        votingIds={threads.votingIds}
        pressingButtonIds={threads.pressingButtonIds}
        readOutboxMaxId={threads.thread?.readOutboxMaxId ?? 0}
        unreadDividerId={threads.thread?.unreadDividerId ?? null}
        focusMessageId={threads.thread?.focusMessageId ?? null}
        pinnedMessage={threads.thread?.pinnedMessage ?? null}
        atLatest={threads.thread === null || threadReachesLatest(threads.thread)}
        positions={threads.positions}
        onBack={onBack}
        onLeaveChat={onLeaveChat}
        onOpenChat={onOpenChat}
        selfId={selfId}
        memberChange={memberChange}
        onDeleteChat={onDeleteChat}
        onSetArchived={onSetArchived}
        onSearch={onSearch}
        onCall={() => {
          if (selected) calls.startCall(selected.id);
        }}
        callActive={calls.callActive}
        onLoadOlder={() => void threads.loadOlder()}
        onLoadNewer={() => void threads.loadNewer()}
        onJumpToLatest={async () => {
          if (!selected) return;
          onMarkAllRead(selected.id);
          await threads.jumpToLatest();
        }}
        onSend={threads.send}
        onSchedule={threads.schedule}
        onOpenScheduled={() => threads.scheduled.openList()}
        editing={threads.editing}
        onEdit={threads.startEdit}
        onPin={threads.setPinned}
        onCancelEdit={threads.cancelEdit}
        onSaveEdit={threads.saveEdit}
        onAttach={threads.attach}
        onSendSticker={threads.sendSticker}
        onCreatePoll={threads.sendPoll}
        onRetryPending={threads.retryPending}
        onDiscardPending={threads.discardPending}
        onReact={threads.react}
        onForward={onForward}
        onDelete={threads.deletion.request}
        onVote={threads.vote}
        onPressButton={threads.pressButton}
        onPressReplyKeyboard={threads.pressReplyKeyboardButton}
        draft={
          preview !== null || selected === null
            ? null
            : (drafts.forChat(selected.id, threadTopicId) ??
              (selectedDialogDraft !== null && draftMatchesTopic(selectedDialogDraft.topicId, threadTopicId) ? selectedDialogDraft : null))
        }
        onDraftSync={(chatId, text, replyToId) => void drafts.save(chatId, text, replyToId, threadTopicId)}
        onReadThrough={onReadThrough}
        onOpenMedia={(messageId) => onOpenMedia('thread', messageId)}
        onOpenComments={onOpenComments}
        onOpenPinned={pinned.openList}
      />
      <DeleteMessagesDialog deletion={threads.deletion} />
      {selected === null ? null : <PinnedMessagesDialog chat={selected} controller={pinned} onOpenPost={onOpenPost} />}
      {selected === null || preview !== null ? null : <ScheduledMessagesDialog controller={threads.scheduled} />}
    </>
  );
}
