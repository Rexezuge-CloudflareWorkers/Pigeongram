import { useTranslation } from 'react-i18next';
import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { formatPresence } from '../format';
import { formatServicePeriod } from '../service-format';
import type { ChatDto, ProfileDto } from '../types';
import { Avatar } from './Avatar';
import { Button } from './Button';
import { Icon } from './Icon';
import { InlineError } from './InlineError';
import { Spinner } from './Spinner';

/**
The profile of the open chat, in a card in the middle of the screen.

The chat the reader opened already carries the peer's name, its handle and
its photo, so those are on screen from the first paint; the profile read
fills in what the chat list has no room for — a person's bio, a group's
description and member count.

The card owns the modal behaviours the rest of the SPA expects: focus moves
into it, Tab stays inside, Escape and a press on the scrim close it, and the
element that opened it gets focus back.
*/

interface ProfilePopupProps {
  chat: ChatDto;
  /**
  The profile, once it has been read; null while it is on its way.
  */
  profile: ProfileDto | null;
  /**
  Whether the read is in flight.
  */
  loading: boolean;
  /**
  Why the profile could not be read, when it could not.
  */
  error: string | null;
  /**
  Re-reads the profile, for the card's inline error. Absent where there is
  nothing to re-run.
  */
  onRetry?: () => void;
  onClose: () => void;
  /**
  Focuses this callback's target when the popup unmounts. Defaults to the
  element focused at mount, which is the one that opened the popup.
  */
  returnFocus?: () => void;
  /**
  Whether the popup is animating out; the parent keeps it mounted for the
  exit beat.
  */
  exiting?: boolean;
  /**
  The chat's auto-delete period as the loaded dialog carries it, when the
  caller can offer the setting; the profile's own period stands in when the
  dialog read carried none.
  */
  autoDeletePeriodSeconds?: number | null;
  /**
  Opens the auto-delete picker; absent where the setting is not offered
  (no capability, or the chat is a preview), which also hides the row.
  */
  onOpenAutoDelete?: () => void;
  /**
  Opens the profile editor for a group or channel the account may edit;
  absent where the setting is not offered (no capability, or a person),
  which also hides the row.
  */
  onEditProfile?: () => void;
  /**
  Whether the peer is blocked; only meaningful with `onRequestBlock`.
  */
  blocked?: boolean;
  /**
  Asks to block or unblock the peer; absent where blocking is not offered
  (no capability, or the chat is a preview), which also hides the row.
  */
  onRequestBlock?: () => void;
  /**
  Opens the participant list; absent where the chat has no members to list
  (a person, a bot, a preview), which also hides the row.
  */
  onOpenMembers?: () => void;
  /**
  Opens the chat's invite links; absent where the account may not manage
  them (no capability, a person, or a preview), which also hides the row.
  */
  onOpenInviteLinks?: () => void;
}

export function ProfilePopup({
  chat,
  profile,
  loading,
  error,
  onRetry,
  onClose,
  returnFocus,
  exiting = false,
  autoDeletePeriodSeconds,
  onOpenAutoDelete,
  onEditProfile,
  blocked = false,
  onRequestBlock,
  onOpenMembers,
  onOpenInviteLinks,
}: ProfilePopupProps) {
  const { t } = useTranslation();
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const returnFocusRef = useRef(returnFocus);

  useEffect(() => {
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    return () => {
      if (returnFocusRef.current === undefined) {
        previousFocusRef.current?.focus();
      } else {
        returnFocusRef.current();
      }
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        onClose();
        event.preventDefault();
        return;
      }
      if (event.key !== 'Tab') return;

      const buttons = [...(dialogRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
      if (buttons.length === 0) return;
      const first = buttons[0];
      const last = buttons.at(-1)!;
      const active = document.activeElement;
      const inside = dialogRef.current?.contains(active) ?? false;

      if (event.shiftKey && (!inside || active === first)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (!inside || active === last)) {
        event.preventDefault();
        first.focus();
      }
    };
    // Capture, so Escape lands before the menu that opened this popup (or any
    // other shortcut) sees the key.
    addEventListener('keydown', onKeyDown, { capture: true });
    return () => removeEventListener('keydown', onKeyDown, { capture: true });
  }, [onClose]);

  const title = profile?.title ?? chat.title;
  const username = profile?.username ?? chat.username;
  const photo = profile?.photo ?? chat.photo;
  const presence = formatPresence(chat.presence);
  const members = profile?.membersCount ?? null;
  const autoDeletePeriod = autoDeletePeriodSeconds ?? profile?.autoDeletePeriodSeconds ?? null;
  const autoDeleteLabel =
    autoDeletePeriod === null
      ? null
      : autoDeletePeriod === 0
        ? t('profile.autoDeleteOff', 'Off')
        : formatServicePeriod(t, autoDeletePeriod);

  return createPortal(
    <div
      className={`dialog-scrim fixed inset-0 z-[70] grid place-items-center bg-black/70 p-4${exiting ? ' is-exiting' : ''}`}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className={`dialog-panel relative w-full max-w-[380px] rounded-xl-increased border border-outline-variant bg-surface-container-high p-6 shadow-2xl${exiting ? ' is-exiting' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <button
          ref={closeRef}
          type="button"
          className="absolute top-3 right-3 inline-flex size-9 items-center justify-center rounded-full text-muted transition-colors hover:bg-panel-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          onClick={onClose}
          aria-label={t('a11y.closeProfile', 'Close The Profile')}
        >
          <Icon name="close" />
        </button>

        <div className="flex flex-col items-center gap-3 text-center">
          <Avatar chatId={chat.id} photo={photo} title={title} kind={chat.kind} big />
          <div className="min-w-0">
            <h2 id={titleId} className="truncate text-xl font-semibold">
              {title}
            </h2>
            {username ? <p className="truncate text-[15px] text-muted">@{username}</p> : null}
          </div>
          {presence ? <p className="text-sm text-muted">{presence}</p> : null}
          {loading ? <Spinner inline size={16} label={t('profile.loading', 'Loading The Profile…')} /> : null}
          {error ? (
            <div className="flex w-full flex-col items-stretch gap-2">
              <InlineError message={error} className="rounded-lg text-left" />
              {onRetry ? (
                <Button variant="text" onClick={onRetry}>
                  {t('thread.tryAgain', 'Try Again')}
                </Button>
              ) : null}
            </div>
          ) : null}
          {!loading && !error && profile?.about ? <p className="max-w-[46ch] text-[15px] text-muted">{profile.about}</p> : null}
          {loading || error || onOpenMembers === undefined ? null : (
            <button
              type="button"
              onClick={onOpenMembers}
              className="mt-1 flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-[15px] font-medium transition-colors hover:bg-panel focus-visible:bg-panel focus-visible:outline-none"
            >
              <span className="flex items-center gap-3">
                <Icon name="people" />
                <span>{t('profile.members', 'Members')}</span>
              </span>
              {members === null ? null : (
                <span className="text-sm font-normal text-muted">
                  {t('profile.memberCount', '{{count, number}} Members', { count: members })}
                </span>
              )}
            </button>
          )}
          {onOpenInviteLinks === undefined || error ? null : (
            <button
              type="button"
              onClick={onOpenInviteLinks}
              className="mt-1 flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-[15px] font-medium transition-colors hover:bg-panel focus-visible:bg-panel focus-visible:outline-none"
            >
              <span className="flex items-center gap-3">
                <Icon name="link" />
                <span>{t('profile.inviteLink', 'Invite Link')}</span>
              </span>
            </button>
          )}
          {onEditProfile === undefined || error ? null : (
            <button
              type="button"
              onClick={onEditProfile}
              className="mt-1 flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-[15px] font-medium transition-colors hover:bg-panel focus-visible:bg-panel focus-visible:outline-none"
            >
              <span className="flex items-center gap-3">
                <Icon name="edit" className="text-muted" />
                <span>{t('profile.editProfile', 'Edit Profile')}</span>
              </span>
            </button>
          )}
          {onOpenAutoDelete === undefined || error ? null : (
            <button
              type="button"
              onClick={onOpenAutoDelete}
              className="mt-1 flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-[15px] font-medium transition-colors hover:bg-panel focus-visible:bg-panel focus-visible:outline-none"
            >
              <span className="flex items-center gap-3">
                <Icon name="hourglass" className="text-muted" />
                <span>{t('profile.autoDelete', 'Auto-Delete Messages')}</span>
              </span>
              {autoDeleteLabel === null ? null : <span className="text-sm font-normal text-muted">{autoDeleteLabel}</span>}
            </button>
          )}
          {onRequestBlock === undefined || error ? null : (
            <button
              type="button"
              onClick={onRequestBlock}
              className="mt-1 flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-[15px] font-medium text-danger transition-colors hover:bg-panel focus-visible:bg-panel focus-visible:outline-none"
            >
              <Icon name="block" className="text-danger" />
              <span>{blocked ? t('chats.unblockUser', 'Unblock User') : t('chats.blockUser', 'Block User')}</span>
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
