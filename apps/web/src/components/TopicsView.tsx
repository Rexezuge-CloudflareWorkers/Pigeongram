import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { formatListStamp } from '../format';
import type { ChatDto, PeerId, TopicDto } from '../types';
import { useTopics } from '../useTopics';
import { Badge } from './Badge';
import { Button } from './Button';
import { ChatPreviewBody } from './ChatPreviewBody';
import { Icon } from './Icon';
import { InlineError } from './InlineError';
import { Spinner } from './Spinner';

/**
A forum supergroup's topics, in the thread pane: the list a forum chat route
without a topic shows instead of a thread. It is a pane, not a history layer
of its own — the route already is the forum chat, and picking a topic pushes
the topic route over it, so Back returns here.

Memory-only like the member list: the first page is read on open and nothing
is persisted, because a stale topic (closed, renamed, its watermark moved)
served from disk would be worse than the round trip.
*/

/**
The fallback icon colours Telegram assigns topics, by the small constant the
engine carries. Anything else (a custom-emoji icon, a newer constant) falls
back to the accent dot.
*/
const TOPIC_COLORS: Readonly<Record<number, string>> = {
  6: '#6FB9F0',
  7: '#62BDBD',
  16: '#FF8A65',
  17: '#F48FB1',
  18: '#BA68C8',
  27: '#FFD54F',
};

interface TopicsViewProps {
  chat: ChatDto;
  onBack: () => void;
  /**
  Opens the picked topic through the shell's navigation (which remembers the
  row's title and read watermark for the thread open).
  */
  onOpenTopic: (chatId: PeerId, topic: TopicDto) => void;
}

export function TopicsView({ chat, onBack, onOpenTopic }: TopicsViewProps) {
  const { t } = useTranslation();
  const controller = useTopics(chat.id);

  return (
    <section className="thread anim-fade">
      <header className="thread-head">
        <button type="button" className="back" onClick={onBack} aria-label={t('a11y.backToChatList', 'Back To Chat List')}>
          <Icon name="arrow-left" />
        </button>
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-panel text-muted" aria-hidden="true">
          <Icon name="topics" />
        </span>
        <div className="thread-title">
          <span className="truncate text-title-md font-semibold">{chat.title}</span>
          <span className="thread-presence">{t('topics.title', 'Topics')}</span>
        </div>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
        {controller.loading ? (
          <div className="flex justify-center py-8">
            <Spinner />
          </div>
        ) : controller.error !== null && controller.topics.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-6 text-center">
            <p className="text-muted">{t('topics.loadError', 'Topics Could Not Be Loaded.')}</p>
            <Button variant="outlined" onClick={controller.retry}>
              {t('topics.retry', 'Retry')}
            </Button>
          </div>
        ) : controller.topics.length === 0 ? (
          <p className="py-6 text-center text-muted">{t('topics.empty', 'No Topics Yet.')}</p>
        ) : (
          <>
            {controller.error === null ? null : (
              <InlineError message={t('topics.loadError', 'Topics Could Not Be Loaded.')} onRetry={controller.retry} />
            )}
            <ul className="flex flex-col gap-1">
              {controller.topics.map((topic) => (
                <li key={topic.id}>
                  <TopicRow topic={topic} onOpen={() => onOpenTopic(chat.id, topic)} />
                </li>
              ))}
            </ul>
            {controller.nextOffset === null ? null : (
              <Button
                variant="outlined"
                onClick={controller.loadOlder}
                disabled={controller.loadingMore}
                aria-busy={controller.loadingMore}
              >
                {controller.loadingMore ? (
                  <Spinner inline size={14} label={t('common.loading', 'Loading…')} />
                ) : (
                  t('topics.loadOlder', 'Load Older Topics')
                )}
              </Button>
            )}
          </>
        )}
      </div>
    </section>
  );
}

function TopicRow({ topic, onOpen }: { topic: TopicDto; onOpen: () => void }) {
  const { t } = useTranslation();
  const color = topic.iconColor === null ? undefined : TOPIC_COLORS[topic.iconColor];
  const last = topic.lastMessage;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors hover:bg-panel focus-visible:bg-panel focus-visible:outline-none"
    >
      <span
        aria-hidden="true"
        data-topic-color={topic.iconColor ?? undefined}
        className="size-3 shrink-0 rounded-full bg-accent"
        style={color === undefined ? undefined : { backgroundColor: color }}
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium text-on-surface">{topicTitle(t, topic)}</span>
        {topic.draftText === null ? (
          <span className="chat-preview block truncate">{last === null ? '—' : <ChatPreviewBody message={last} />}</span>
        ) : (
          <span className="chat-preview chat-preview-draft block truncate">
            {t('topics.draft', 'Draft')}: {topic.draftText}
          </span>
        )}
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1">
        {last === null ? null : <span className="text-xs text-muted">{formatListStamp(last.date)}</span>}
        {topic.isClosed ? <span className="text-xs font-medium text-muted">{t('topics.closed', 'Closed')}</span> : null}
        {topic.unreadCount > 0 ? <Badge count={topic.unreadCount} /> : null}
      </span>
    </button>
  );
}

function topicTitle(t: TFunction, topic: TopicDto): string {
  if (topic.id === 1 && topic.title.trim() === '') return t('topics.general', 'General');
  return topic.title;
}
