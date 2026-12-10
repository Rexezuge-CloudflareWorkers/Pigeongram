import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from './Button';
import { Dialog } from './Dialog';
import { InlineError } from './InlineError';

/**
The composer's schedule picker, reached from the send button's options menu.
The caller owns the draft and the queue write; this dialog owns only the
chosen time and hands it back as unix milliseconds once it is in the future.
It is mounted only while open, so every opening starts from the default time.
*/

interface ScheduleSendDialogProps {
  onClose: () => void;
  onConfirm: (scheduleDate: number) => void;
  /**
  The send button gets focus back when the dialog closes, whether the queue
  write was accepted or cancelled.
  */
  returnFocus: () => void;
  /**
  Whether the dialog is animating out; the parent keeps it mounted for the
  exit beat.
  */
  exiting?: boolean;
}

function localInputValue(date: Date): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function defaultTime(): string {
  const next = new Date(Date.now() + 60 * 60 * 1000);
  next.setMinutes(Math.ceil(next.getMinutes() / 15) * 15, 0, 0);
  return localInputValue(next);
}

export function ScheduleSendDialog({ onClose, onConfirm, returnFocus, exiting = false }: ScheduleSendDialogProps) {
  const { t } = useTranslation();
  const [value, setValue] = useState(defaultTime);
  const [error, setError] = useState<string | null>(null);

  const confirm = (): void => {
    const scheduleDate = new Date(value).getTime();
    if (!Number.isFinite(scheduleDate) || scheduleDate <= Date.now()) {
      setError(t('scheduled.futureTime', 'Choose A Future Time.'));
      return;
    }
    setError(null);
    onClose();
    void Promise.resolve(onConfirm(scheduleDate)).catch(() => {});
  };

  return (
    <Dialog
      title={t('scheduled.schedule', 'Schedule Message')}
      className="max-w-[420px]"
      onClose={onClose}
      returnFocus={returnFocus}
      exiting={exiting}
      actions={
        <>
          <Button variant="text" onClick={onClose} data-dialog-cancel>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button onClick={confirm} disabled={value.length === 0}>
            {t('scheduled.sendLater', 'Send Later')}
          </Button>
        </>
      }
    >
      <label className="flex flex-col gap-2 text-sm">
        {t('scheduled.sendAt', 'Send At')}
        <input
          type="datetime-local"
          className="rounded-lg border border-outline bg-surface px-3 py-2 text-on-surface"
          value={value}
          min={localInputValue(new Date())}
          onChange={(event) => {
            setValue(event.target.value);
            setError(null);
          }}
        />
      </label>
      {error === null ? null : <InlineError message={error} className="mt-3 rounded-lg" />}
    </Dialog>
  );
}
