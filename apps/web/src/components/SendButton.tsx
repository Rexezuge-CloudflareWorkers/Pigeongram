import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { capturePointer, releasePointer } from '../pointer';
import { Icon } from './Icon';
import { Presence } from './Presence';
import { ScheduleSendDialog } from './ScheduleSendDialog';
import { AnchoredMenu, useAnchoredMenu } from './useAnchoredMenu';

/**
The composer's send/microphone button. When there is text to send it also
carries the scheduling option: a press-and-hold opens a small menu, and a
right-click (or the keyboard's Context Menu key) opens the same menu. There is
no second clock button in the action row. The long hold swallows the click
that follows it, so a schedule never doubles as an immediate send.
*/

const LONG_PRESS_MS = 500;
const LONG_PRESS_SLOP_PX = 10;

interface SendButtonProps {
  canRecord: boolean;
  editing: boolean;
  disabled: boolean;
  /**
  Scheduling is offered only for a non-empty draft outside edit mode and only
  where the caller can queue a message (the comments composer cannot).
  */
  scheduleEnabled: boolean;
  onStartRecording: () => void;
  onScheduleDate: (scheduleDate: number) => void;
}

interface Press {
  x: number;
  y: number;
  pointerId: number;
  element: HTMLButtonElement;
  timer: ReturnType<typeof setTimeout>;
}

export function SendButton({ canRecord, editing, disabled, scheduleEnabled, onStartRecording, onScheduleDate }: SendButtonProps) {
  const { t } = useTranslation();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const press = useRef<Press | null>(null);
  const suppressClick = useRef(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const menuId = useId();

  const focusTrigger = useCallback((): void => {
    triggerRef.current?.focus();
  }, []);

  const { menuRef, position, onKeyDown } = useAnchoredMenu({
    open: menuOpen,
    onClose: () => {
      setMenuOpen(false);
      suppressClick.current = false;
    },
    anchor: () => {
      const trigger = triggerRef.current;
      return trigger ? { kind: 'trigger', rect: trigger.getBoundingClientRect() } : null;
    },
    trigger: triggerRef,
    returnFocus: focusTrigger,
  });

  const cancelPress = (): void => {
    const current = press.current;
    if (current === null) return;
    clearTimeout(current.timer);
    press.current = null;
    releasePointer(current.element, current.pointerId);
  };

  useEffect(
    () => () => {
      const current = press.current;
      if (current !== null) clearTimeout(current.timer);
    },
    [],
  );

  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    // A new press is a new intent; the hold's click suppression belongs only
    // to the release that immediately follows the hold.
    suppressClick.current = false;
    // A mouse holds its own path: a right-click opens the menu, a left-click
    // sends. Touch and pen get the long hold the official clients use.
    if (!scheduleEnabled || event.pointerType === 'mouse') return;
    cancelPress();
    const { clientX: x, clientY: y, pointerId } = event;
    const element = event.currentTarget;
    capturePointer(element, pointerId);
    press.current = {
      x,
      y,
      pointerId,
      element,
      timer: setTimeout(() => {
        press.current = null;
        suppressClick.current = true;
        setMenuOpen(true);
      }, LONG_PRESS_MS),
    };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    const current = press.current;
    if (current === null) return;
    if (Math.abs(event.clientX - current.x) > LONG_PRESS_SLOP_PX || Math.abs(event.clientY - current.y) > LONG_PRESS_SLOP_PX) {
      cancelPress();
    }
  };

  const label = canRecord
    ? t('composer.recordVoice', 'Record Voice Message')
    : editing
      ? t('common.save', 'Save')
      : t('common.send', 'Send');

  return (
    <>
      <button
        ref={triggerRef}
        type={canRecord ? 'button' : 'submit'}
        aria-label={label}
        title={label}
        aria-haspopup={scheduleEnabled ? 'menu' : undefined}
        aria-expanded={scheduleEnabled ? menuOpen : undefined}
        data-icon-only
        className={`send-morph${canRecord ? ' is-mic' : ''}`}
        disabled={disabled}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={cancelPress}
        onPointerCancel={cancelPress}
        onContextMenu={(event) => {
          if (!scheduleEnabled) return;
          event.preventDefault();
          cancelPress();
          setMenuOpen(true);
        }}
        onClick={(event) => {
          if (suppressClick.current) {
            suppressClick.current = false;
            event.preventDefault();
            return;
          }
          if (canRecord) onStartRecording();
        }}
      >
        <Icon name={editing ? 'check' : 'send'} size={18} className="is-send" />
        <Icon name="mic" size={18} className="is-mic" />
      </button>
      <Presence visible={menuOpen}>
        {menuOpen ? (
          <AnchoredMenu
            menuRef={menuRef}
            position={position}
            onKeyDown={onKeyDown}
            id={menuId}
            className="w-[220px] max-w-[calc(100vw-16px)] p-2"
            label={t('a11y.scheduleMessage', 'Schedule message')}
          >
            <button
              type="button"
              role="menuitem"
              className="flex min-h-12 w-full items-center gap-3 rounded-lg px-3 text-left font-medium transition-colors hover:bg-panel-2 focus-visible:bg-panel-2 focus-visible:outline-none"
              onClick={() => {
                suppressClick.current = false;
                setMenuOpen(false);
                setDialogOpen(true);
              }}
            >
              <Icon name="schedule" className="text-muted" />
              <span>{t('scheduled.schedule', 'Schedule Message')}</span>
            </button>
          </AnchoredMenu>
        ) : null}
      </Presence>
      <Presence visible={dialogOpen}>
        {dialogOpen ? (
          <ScheduleSendDialog
            onClose={() => {
              suppressClick.current = false;
              setDialogOpen(false);
            }}
            onConfirm={(scheduleDate) => {
              suppressClick.current = false;
              setDialogOpen(false);
              onScheduleDate(scheduleDate);
            }}
            returnFocus={focusTrigger}
          />
        ) : null}
      </Presence>
    </>
  );
}
