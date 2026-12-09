import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatServicePeriod } from '../service-format';
import type { PeerId } from '../types';
import { Button } from './Button';
import { Dialog } from './Dialog';
import { Presence } from './Presence';

/**
The timed-mute picker behind both ways of asking to mute a chat: the thread
header's menu and the chat-list row's menu. Muting asks for a duration here;
unmuting asks for nothing — the shell writes it directly.

The presets are the durations, plus Forever: a duration confirms as the
absolute unix-seconds expiry the bridge carries, and Forever confirms as
`null`, which the write reads as the permanent sentinel. The picker is
mounted only while open, so every opening starts from Forever selected.
*/

export interface MuteChatTarget {
  chatId: PeerId;
  title: string;
}

export interface MuteChatDialogProps {
  target: MuteChatTarget | null;
  busy: boolean;
  onConfirm: (muteUntil: number | null) => void;
  onCancel: () => void;
  returnFocus: () => void;
}

/**
One hour, eight hours, two days and one week, in seconds.
*/
const PRESETS: readonly number[] = [3600, 28_800, 172_800, 604_800];

export function MuteChatDialog({ target, busy, onConfirm, onCancel, returnFocus }: MuteChatDialogProps) {
  return (
    <Presence visible={target !== null}>
      {target ? <MutePicker title={target.title} busy={busy} onConfirm={onConfirm} onClose={onCancel} returnFocus={returnFocus} /> : null}
    </Presence>
  );
}

function MutePicker({
  title,
  busy,
  onConfirm,
  onClose,
  returnFocus,
}: {
  title: string;
  busy: boolean;
  onConfirm: (muteUntil: number | null) => void;
  onClose: () => void;
  returnFocus: () => void;
}) {
  const { t } = useTranslation();
  // The selected duration in seconds; null is Forever, the default choice.
  const [selected, setSelected] = useState<number | null>(null);

  const confirm = (): void => {
    onConfirm(selected === null ? null : Math.floor(Date.now() / 1000) + selected);
  };

  return (
    <Dialog
      title={t('mute.title', 'Mute Notifications')}
      className="max-w-[380px]"
      onClose={onClose}
      busy={busy}
      returnFocus={returnFocus}
      actions={
        <>
          <Button variant="text" onClick={onClose} data-dialog-cancel>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button onClick={confirm} disabled={busy}>
            {t('chats.mute', 'Mute')}
          </Button>
        </>
      }
    >
      <p>{t('mute.body', 'Notifications From {{title}} Will Be Silenced For The Selected Period.', { title })}</p>
      <div role="radiogroup" aria-label={t('a11y.mutePeriod', 'Mute period')} className="mt-4 flex flex-col gap-1">
        {PRESETS.map((seconds) => (
          <label
            key={seconds}
            className="flex min-h-11 items-center gap-3 rounded-lg px-3 text-left font-medium text-on-surface transition-colors hover:bg-panel"
          >
            <input
              type="radio"
              name="mute-period"
              className="size-4 shrink-0"
              value={seconds}
              checked={selected === seconds}
              disabled={busy}
              onChange={() => setSelected(seconds)}
            />
            <span>{formatServicePeriod(t, seconds)}</span>
          </label>
        ))}
        <label className="flex min-h-11 items-center gap-3 rounded-lg px-3 text-left font-medium text-on-surface transition-colors hover:bg-panel">
          <input
            type="radio"
            name="mute-period"
            className="size-4 shrink-0"
            value="forever"
            checked={selected === null}
            disabled={busy}
            onChange={() => setSelected(null)}
          />
          <span>{t('mute.forever', 'Forever')}</span>
        </label>
      </div>
    </Dialog>
  );
}
