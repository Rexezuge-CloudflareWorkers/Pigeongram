import { useTranslation } from 'react-i18next';
import { formatDateTime } from '../format';
import type { AuthorizationDto } from '../types';
import { useAuthorizations } from '../useAuthorizations';
import { Button } from './Button';
import { Icon } from './Icon';
import { Spinner } from './Spinner';

/**
The active-sessions section: every device Telegram has let into the
account, the current session first, then the rest.

It is a directory read like the member list and the topics list:
memory-only behind `useAuthorizations`, never an IndexedDB paint,
because a stale session served from disk would misstate where the
account is signed in. The rows are read-only here — ending a session
is a write, and when it lands it will report through the same
`onError`/`onNotice` channel `SettingsSectionBodyProps` already
carries for `AccountSection`, so no new plumbing is needed for it.
*/
export function SessionsSection() {
  const { t } = useTranslation();
  const { authorizations, loading, reload } = useAuthorizations();

  if (loading && authorizations === null) {
    return (
      <div className="flex justify-center py-6">
        <Spinner label={t('sessions.loading', 'Loading Sessions…')} />
      </div>
    );
  }
  if (authorizations === null) {
    // A failed first read: name it and offer the re-read, the members
    // dialog's shape. The retry word is the members dialog's own key,
    // as the invite-links dialog already shares it.
    return (
      <div className="flex flex-col items-center gap-3 py-6 text-center">
        <p className="text-muted">{t('sessions.loadError', 'Sessions Could Not Be Loaded.')}</p>
        <Button variant="outlined" onClick={reload}>
          {t('members.retry', 'Retry')}
        </Button>
      </div>
    );
  }
  if (authorizations.length === 0) {
    return <p className="px-1 py-2 text-sm text-muted">{t('sessions.noSessions', 'No Sessions Found.')}</p>;
  }

  const current = authorizations.filter((session) => session.current);
  const others = authorizations.filter((session) => !session.current);

  return (
    <div className="flex flex-col gap-4 py-3">
      {current.length > 0 ? (
        <section>
          <h3 className="px-1 text-sm font-semibold text-fg">{t('sessions.currentDevice', 'Current Device')}</h3>
          <ul className="mt-1 flex flex-col">
            {current.map((session) => (
              <SessionRow key={session.hash} session={session} />
            ))}
          </ul>
        </section>
      ) : null}
      <section>
        <h3 className="px-1 text-sm font-semibold text-fg">{t('sessions.otherSessions', 'Other Sessions')}</h3>
        {others.length > 0 ? (
          <ul className="mt-1 flex flex-col">
            {others.map((session) => (
              <SessionRow key={session.hash} session={session} />
            ))}
          </ul>
        ) : (
          <p className="px-1 py-1 text-sm text-muted">{t('sessions.noOtherSessions', 'No Other Sessions.')}</p>
        )}
      </section>
    </div>
  );
}

interface SessionRowProps {
  session: AuthorizationDto;
}

/**
One logged-in session: the device as the title (the app, then the
platform, when Telegram names no device — the row never renders an
empty title), the app and platform beneath it, where it connected
from, and when it was created and last active. Empty parts are
skipped rather than left as dangling separators.
*/
function SessionRow({ session }: SessionRowProps) {
  const { t } = useTranslation();
  const title =
    session.deviceModel.trim() || session.appName.trim() || session.platform.trim() || t('sessions.unknownDevice', 'Unknown Device');
  const appLine = [session.appName.trim(), session.appVersion.trim()].filter(Boolean).join(' ');
  const platformLine = [session.platform.trim(), session.systemVersion.trim()].filter(Boolean).join(' · ');
  const appMeta = [appLine, platformLine].filter(Boolean).join(' · ');
  const placeLine = [session.ip.trim(), session.country.trim(), session.region.trim()].filter(Boolean).join(' · ');

  return (
    <li className="flex items-start gap-3 rounded-lg px-2 py-2.5">
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-panel-2 text-muted" aria-hidden="true">
        <Icon name="devices" size={20} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 truncate text-sm font-medium text-fg">{title}</span>
          {session.current ? <SessionBadge text={t('sessions.currentDevice', 'Current Device')} /> : null}
          {session.passwordPending ? <SessionBadge text={t('sessions.passwordPending', 'Password Pending')} attention /> : null}
          {session.unconfirmed ? <SessionBadge text={t('sessions.unconfirmed', 'Unconfirmed')} attention /> : null}
        </span>
        {appMeta.length > 0 ? <span className="truncate text-xs text-muted">{appMeta}</span> : null}
        {placeLine.length > 0 ? <span className="truncate text-xs text-muted">{placeLine}</span> : null}
        <span className="text-xs text-muted">
          {t('sessions.lastActive', 'Last Active {{date}}', { date: formatDateTime(session.dateActive) })}
        </span>
        <span className="text-xs text-muted">
          {t('sessions.created', 'Created {{date}}', { date: formatDateTime(session.dateCreated) })}
        </span>
      </span>
    </li>
  );
}

interface SessionBadgeProps {
  text: string;
  /**
  The session needs the reader's attention (a password still owed, a
  login still unconfirmed), against the current session's calm mark.
  */
  attention?: boolean;
}

function SessionBadge({ text, attention = false }: SessionBadgeProps) {
  return (
    <span
      className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${
        attention ? 'bg-error/15 text-error' : 'bg-primary/15 text-primary'
      }`}
    >
      {text}
    </span>
  );
}
