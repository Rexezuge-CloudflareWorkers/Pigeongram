import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PRIVACY_KEYS } from '../api';
import { failureText } from '../failure';
import type { PeerId, PrivacyChoice, PrivacyKey } from '../types';
import { usePrivacySettings, type PrivacyKeyState } from '../usePrivacySettings';
import { Icon } from './Icon';
import { InlineError } from './InlineError';
import { PrivacyKeyDialog, privacyChoiceLabel, privacyKeyLabel } from './PrivacyKeyDialog';
import { Spinner } from './Spinner';

/**
The privacy section: one row per key, each naming the preset Telegram
currently allows through, and each opening that key's editor.

The reads are one batch behind `usePrivacySettings`, memory-only like
the active-sessions list: a privacy setting served from disk would
misstate who can reach the account. Each key's row answers for itself
— a spinner while its read is out, the setting once it lands, and an
inline error with its own retry when it did not — so one refused read
never blanks the seven settings beside it. A save is answer-first:
the dialog holds its draft until the hook folds the answered setting
over the row, and only then does the section toast and close it.
*/

interface PrivacySectionProps {
  onError: (message: string) => void;
  onNotice: (message: string) => void;
}

export function PrivacySection({ onError, onNotice }: PrivacySectionProps) {
  const { t } = useTranslation();
  const { byKey, savingKey, reloadKey, save } = usePrivacySettings();
  const [openKey, setOpenKey] = useState<PrivacyKey | null>(null);

  const openSettings = openKey === null ? null : byKey[openKey].settings;

  const saveKey = async (key: PrivacyKey, choice: PrivacyChoice, allowUserIds: PeerId[], disallowUserIds: PeerId[]): Promise<void> => {
    try {
      await save(key, choice, allowUserIds, disallowUserIds);
      setOpenKey(null);
      onNotice(t('privacy.saved', 'Privacy Settings Saved'));
    } catch (failure: unknown) {
      // The dialog stays open with its draft; this toast is the refusal.
      onError(failureText(failure));
      throw failure;
    }
  };

  return (
    <>
      <ul className="m-0 flex list-none flex-col divide-y divide-line p-0">
        {PRIVACY_KEYS.map((key) => (
          <PrivacyRow
            key={key}
            entry={byKey[key]}
            label={privacyKeyLabel(t, key)}
            onOpen={() => setOpenKey(key)}
            onRetry={() => void reloadKey(key)}
          />
        ))}
      </ul>
      {openKey === null || openSettings === null ? null : (
        <PrivacyKeyDialog
          settings={openSettings}
          saving={savingKey === openKey}
          onSave={(choice, allowUserIds, disallowUserIds) => saveKey(openKey, choice, allowUserIds, disallowUserIds)}
          onClose={() => setOpenKey(null)}
        />
      )}
    </>
  );
}

interface PrivacyRowProps {
  entry: PrivacyKeyState;
  label: string;
  onOpen: () => void;
  onRetry: () => void;
}

/**
One key's row, in the state its own read left it: a spinner while the
read is out, the choice with a chevron once it lands, or the inline
error and its retry when it did not. A setting already on screen
survives a failed reload, with that failure named underneath it.
*/
function PrivacyRow({ entry, label, onOpen, onRetry }: PrivacyRowProps) {
  const { t } = useTranslation();
  if (entry.settings === null && entry.error === null) {
    return (
      <li className="flex min-h-14 items-center justify-between gap-3 px-2 py-2">
        <span className="min-w-0 truncate font-medium text-fg">{label}</span>
        <Spinner size={18} />
      </li>
    );
  }
  if (entry.settings === null) {
    return (
      <li className="flex flex-col gap-2 px-2 py-3">
        <span className="min-w-0 truncate font-medium text-fg">{label}</span>
        <InlineError
          message={t('privacy.loadFailed', 'Privacy Settings Could Not Be Loaded.')}
          onRetry={onRetry}
          retryLabel={t('members.retry', 'Retry')}
          className="rounded-lg"
        />
      </li>
    );
  }
  const settings = entry.settings;
  return (
    <li className="flex flex-col gap-2 px-2 py-1">
      <button
        type="button"
        onClick={onOpen}
        className="flex min-h-14 w-full items-center gap-3 rounded-lg px-2 text-left transition-colors hover:bg-panel-2 focus-visible:bg-panel-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-medium text-fg">{label}</span>
          <span className="truncate text-xs text-muted">{privacyChoiceLabel(t, settings.choice)}</span>
        </span>
        <Icon name="chevron-right" size={20} className="shrink-0 text-muted" />
      </button>
      {entry.error === null ? null : (
        <InlineError
          message={t('privacy.loadFailed', 'Privacy Settings Could Not Be Loaded.')}
          onRetry={onRetry}
          retryLabel={t('members.retry', 'Retry')}
          className="rounded-lg"
        />
      )}
    </li>
  );
}
