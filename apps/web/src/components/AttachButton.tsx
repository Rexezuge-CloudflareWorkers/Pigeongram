import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { capturePointer, releasePointer } from '../pointer';
import { Icon } from './Icon';
import { Presence } from './Presence';
import { AnchoredMenu, useAnchoredMenu } from './useAnchoredMenu';

/**
The composer's attach button: a click opens the file picker, exactly as it
always has. When the caller also offers creations beyond files (today:
a poll), the button grows a menu above it, reached four ways — hovering
with a fine pointer, long-pressing on touch, right-clicking, and the
arrow keys on the focused button. Without a creation to offer the button
is the plain picker button it was before.
*/

const HOVER_OPEN_MS = 300;
const HOVER_CLOSE_MS = 300;
const LONG_PRESS_MS = 500;
const LONG_PRESS_SLOP_PX = 10;

interface AttachButtonProps {
  onAttach: () => void;
  /**
  Opens the poll dialog; absent means files are the only attachment and no
  menu is offered.
  */
  onCreatePoll?: () => void;
}

export function AttachButton({ onAttach, onCreatePoll }: AttachButtonProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [focusOnOpen, setFocusOnOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const openTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const press = useRef<{
    x: number;
    y: number;
    pointerId: number;
    element: HTMLButtonElement;
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);
  const suppressClick = useRef(false);
  const wantFocus = useRef(false);

  const clearTimers = useCallback((): void => {
    if (openTimer.current !== null) clearTimeout(openTimer.current);
    if (closeTimer.current !== null) clearTimeout(closeTimer.current);
    openTimer.current = null;
    closeTimer.current = null;
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  const { menuRef, position, onKeyDown } = useAnchoredMenu({
    open: open && onCreatePoll !== undefined,
    onClose: () => setOpen(false),
    anchor: () => {
      const trigger = triggerRef.current;
      return trigger ? { kind: 'trigger', rect: trigger.getBoundingClientRect() } : null;
    },
    placement: 'above',
    focusOnOpen,
    trigger: triggerRef,
    returnFocus: () => {
      if (wantFocus.current) triggerRef.current?.focus();
    },
  });

  const openMenu = useCallback(
    (focus: boolean): void => {
      clearTimers();
      wantFocus.current = focus;
      setFocusOnOpen(focus);
      if (focus && open) {
        // Already open without focus (hover): a keyboard opening still
        // wants the first item focused, which the hook only does on the
        // open transition.
        menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus();
        return;
      }
      setOpen(true);
    },
    [clearTimers, menuRef, open],
  );

  const closeMenu = useCallback((): void => {
    clearTimers();
    setOpen(false);
  }, [clearTimers]);

  const cancelPress = useCallback((): void => {
    if (press.current === null) return;
    clearTimeout(press.current.timer);
    releasePointer(press.current.element, press.current.pointerId);
    press.current = null;
  }, []);

  useEffect(() => cancelPress, [cancelPress]);

  if (onCreatePoll === undefined) {
    return (
      <button
        type="button"
        className="attach"
        data-icon-only
        aria-label={t('composer.attachFiles', 'Attach Files')}
        title={t('composer.attachFiles', 'Attach Files')}
        onClick={onAttach}
      >
        <Icon name="attach" size={18} />
      </button>
    );
  }

  const hoverCapable = (): boolean => typeof matchMedia === 'function' && matchMedia('(hover: hover) and (pointer: fine)').matches;

  const onTriggerEnter = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    if ((event.pointerType !== 'mouse' && event.pointerType !== 'pen') || !hoverCapable()) return;
    clearTimers();
    openTimer.current = setTimeout(() => openMenu(false), HOVER_OPEN_MS);
  };

  const scheduleClose = (): void => {
    clearTimers();
    closeTimer.current = setTimeout(() => setOpen(false), HOVER_CLOSE_MS);
  };

  const onTriggerLeave = (): void => {
    if (openTimer.current !== null) clearTimeout(openTimer.current);
    openTimer.current = null;
    if (open) scheduleClose();
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    if (event.pointerType === 'mouse') return;
    cancelPress();
    const element = event.currentTarget;
    capturePointer(element, event.pointerId);
    press.current = {
      x: event.clientX,
      y: event.clientY,
      pointerId: event.pointerId,
      element,
      timer: setTimeout(() => {
        if (press.current === null) return;
        releasePointer(press.current.element, press.current.pointerId);
        press.current = null;
        suppressClick.current = true;
        openMenu(false);
      }, LONG_PRESS_MS),
    };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    if (press.current === null) return;
    if (Math.abs(event.clientX - press.current.x) > LONG_PRESS_SLOP_PX || Math.abs(event.clientY - press.current.y) > LONG_PRESS_SLOP_PX) {
      cancelPress();
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="attach"
        data-icon-only
        aria-label={t('composer.attachFiles', 'Attach Files')}
        title={t('composer.attachFiles', 'Attach Files')}
        aria-haspopup="menu"
        aria-expanded={open}
        onPointerEnter={onTriggerEnter}
        onPointerLeave={onTriggerLeave}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={cancelPress}
        onPointerCancel={cancelPress}
        onContextMenu={(event) => {
          event.preventDefault();
          cancelPress();
          openMenu(true);
        }}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
          event.preventDefault();
          openMenu(true);
        }}
        onClick={() => {
          if (suppressClick.current) {
            suppressClick.current = false;
            return;
          }
          closeMenu();
          onAttach();
        }}
      >
        <Icon name="attach" size={18} />
      </button>
      <Presence visible={open}>
        {open ? (
          <AnchoredMenu
            menuRef={menuRef}
            position={position}
            onKeyDown={onKeyDown}
            className="w-[220px] max-w-[calc(100vw-16px)] p-2"
            label={t('a11y.attachMenu', 'Attachment options')}
            onPointerEnter={() => clearTimers()}
            onPointerLeave={scheduleClose}
          >
            <button
              type="button"
              role="menuitem"
              className="flex min-h-12 w-full items-center gap-3 rounded-lg px-3 text-left font-medium transition-colors hover:bg-panel-2 focus-visible:bg-panel-2 focus-visible:outline-none"
              onClick={() => {
                closeMenu();
                onCreatePoll();
              }}
            >
              <Icon name="poll" className="text-muted" />
              <span>{t('poll.createPoll', 'Create Poll')}</span>
            </button>
          </AnchoredMenu>
        ) : null}
      </Presence>
    </>
  );
}
