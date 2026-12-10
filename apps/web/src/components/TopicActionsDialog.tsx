import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { createTopic, deleteTopicHistory, editTopic, reorderPinnedTopics, setTopicClosed, setTopicPinned } from '../api';
import { failureText } from '../failure';
import type { ChatDto, TopicDto } from '../types';
import { Button } from './Button';
import { Dialog } from './Dialog';
import { TOPIC_COLORS } from './TopicsView';

/**
The topic management dialog: create a topic (title and icon colour), or
act on one (rename, close or reopen, pin or unpin, move within the pinned
block, delete its history). An overlay beside the topics pane, not a
history layer, like the member dialogs.

Every write is answer-first: the controls disable while the bridge call
is in flight, a refusal toasts through `onError` and the dialog stays,
and a success hands the change to `onChanged` (the parent refetches its
list, which hands this dialog the fresh topic row). Create and delete
close the dialog on success; rename, close, pin and move stay open on
the refreshed row.

The icon colour is offered only at creation: Telegram fixes it then, and
mtcute's edit takes a custom-emoji icon (a `Long`), never a colour.
Custom-emoji icons are out of scope.
*/

const TITLE_MAX = 128;

interface TopicActionsDialogProps {
  chat: ChatDto;
  /**
  The topic being acted on, or null to create a new one. The parent passes
  the row its list currently holds, so a refetch refreshes this dialog.
  */
  topic: TopicDto | null;
  /**
  The loaded topics, for computing a move inside the pinned block.
  */
  topics: TopicDto[];
  onClose: () => void;
  /**
  A write answered: carries the fresh topic when the bridge answered one.
  */
  onChanged: (topic?: TopicDto) => void;
  onError: (message: string) => void;
  returnFocus?: () => void;
  exiting?: boolean;
}

export function TopicActionsDialog({
  chat,
  topic,
  topics,
  onClose,
  onChanged,
  onError,
  returnFocus,
  exiting = false,
}: TopicActionsDialogProps) {
  const { t } = useTranslation();
  const baseId = useId();
  const creating = topic === null;
  const [title, setTitle] = useState(topic?.title ?? '');
  const [iconColor, setIconColor] = useState<number | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const trimmedTitle = title.trim();
  const titleValid = trimmedTitle.length > 0 && trimmedTitle.length <= TITLE_MAX;
  const titleChanged = !creating && trimmedTitle.length > 0 && trimmedTitle !== (topic?.title.trim() ?? '');

  // The swatches are the topics pane's own palette keys, derived here (not
  // at module load: the pane imports this dialog, so its palette is only
  // initialized by render time) so the two can never drift apart.
  const iconColors: readonly number[] = Object.keys(TOPIC_COLORS).map(Number);

  const pinnedOrder = topics.filter((entry) => entry.isPinned).map((entry) => entry.id);
  const pinnedIndex = topic === null ? -1 : pinnedOrder.indexOf(topic.id);
  const canMoveUp = pinnedIndex > 0;
  const canMoveDown = pinnedIndex >= 0 && pinnedIndex < pinnedOrder.length - 1;

  /**
  Runs one write answer-first: busy until the bridge answers, a refusal
  toasts and the dialog stays, a success reports through `onChanged` and
  closes only when `closeAfter` says so (create and delete).
  */
  const perform = async (write: () => Promise<TopicDto | void>, closeAfter: boolean): Promise<void> => {
    if (busy) return;
    setBusy(true);
    try {
      const fresh = await write();
      setBusy(false);
      if (fresh === undefined) onChanged();
      else onChanged(fresh);
      if (closeAfter) onClose();
    } catch (failure) {
      setBusy(false);
      onError(failureText(failure));
    }
  };

  const create = (): void =>
    void perform(async () => {
      const answer = await createTopic({
        chatId: chat.id,
        title: trimmedTitle,
        ...(iconColor !== undefined && { iconColor }),
      });
      return answer.topic;
    }, true);

  const saveTitle = (): void =>
    void perform(async () => {
      if (topic === null) return;
      const answer = await editTopic({ chatId: chat.id, topicId: topic.id, title: trimmedTitle });
      return answer.topic;
    }, false);

  const toggleClosed = (): void =>
    void perform(async () => {
      if (topic === null) return;
      await setTopicClosed({ chatId: chat.id, topicId: topic.id, closed: !topic.isClosed });
    }, false);

  const togglePinned = (): void =>
    void perform(async () => {
      if (topic === null) return;
      await setTopicPinned({ chatId: chat.id, topicId: topic.id, pinned: !topic.isPinned });
    }, false);

  const move = (direction: 1 | -1): void =>
    void perform(async () => {
      const order = [...pinnedOrder];
      const at = pinnedIndex;
      const swapWith = at + direction;
      if (at < 0 || swapWith < 0 || swapWith >= order.length) return;
      const moved = order[at];
      order[at] = order[swapWith];
      order[swapWith] = moved;
      await reorderPinnedTopics({ chatId: chat.id, topicIds: order });
    }, false);

  const remove = (): void =>
    void perform(async () => {
      if (topic === null) return;
      await deleteTopicHistory({ chatId: chat.id, topicId: topic.id });
    }, true);

  const inputClass =
    'w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-fg outline-none focus-visible:border-accent disabled:opacity-50';

  return (
    <Dialog
      title={creating ? t('topics.newTopic', 'New Topic') : t('topics.editTopic', 'Edit Topic')}
      className="max-w-[420px]"
      busy={busy}
      onClose={onClose}
      returnFocus={returnFocus ?? (() => {})}
      exiting={exiting}
      actions={
        <>
          <Button variant="text" onClick={onClose} disabled={busy} data-dialog-cancel>
            {t('common.cancel', 'Cancel')}
          </Button>
          {creating ? (
            <Button onClick={create} disabled={!titleValid || busy}>
              {busy ? t('common.working', 'Working…') : t('topics.createTopic', 'Create Topic')}
            </Button>
          ) : (
            <Button variant="text" onClick={onClose} disabled={busy}>
              {t('common.close', 'Close')}
            </Button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <label htmlFor={`${baseId}-title`} className="flex items-baseline justify-between text-sm font-medium text-fg">
            <span>{t('topics.topicTitle', 'Topic Title')}</span>
            <span className="text-xs font-normal text-muted">
              {t('topics.titleCount', '{{count}} Of {{max}}', { count: title.length, max: TITLE_MAX })}
            </span>
          </label>
          <input
            id={`${baseId}-title`}
            className={inputClass}
            value={title}
            maxLength={TITLE_MAX}
            placeholder={t('topics.topicTitle', 'Topic Title')}
            disabled={busy}
            onChange={(event) => setTitle(event.target.value)}
          />
        </div>

        {creating ? (
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium text-fg">{t('topics.iconColor', 'Icon Color')}</span>
            <div className="flex items-center gap-2">
              {iconColors.map((color) => (
                <button
                  key={color}
                  type="button"
                  data-topic-icon-color={color}
                  aria-label={t('a11y.topicIconColor', 'Topic colour {{color}}', { color })}
                  aria-pressed={iconColor === color}
                  disabled={busy}
                  onClick={() => setIconColor(color)}
                  className={`size-8 rounded-full transition-transform focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-40 ${
                    iconColor === color ? 'ring-2 ring-primary ring-offset-2 ring-offset-surface' : ''
                  }`}
                  style={{ backgroundColor: TOPIC_COLORS[color] }}
                />
              ))}
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <Button variant="outlined" className="w-full" onClick={saveTitle} disabled={!titleChanged || busy}>
              {t('topics.saveTitle', 'Save Title')}
            </Button>
            {topic.id === 1 ? null : (
              <Button variant="outlined" className="w-full" onClick={toggleClosed} disabled={busy}>
                {topic.isClosed ? t('topics.reopenTopic', 'Reopen Topic') : t('topics.closeTopic', 'Close Topic')}
              </Button>
            )}
            <Button variant="outlined" className="w-full" onClick={togglePinned} disabled={busy}>
              {topic.isPinned ? t('topics.unpinTopic', 'Unpin Topic') : t('topics.pinTopic', 'Pin Topic')}
            </Button>
            {topic.isPinned ? (
              <>
                <Button variant="outlined" className="w-full" onClick={() => move(-1)} disabled={!canMoveUp || busy}>
                  {t('topics.moveUp', 'Move Up')}
                </Button>
                <Button variant="outlined" className="w-full" onClick={() => move(1)} disabled={!canMoveDown || busy}>
                  {t('topics.moveDown', 'Move Down')}
                </Button>
              </>
            ) : null}
            {confirmDelete ? (
              <div className="flex flex-col gap-2 rounded-lg border border-error/40 p-3">
                <span className="font-medium text-fg">{t('topics.deleteConfirmTitle', 'Delete This Topic And Its History?')}</span>
                <div className="flex justify-end gap-2">
                  <Button variant="text" onClick={() => setConfirmDelete(false)} disabled={busy}>
                    {t('common.cancel', 'Cancel')}
                  </Button>
                  <Button tone="danger" onClick={remove} disabled={busy}>
                    {busy ? t('common.working', 'Working…') : t('common.delete', 'Delete')}
                  </Button>
                </div>
              </div>
            ) : (
              <Button variant="text" tone="danger" className="w-full" onClick={() => setConfirmDelete(true)} disabled={busy}>
                {t('topics.deleteTopicHistory', 'Delete Topic History')}
              </Button>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}
