import { useTranslation } from 'react-i18next';
import { formatServicePeriod } from '../service-format';
import { Checkbox } from './Checkbox';
import { TextField } from './TextField';

/**
The fields a link is minted or edited with — its name, its term, its use
cap and whether joining needs approval — shared by the invite links
dialog's create and edit forms so the two never drift.

`'keep'` names the edit form's untouched term: the link keeps the expiry
it already has, distinct from `null`, which removes the term.
*/

export type InviteLinkExpiryChoice = number | null | 'keep';

/**
The create form's term presets, in seconds: a day, a week, a month. The
fourth choice is no term at all.
*/
const EXPIRY_PRESETS: readonly number[] = [86_400, 604_800, 2_592_000];

/**
The most joins either form accepts, Telegram's own bound.
*/
export const INVITE_LINK_USAGE_LIMIT_MAX = 99_999;

interface InviteLinkFormProps {
  nameText: string;
  onNameText: (text: string) => void;
  expiryChoice: InviteLinkExpiryChoice;
  onExpiryChoice: (choice: InviteLinkExpiryChoice) => void;
  /**
  Whether the untouched term is offered: only the edit form, and only
  while the link carries a term to keep.
  */
  showKeepExpiry: boolean;
  usageLimitText: string;
  onUsageLimitText: (text: string) => void;
  approvalNeeded: boolean;
  onApprovalNeeded: (needed: boolean) => void;
  formError: string | null;
  busy: boolean;
  /**
  The term radios' group name; the create and edit forms never share the
  screen, but each still names its own group.
  */
  radioName: string;
}

export function InviteLinkForm({
  nameText,
  onNameText,
  expiryChoice,
  onExpiryChoice,
  showKeepExpiry,
  usageLimitText,
  onUsageLimitText,
  approvalNeeded,
  onApprovalNeeded,
  formError,
  busy,
  radioName,
}: InviteLinkFormProps) {
  const { t } = useTranslation();

  return (
    <div className="flex flex-col gap-3">
      <TextField
        type="text"
        value={nameText}
        maxLength={32}
        placeholder={t('inviteLinks.namePlaceholder', 'Link Name (Optional)')}
        aria-label={t('a11y.inviteLinkName', 'Invite link name')}
        disabled={busy}
        onChange={(event) => onNameText(event.target.value)}
      />
      <div role="radiogroup" aria-label={t('a11y.inviteLinkExpiry', 'Invite link expiry')} className="flex flex-col gap-1">
        {EXPIRY_PRESETS.map((seconds) => (
          <label
            key={seconds}
            className="flex min-h-11 items-center gap-3 rounded-lg px-3 text-left font-medium text-on-surface transition-colors hover:bg-panel"
          >
            <input
              type="radio"
              name={radioName}
              className="size-4 shrink-0"
              value={seconds}
              checked={expiryChoice === seconds}
              disabled={busy}
              onChange={() => onExpiryChoice(seconds)}
            />
            <span>{formatServicePeriod(t, seconds)}</span>
          </label>
        ))}
        <label className="flex min-h-11 items-center gap-3 rounded-lg px-3 text-left font-medium text-on-surface transition-colors hover:bg-panel">
          <input
            type="radio"
            name={radioName}
            className="size-4 shrink-0"
            value="never"
            checked={expiryChoice === null}
            disabled={busy}
            onChange={() => onExpiryChoice(null)}
          />
          <span>{t('inviteLinks.neverExpires', 'Never Expires')}</span>
        </label>
        {showKeepExpiry ? (
          <label className="flex min-h-11 items-center gap-3 rounded-lg px-3 text-left font-medium text-on-surface transition-colors hover:bg-panel">
            <input
              type="radio"
              name={radioName}
              className="size-4 shrink-0"
              value="keep"
              checked={expiryChoice === 'keep'}
              disabled={busy}
              onChange={() => onExpiryChoice('keep')}
            />
            <span>{t('inviteLinks.keepExpiry', 'Keep Current Expiry')}</span>
          </label>
        ) : null}
      </div>
      <TextField
        type="number"
        inputMode="numeric"
        min={1}
        max={INVITE_LINK_USAGE_LIMIT_MAX}
        value={usageLimitText}
        placeholder={t('inviteLinks.usageLimitPlaceholder', 'Maximum Uses (Optional)')}
        aria-label={t('a11y.inviteLinkUsageLimit', 'Maximum number of uses')}
        disabled={busy}
        onChange={(event) => onUsageLimitText(event.target.value)}
      />
      {formError === null ? null : (
        <p role="alert" className="text-sm text-danger">
          {formError}
        </p>
      )}
      <label className="flex min-h-11 items-center gap-3 rounded-lg px-3 text-left font-medium text-on-surface transition-colors hover:bg-panel">
        <Checkbox checked={approvalNeeded} disabled={busy} onChange={(event) => onApprovalNeeded(event.target.checked)} />
        <span>{t('inviteLinks.approvalToggle', 'Require Approval To Join')}</span>
      </label>
    </div>
  );
}
