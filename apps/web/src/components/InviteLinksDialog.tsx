import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { createChatInviteLink, regenerateChatInviteLink, revokeChatInviteLink } from '../api';
import { failureText } from '../failure';
import { formatDateTime } from '../format';
import { formatServicePeriod } from '../service-format';
import type { ChatInviteLinkDto, PeerId } from '../types';
import { useChatInviteLinks } from '../useChatInviteLinks';
import { Button } from './Button';
import { Checkbox } from './Checkbox';
import { ConfirmDialog } from './ConfirmDialog';
import { Dialog } from './Dialog';
import { Icon } from './Icon';
import { Spinner } from './Spinner';
import { TextField } from './TextField';

/**
A chat's invite links, opened from the profile popup's Invite Link row.

The list is the account's own links as Telegram holds them: the primary
link first, then the additional ones created here. Copy is offered only
for a full link of the account's own — a censored link names no usable
join path — and every write is answer-first, like the member writes: the
dialog re-reads on the bridge's word, and a refusal toasts instead. It is
an overlay beside the thread, not a history layer, like the profile popup
and the member list it learned its shape from.
*/

interface InviteLinksDialogProps {
  chatId: PeerId;
  /**
  The chat's title, for the intro and the revoke confirmation.
  */
  chatTitle: string;
  onClose: () => void;
  onError: (message: string) => void;
  returnFocus: () => void;
  exiting?: boolean;
}

type ConfirmKind = 'revoke' | 'regenerate';

/**
The create form's term presets, in seconds: a day, a week, a month. The
fourth choice is no term at all.
*/
const EXPIRY_PRESETS: readonly number[] = [86_400, 604_800, 2_592_000];

/**
The most joins the create form accepts, Telegram's own bound.
*/
const USAGE_LIMIT_MAX = 99_999;

export function InviteLinksDialog({ chatId, chatTitle, onClose, onError, returnFocus, exiting = false }: InviteLinksDialogProps) {
  const { t } = useTranslation();
  const controller = useChatInviteLinks(chatId);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<{ kind: ConfirmKind; link: ChatInviteLinkDto } | null>(null);
  const [copiedLink, setCopiedLink] = useState<string | null>(null);
  const [expirySeconds, setExpirySeconds] = useState<number | null>(null);
  const [usageLimitText, setUsageLimitText] = useState('');
  const [approvalNeeded, setApprovalNeeded] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const copyLink = (link: ChatInviteLinkDto): void => {
    void (async (): Promise<void> => {
      try {
        if (navigator.clipboard === undefined) throw new Error('clipboard unavailable');
        await navigator.clipboard.writeText(link.link);
        setCopiedLink(link.link);
      } catch {
        onError(t('inviteLinks.copyFailed', 'The Link Could Not Be Copied.'));
      }
    })();
  };

  const runWrite = (write: () => Promise<unknown>, after?: () => void): void => {
    setBusy(true);
    void write()
      .then(() => {
        setBusy(false);
        setConfirm(null);
        after?.();
        controller.read();
      })
      .catch((failure: unknown) => {
        setBusy(false);
        onError(failureText(failure));
      });
  };

  const createLink = (): void => {
    const usageLimit = parseUsageLimit(usageLimitText);
    if (usageLimit === null) {
      setFormError(t('inviteLinks.invalidUsageLimit', 'Enter A Whole Number Between 1 And 99,999, Or Leave It Blank.'));
      return;
    }
    setFormError(null);
    runWrite(
      () =>
        createChatInviteLink({
          chatId,
          expiresAt: expirySeconds === null ? null : Date.now() + expirySeconds * 1000,
          usageLimit,
          approvalNeeded,
        }),
      () => {
        setExpirySeconds(null);
        setUsageLimitText('');
        setApprovalNeeded(false);
      },
    );
  };

  return (
    <>
      <Dialog
        title={t('inviteLinks.title', 'Invite Links')}
        className="max-w-[440px]"
        onClose={onClose}
        returnFocus={returnFocus}
        exiting={exiting}
        actions={
          <Button variant="text" onClick={onClose} data-dialog-cancel>
            {t('common.close', 'Close')}
          </Button>
        }
      >
        <div className="flex flex-col gap-4">
          <p>
            {t('inviteLinks.intro', 'Anyone With One Of These Links Can Join {{title}}. Revoked Links Stop Working.', { title: chatTitle })}
          </p>
          {controller.loading ? (
            <div className="flex justify-center py-8">
              <Spinner />
            </div>
          ) : controller.error !== null && controller.links.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-6 text-center">
              <p className="text-muted">{t('inviteLinks.loadError', 'Invite Links Could Not Be Loaded.')}</p>
              <Button variant="outlined" onClick={controller.read}>
                {t('members.retry', 'Retry')}
              </Button>
            </div>
          ) : controller.links.length === 0 ? (
            <p className="py-6 text-center text-muted">{t('inviteLinks.empty', 'No Invite Links Yet.')}</p>
          ) : (
            <ul className="flex max-h-[42vh] flex-col gap-2 overflow-y-auto">
              {controller.links.map((link) => (
                <li key={link.link} className="rounded-lg border border-outline-variant px-3 py-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-on-surface">
                      {link.isPrimary ? t('inviteLinks.primary', 'Primary Link') : t('inviteLinks.yourLink', 'Your Link')}
                    </span>
                    {link.isMine && !link.revoked ? (
                      <span className="flex flex-wrap items-center gap-1">
                        <Button variant="text" onClick={() => copyLink(link)} disabled={busy}>
                          <Icon name="copy" size={16} />
                          {copiedLink === link.link ? t('inviteLinks.copied', 'Copied') : t('inviteLinks.copy', 'Copy Link')}
                        </Button>
                        {link.isPrimary ? (
                          <Button variant="text" tone="danger" onClick={() => setConfirm({ kind: 'regenerate', link })} disabled={busy}>
                            {t('inviteLinks.regenerate', 'Regenerate Link')}
                          </Button>
                        ) : (
                          <Button variant="text" tone="danger" onClick={() => setConfirm({ kind: 'revoke', link })} disabled={busy}>
                            {t('inviteLinks.revoke', 'Revoke Link')}
                          </Button>
                        )}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 break-all text-sm text-on-surface">{link.link}</p>
                  <p className="mt-1 text-xs text-muted">{linkDetails(t, link)}</p>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-col gap-3 border-t border-outline-variant pt-4">
            <p className="font-medium text-on-surface">{t('inviteLinks.createTitle', 'Create Invite Link')}</p>
            <div role="radiogroup" aria-label={t('a11y.inviteLinkExpiry', 'Invite link expiry')} className="flex flex-col gap-1">
              {EXPIRY_PRESETS.map((seconds) => (
                <label
                  key={seconds}
                  className="flex min-h-11 items-center gap-3 rounded-lg px-3 text-left font-medium text-on-surface transition-colors hover:bg-panel"
                >
                  <input
                    type="radio"
                    name="invite-link-expiry"
                    className="size-4 shrink-0"
                    value={seconds}
                    checked={expirySeconds === seconds}
                    disabled={busy}
                    onChange={() => setExpirySeconds(seconds)}
                  />
                  <span>{formatServicePeriod(t, seconds)}</span>
                </label>
              ))}
              <label className="flex min-h-11 items-center gap-3 rounded-lg px-3 text-left font-medium text-on-surface transition-colors hover:bg-panel">
                <input
                  type="radio"
                  name="invite-link-expiry"
                  className="size-4 shrink-0"
                  value="never"
                  checked={expirySeconds === null}
                  disabled={busy}
                  onChange={() => setExpirySeconds(null)}
                />
                <span>{t('inviteLinks.neverExpires', 'Never Expires')}</span>
              </label>
            </div>
            <TextField
              type="number"
              inputMode="numeric"
              min={1}
              max={USAGE_LIMIT_MAX}
              value={usageLimitText}
              placeholder={t('inviteLinks.usageLimitPlaceholder', 'Maximum Uses (Optional)')}
              aria-label={t('a11y.inviteLinkUsageLimit', 'Maximum number of uses')}
              disabled={busy}
              onChange={(event) => setUsageLimitText(event.target.value)}
            />
            {formError === null ? null : (
              <p role="alert" className="text-sm text-danger">
                {formError}
              </p>
            )}
            <label className="flex min-h-11 items-center gap-3 rounded-lg px-3 text-left font-medium text-on-surface transition-colors hover:bg-panel">
              <Checkbox checked={approvalNeeded} disabled={busy} onChange={(event) => setApprovalNeeded(event.target.checked)} />
              <span>{t('inviteLinks.approvalToggle', 'Require Approval To Join')}</span>
            </label>
            <div className="flex justify-end">
              <Button onClick={createLink} disabled={busy}>
                {t('inviteLinks.create', 'Create Link')}
              </Button>
            </div>
          </div>
        </div>
      </Dialog>
      {confirm === null ? null : (
        <ConfirmDialog
          title={
            confirm.kind === 'revoke'
              ? t('inviteLinks.revokeTitle', 'Revoke This Link?')
              : t('inviteLinks.regenerateTitle', 'Regenerate The Primary Link?')
          }
          message={
            confirm.kind === 'revoke'
              ? t('inviteLinks.revokeBody', 'Anyone Using This Link Will No Longer Be Able To Join {{title}}.', { title: chatTitle })
              : t('inviteLinks.regenerateBody', 'The Current Primary Link Stops Working And A New One Is Created.')
          }
          confirmLabel={confirm.kind === 'revoke' ? t('inviteLinks.revoke', 'Revoke Link') : t('inviteLinks.regenerate', 'Regenerate Link')}
          tone="danger"
          busy={busy}
          busyLabel={t('common.working', 'Working…')}
          onConfirm={() => {
            const target = confirm.link;
            runWrite(() =>
              confirm.kind === 'revoke' ? revokeChatInviteLink({ chatId, link: target.link }) : regenerateChatInviteLink(chatId),
            );
          }}
          onCancel={() => setConfirm(null)}
          returnFocus={() => setConfirm(null)}
        />
      )}
    </>
  );
}

/**
The meta line under one link: when it was made, whether it needs approval
or when it expires, and how much it has admitted so far.
*/
function linkDetails(t: TFunction, link: ChatInviteLinkDto): string {
  const parts = [t('inviteLinks.created', 'Created {{date}}', { date: formatDateTime(link.createdAt) })];
  if (link.approvalNeeded) {
    parts.push(t('inviteLinks.needsApproval', 'Approval Needed'));
  } else if (link.expiresAt === null) {
    parts.push(t('inviteLinks.neverExpires', 'Never Expires'));
  } else {
    parts.push(t('inviteLinks.expires', 'Expires {{date}}', { date: formatDateTime(link.expiresAt) }));
  }
  parts.push(t('inviteLinks.usage', 'Joins: {{count, number}}', { count: link.usage }));
  if (link.pendingApprovals > 0) {
    parts.push(t('inviteLinks.pendingApprovals', 'Pending Approvals: {{count, number}}', { count: link.pendingApprovals }));
  }
  return parts.join(' · ');
}

/**
The create form's use cap: blank is no cap, anything else must be a whole
number inside Telegram's bound. Null is neither a cap nor blank — invalid.
*/
function parseUsageLimit(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (trimmed.length === 0) return undefined;
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > USAGE_LIMIT_MAX) return null;
  return parsed;
}
