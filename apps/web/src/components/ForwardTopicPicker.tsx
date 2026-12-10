import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import type { ChatDto, TopicDto } from '../types';
import { useTopics } from '../useTopics';
import { Button } from './Button';
import { InlineError } from './InlineError';
import { Spinner } from './Spinner';

/**
The topics stage of the forward picker: a forum destination is not complete
until its topic is picked, so choosing one swaps the chat list for this
stage. Picking a topic completes the destination (General is `1`, sent as
chosen; the engine omits the wire addressing there) and the caller returns
to the chats stage with that destination pending its confirmation.

Rows stay simple — the topic's title (General falls back to the catalogue
word when Telegram names none) and a Closed mark — because this stage
answers one question only. The list is memory-only through `useTopics`,
like the topics pane: a stale roster served from disk would be worse than
the round trip. Back lives in the picker's header, so it stays available
while this read is loading or failed.
*/

interface ForwardTopicPickerProps {
  chat: ChatDto;
  /**
  Hands the picked topic and its display label (the General fallback
  resolved) to the picker, which completes the destination with them.
  */
  onPick: (topic: TopicDto, label: string) => void;
}

export function ForwardTopicPicker({ chat, onPick }: ForwardTopicPickerProps) {
  const { t } = useTranslation();
  const controller = useTopics(chat.id);

  if (controller.loading) {
    return (
      <div className="flex flex-1 justify-center py-8">
        <Spinner />
      </div>
    );
  }

  if (controller.error !== null && controller.topics.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center gap-3 px-4 py-6 text-center">
        <p className="m-0 text-muted">{t('topics.loadError', 'Topics Could Not Be Loaded.')}</p>
        <Button variant="outlined" onClick={controller.retry}>
          {t('topics.retry', 'Retry')}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-2">
      {controller.error === null ? null : (
        <InlineError message={t('topics.loadError', 'Topics Could Not Be Loaded.')} onRetry={controller.retry} className="rounded-lg" />
      )}
      {controller.topics.length === 0 ? (
        <p className="m-0 px-2 py-6 text-center text-sm text-muted">{t('topics.empty', 'No Topics Yet.')}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-1 p-0" aria-label={t('topics.title', 'Topics')}>
          {controller.topics.map((topic) => (
            <li key={topic.id}>
              <button
                type="button"
                onClick={() => onPick(topic, topicLabel(t, topic))}
                className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors hover:bg-panel focus-visible:bg-panel focus-visible:outline-none"
              >
                <span className="min-w-0 flex-1 truncate font-medium text-on-surface">{topicLabel(t, topic)}</span>
                {topic.isClosed ? <span className="shrink-0 text-xs font-medium text-muted">{t('topics.closed', 'Closed')}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function topicLabel(t: TFunction, topic: TopicDto): string {
  if (topic.id === 1 && topic.title.trim() === '') return t('topics.general', 'General');
  return topic.title;
}
