import { useCallback, useEffect, useRef, useState } from 'react';
import type { FocusEvent, PointerEvent as ReactPointerEvent } from 'react';

/**
How long the mouse may rest before the viewer's caption overlay fades out.
*/
export const CAPTION_IDLE_MS = 1000;

/**
Idle auto-hide for the media viewer's caption overlay.

The caption starts visible and fades out after `CAPTION_IDLE_MS` without mouse
movement. The countdown arms only once a mouse or pen has actually moved over
the viewer, so a touch reader (no hover, no idle pointer) always keeps the
caption. Any mouse movement or keydown wakes it and restarts the countdown;
changing `resetKey` (gallery navigation, a different caption) does the same.

While the pointer is over the caption, or focus is inside it, the caption is
pinned visible — that is where text is selected, scrolled and clicked through.
The returned handlers also stop pointer events at the caption, so a gesture
that starts on the text never zooms the photo or swipes the gallery behind it.
*/
export function useMediaViewerCaptionIdle(enabled: boolean, resetKey: string) {
  // Keyed by `resetKey`: navigating to another item (or another caption)
  // reads as not-hidden without an effect having to reset the state.
  const [record, setRecord] = useState({ key: resetKey, hidden: false });
  const hidden = record.key === resetKey ? record.hidden : false;
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const mouseSeen = useRef(false);
  const pinned = useRef(false);
  const keyRef = useRef(resetKey);

  const arm = useCallback(
    (key: string): void => {
      if (timer.current !== undefined) clearTimeout(timer.current);
      timer.current = undefined;
      if (!enabled || !mouseSeen.current || pinned.current) return;
      timer.current = setTimeout(() => {
        timer.current = undefined;
        if (!pinned.current && keyRef.current === key) setRecord({ key, hidden: true });
      }, CAPTION_IDLE_MS);
    },
    [enabled],
  );

  const wake = useCallback((): void => {
    setRecord({ key: keyRef.current, hidden: false });
    arm(keyRef.current);
  }, [arm]);

  useEffect(() => {
    keyRef.current = resetKey;
    arm(resetKey);
    return () => {
      if (timer.current !== undefined) clearTimeout(timer.current);
      timer.current = undefined;
    };
  }, [arm, resetKey]);

  useEffect(() => {
    const onPointerMove = (event: PointerEvent): void => {
      if (event.pointerType === 'touch') return;
      mouseSeen.current = true;
      wake();
    };
    const onKeyDown = (): void => wake();
    addEventListener('pointermove', onPointerMove);
    addEventListener('keydown', onKeyDown);
    return () => {
      removeEventListener('pointermove', onPointerMove);
      removeEventListener('keydown', onKeyDown);
    };
  }, [wake]);

  // Over/out (not enter/leave) so caption children are covered too: moving
  // between the caption and its own text neither pins twice nor unpins.
  const pin = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>): void => {
      if (event.pointerType === 'touch') return;
      if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
      pinned.current = true;
      wake();
    },
    [wake],
  );
  const unpin = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>): void => {
      if (event.pointerType === 'touch') return;
      if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
      pinned.current = false;
      wake();
    },
    [wake],
  );
  const pinFocus = useCallback((): void => {
    pinned.current = true;
    wake();
  }, [wake]);
  const unpinFocus = useCallback(
    (event: FocusEvent<HTMLDivElement>): void => {
      if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
      pinned.current = false;
      wake();
    },
    [wake],
  );
  const swallow = useCallback((event: ReactPointerEvent<HTMLDivElement>): void => {
    event.stopPropagation();
  }, []);

  return {
    hidden,
    handlers: {
      onPointerOver: pin,
      onPointerOut: unpin,
      onPointerDown: swallow,
      onPointerMove: swallow,
      onPointerUp: swallow,
      onPointerCancel: swallow,
      onFocus: pinFocus,
      onBlur: unpinFocus,
    },
  };
}
