import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { formatServicePeriod } from '../service-format';
import { Button } from './Button';
import { Dialog } from './Dialog';

/**
The chat's auto-delete picker: the official presets, plus the current value
when another client set one outside them. Mounted only while open, so every
opening starts from the chat's current period; the caller owns the write.

`0` is Off. A current period of `null` means the loaded dialog did not carry
one — no preset is preselected, and Save waits for a choice. A non-preset
current value keeps its own checked row, formatted like any other period,
so the reader can see (and keep, by cancelling) a timer this client would
never have offered.
*/

interface AutoDeleteDialogProps {
  /**
  The chat's current period in seconds: `0` when off, null when unknown.
  */
  periodSeconds: number | null;
  busy: boolean;
  onClose: () => void;
  onConfirm: (periodSeconds: number) => void;
  returnFocus: () => void;
  exiting?: boolean;
}

/**
Off, then Telegram's own one-day / one-week / one-month / one-year presets.
*/
const PRESETS: readonly number[] = [0, 86_400, 604_800, 2_678_400, 31_536_000];

function presetLabel(t: TFunction, periodSeconds: number): string {
  return periodSeconds === 0 ? t('autoDelete.off', 'Off') : formatServicePeriod(t, periodSeconds);
}

export function AutoDeleteDialog({ periodSeconds, busy, onClose, onConfirm, returnFocus, exiting = false }: AutoDeleteDialogProps) {
  const { t } = useTranslation();
  const [selected, setSelected] = useState<number | null>(periodSeconds);
  const options = periodSeconds !== null && periodSeconds > 0 && !PRESETS.includes(periodSeconds) ? [periodSeconds, ...PRESETS] : PRESETS;
  const unchanged = selected !== null && selected === periodSeconds;

  return (
    <Dialog
      title={t('autoDelete.title', 'Auto-Delete Messages')}
      className="max-w-[380px]"
      onClose={onClose}
      busy={busy}
      returnFocus={returnFocus}
      exiting={exiting}
      actions={
        <>
          <Button variant="text" onClick={onClose} data-dialog-cancel>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button onClick={() => selected !== null && onConfirm(selected)} disabled={busy || selected === null || unchanged}>
            {t('common.save', 'Save')}
          </Button>
        </>
      }
    >
      <p>{t('autoDelete.body', 'New Messages In This Chat Will Be Automatically Deleted After The Selected Period.')}</p>
      <div role="radiogroup" aria-label={t('a11y.autoDeletePeriod', 'Auto-delete period')} className="mt-4 flex flex-col gap-1">
        {options.map((value) => {
          const isCurrent = value === periodSeconds;
          const label =
            isCurrent && periodSeconds !== null && periodSeconds > 0 && !PRESETS.includes(periodSeconds)
              ? t('autoDelete.current', 'Current: {{period}}', { period: formatServicePeriod(t, value) })
              : presetLabel(t, value);
          return (
            <label
              key={value}
              className="flex min-h-11 items-center gap-3 rounded-lg px-3 text-left font-medium text-on-surface transition-colors hover:bg-panel"
            >
              <input
                type="radio"
                name="auto-delete-period"
                className="size-4 shrink-0"
                value={value}
                checked={selected === value}
                disabled={busy}
                onChange={() => setSelected(value)}
              />
              <span>{label}</span>
            </label>
          );
        })}
      </div>
    </Dialog>
  );
}
