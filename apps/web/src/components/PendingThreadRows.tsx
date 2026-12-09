import { Fragment } from 'react';
import { formatDay, isSameDay } from '../format';
import type { PendingMessage } from '../outbox';
import { PendingMessageRow } from './PendingMessageRow';

/**
The pending sends at the foot of a thread window, with the day separator
when the first of them falls on a later day than the loaded list's last
group. Split out of `ThreadView` to keep that module under the god-file cap.
*/
export function PendingThreadRows({
  entries,
  lastGroupDate,
  onRetry,
  onDiscard,
}: {
  entries: readonly PendingMessage[];
  lastGroupDate: number | null;
  onRetry: (key: string) => void;
  onDiscard: (key: string) => void;
}) {
  return (
    <>
      {entries.map((entry, index) => (
        <Fragment key={entry.key}>
          {index === 0 && (lastGroupDate === null || !isSameDay(lastGroupDate, entry.createdAt)) ? (
            <div className="day" data-day-separator>
              {formatDay(entry.createdAt)}
            </div>
          ) : null}
          <PendingMessageRow entry={entry} onRetry={onRetry} onDiscard={onDiscard} />
        </Fragment>
      ))}
    </>
  );
}
