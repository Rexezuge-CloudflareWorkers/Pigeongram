import { useEffect, useState } from 'react';
import type { RefObject } from 'react';
import { DAY_PILL_IDLE_MS, dayLabelAtTop } from '../day-pill';

/**
The floating date pill: the transient label Telegram shows at the top of a
thread or comments list while the reader scrolls, then dismisses after a short
idle. It reads the in-flow separators rather than owning any date state, so the
label follows a fresh window, a prepended page and a pending send alike.
*/

interface DayPillProps {
  /**
  The list's scroll node. The list remounts per chat or post, so the owner
  passes the same identity it keys that node with and the listener moves with
  it.
  */
  scrollRef: RefObject<HTMLElement | null>;
  scope: string | number;
}

export function DayPill({ scrollRef, scope }: DayPillProps) {
  const [label, setLabel] = useState<string | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    const read = (): void => {
      setLabel(dayLabelAtTop(element, Array.from(element.querySelectorAll<HTMLElement>('[data-day-separator]'))));
    };
    let idle: ReturnType<typeof setTimeout> | undefined;
    const onScroll = (): void => {
      read();
      setVisible(true);
      if (idle !== undefined) clearTimeout(idle);
      idle = setTimeout(() => {
        idle = undefined;
        setVisible(false);
      }, DAY_PILL_IDLE_MS);
    };
    // A chat can open already scrolled to a linked post: the label must be
    // ready before the first scroll paints the pill.
    read();
    element.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      element.removeEventListener('scroll', onScroll);
      if (idle !== undefined) clearTimeout(idle);
    };
  }, [scrollRef, scope]);

  return (
    <div className="day-pill" data-visible={visible && label !== null} aria-hidden="true">
      {label}
    </div>
  );
}
