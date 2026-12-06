import { isSameDay } from './format';
import type { MessageDto } from './types';

/**
Where a display group sits in a run of consecutive bubbles from one sender:
the bubbles of a run draw as one stack, with tightened inner corners and the
tail on the last one only. A run breaks on a different sender or direction, a
service message, a new day, the unread line, or a pause of `RUN_GAP_MS`.
*/
export type MessageRun = 'single' | 'first' | 'middle' | 'last';

const RUN_GAP_MS = 5 * 60 * 1000;

function joins(previous: MessageDto, next: MessageDto, unreadDividerId: number | null): boolean {
  if (
    previous.service ||
    next.service ||
    previous.outgoing !== next.outgoing ||
    previous.senderId !== next.senderId ||
    next.id === unreadDividerId
  ) {
    return false;
  }
  return isSameDay(previous.date, next.date) && next.date - previous.date < RUN_GAP_MS;
}

export function messageRun(groups: readonly (readonly MessageDto[])[], index: number, unreadDividerId: number | null): MessageRun {
  const current = groups[index];
  const previous = index > 0 ? groups[index - 1] : null;
  const next = index + 1 < groups.length ? groups[index + 1] : null;
  const previousLast = previous?.at(-1);
  const currentLast = current.at(-1);
  const joinsPrevious = previousLast !== undefined && joins(previousLast, current[0], unreadDividerId);
  const joinsNext =
    next !== null &&
    currentLast !== undefined &&
    next.every((message) => message.id !== unreadDividerId) &&
    joins(currentLast, next[0], unreadDividerId);
  if (joinsPrevious && joinsNext) return 'middle';
  if (joinsPrevious) return 'last';
  if (joinsNext) return 'first';
  return 'single';
}
