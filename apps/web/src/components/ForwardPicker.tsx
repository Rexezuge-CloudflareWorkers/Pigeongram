import { useTranslation } from 'react-i18next';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { DialogDto, MessageDto, PeerId, TopicDto } from '../types';
import { Avatar } from './Avatar';
import { ConfirmDialog } from './ConfirmDialog';
import { ForwardTopicPicker } from './ForwardTopicPicker';
import { Icon } from './Icon';
import { InlineError } from './InlineError';
import { TextField } from './TextField';

/**
The forward destination picker: a portal modal over the app, with the loaded
dialogs that can accept a message and a search box to narrow them. An album
travels as one display group, so the heading names how many messages move.

Choosing a destination does not send: it opens the confirmation that names the
chat and the count, because a forward leaves the account and cannot be undone.
Cancelling returns to the list. A forum destination is not complete until its
topic is picked: choosing one swaps the list for a topics stage (its back
button returns without selecting), and picking a topic completes the
destination — the confirmation then names the chat and its topic, and the
forward carries that topic (`1` for General).

The picker owns the request state: a destination is disabled while the forward
is in flight, a failure closes the confirmation and stays inline (the dialog
list is the retry surface), and Escape, the close button or a click on the
backdrop dismiss it. While the confirmation is open Escape cancels only that,
so one key press never takes the picker down with it. Focus moves to the search
box on open and returns to the opener on unmount, mirroring the media viewer.
*/

/**
One forward destination as the picker holds it while its confirmation is
open: the chat, the forum topic it lands in when one was picked (`1` is
General), and that topic's display label for the confirmation sentence.
*/
interface ForwardDestination {
  dialog: DialogDto;
  toTopicId?: number;
  topicTitle?: string;
}

interface ForwardPickerProps {
  /**
  The display group being forwarded, oldest first.
  */
  messages: readonly MessageDto[];
  dialogs: readonly DialogDto[];
  onForward: (dialog: DialogDto, toTopicId?: number) => Promise<void>;
  onClose: () => void;
  /**
  Whether the picker is animating out; the parent keeps it mounted for the
  exit beat.
  */
  exiting?: boolean;
}

export function ForwardPicker({ messages, dialogs, onForward, onClose, exiting = false }: ForwardPickerProps) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState<PeerId | null>(null);
  const [pending, setPending] = useState<ForwardDestination | null>(null);
  const [topicDialog, setTopicDialog] = useState<DialogDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const busy = busyId !== null;
  const destinations = dialogs.filter((dialog) => dialog.chat.canSendMessages && matches(dialog, query));

  useEffect(() => {
    const previous = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    searchRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      // The confirmation has its own Escape handling; closing the picker here
      // too would dismiss both layers with one press. The topics stage takes
      // Escape back to the chats, like the confirmation's cancel.
      if (event.key !== 'Escape' || busy || pending !== null) return;
      event.preventDefault();
      if (topicDialog !== null) {
        setTopicDialog(null);
        return;
      }
      onClose();
    };
    addEventListener('keydown', onKeyDown, { capture: true });
    return () => removeEventListener('keydown', onKeyDown, { capture: true });
  }, [busy, onClose, pending, topicDialog]);

  const choose = (dialog: DialogDto): void => {
    if (busy) return;
    // A forum destination is incomplete until its topic is picked, so it
    // swaps the list for the topics stage instead of the confirmation.
    if (dialog.chat.isForum === true) {
      setTopicDialog(dialog);
      return;
    }
    setPending({ dialog });
  };

  const pickTopic = (topic: TopicDto, label: string): void => {
    if (busy || topicDialog === null) return;
    const destination: ForwardDestination = { dialog: topicDialog, toTopicId: topic.id, topicTitle: label };
    setTopicDialog(null);
    setPending(destination);
  };

  const backToChats = (): void => {
    if (busy) return;
    setTopicDialog(null);
  };

  const cancel = (): void => {
    if (busy) return;
    setPending(null);
  };

  const confirm = async (): Promise<void> => {
    if (busy || pending === null) return;
    setBusyId(pending.dialog.chat.id);
    setError(null);
    try {
      await onForward(pending.dialog, pending.toTopicId);
    } catch (failure) {
      // The list is the retry surface, so the failed confirmation steps aside
      // and its reason lands where the destination can be picked again.
      setError(failure instanceof Error ? failure.message : String(failure));
      setBusyId(null);
      setPending(null);
    }
  };

  const count = messages.length;

  const label =
    count === 1 ? t('a11y.forwardMessage', 'Forward message') : t('a11y.forwardMessages', 'Forward {{count, number}} messages', { count });

  const destinationLabel =
    pending === null
      ? ''
      : pending.topicTitle === undefined
        ? pending.dialog.chat.title
        : `${pending.dialog.chat.title} · ${pending.topicTitle}`;

  return createPortal(
    <>
      <div
        className={`dialog-scrim fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4${exiting ? ' is-exiting' : ''}`}
        onPointerDown={(event) => event.stopPropagation()}
        onDoubleClick={(event) => event.stopPropagation()}
        onContextMenu={(event) => event.stopPropagation()}
        onClick={(event) => {
          if (event.target === event.currentTarget && !busy && pending === null) onClose();
        }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-hidden={pending !== null}
          aria-label={label}
          className={`dialog-panel flex max-h-[min(640px,80vh,calc(var(--app-height,100dvh)-2rem))] w-full max-w-md flex-col overflow-hidden rounded-xl-increased border border-outline-variant bg-surface-container shadow-2xl${exiting ? ' is-exiting' : ''}`}
        >
          <header className="flex items-start gap-3 border-b border-line px-4 py-3">
            {topicDialog === null ? null : (
              <button
                type="button"
                className="inline-flex size-9 shrink-0 items-center justify-center rounded-full text-muted hover:bg-panel-2 hover:text-fg disabled:cursor-default disabled:opacity-40"
                aria-label={t('a11y.backToDestinations', 'Back to destinations')}
                disabled={busy}
                onClick={backToChats}
              >
                <Icon name="arrow-left" />
              </button>
            )}
            <div className="min-w-0 flex-1">
              {topicDialog === null ? (
                <>
                  <h2 className="m-0 text-base font-semibold">{t('forward.title', 'Forward To…')}</h2>
                  <p className="m-0 text-xs text-muted">{t('forward.messageCount', '{{count, number}} Messages', { count })}</p>
                </>
              ) : (
                <>
                  <h2 className="m-0 text-base font-semibold">{t('forward.pickTopic', 'Pick A Topic')}</h2>
                  <p className="m-0 truncate text-xs text-muted">{topicDialog.chat.title}</p>
                </>
              )}
            </div>
            <button
              type="button"
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-full text-muted hover:bg-panel-2 hover:text-fg disabled:cursor-default disabled:opacity-40"
              aria-label={t('forward.close', 'Close Forward Picker')}
              disabled={busy}
              onClick={onClose}
            >
              <Icon name="close" />
            </button>
          </header>
          {topicDialog === null ? (
            <>
              <div className="border-b border-line px-4 py-3">
                <TextField
                  ref={searchRef}
                  type="search"
                  value={query}
                  placeholder={t('forward.placeholder', 'Search Chats')}
                  aria-label={t('a11y.searchChats', 'Search chats')}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key !== 'ArrowDown') return;
                    const first = listRef.current?.querySelector<HTMLButtonElement>('button');
                    if (!first) return;
                    event.preventDefault();
                    first.focus();
                  }}
                />
              </div>
              <ul
                ref={listRef}
                className="m-0 flex-1 list-none overflow-y-auto p-2"
                aria-label={t('a11y.destinationChats', 'Destination chats')}
              >
                {destinations.map((dialog) => (
                  <li key={dialog.chat.id}>
                    <button
                      type="button"
                      className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-panel-2 disabled:cursor-default disabled:opacity-60"
                      disabled={busy}
                      onClick={() => choose(dialog)}
                    >
                      <Avatar chatId={dialog.chat.id} photo={dialog.chat.photo} title={dialog.chat.title} kind={dialog.chat.kind} small />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate font-semibold">{dialog.chat.title}</span>
                        <span className="truncate text-xs text-muted">
                          {dialog.chat.kind}
                          {dialog.chat.username ? ` · @${dialog.chat.username}` : ''}
                        </span>
                      </span>
                      {busyId === dialog.chat.id ? (
                        <span className="text-xs text-muted">{t('forward.forwarding', 'Forwarding…')}</span>
                      ) : null}
                    </button>
                  </li>
                ))}
              </ul>
              {destinations.length === 0 ? (
                <p className="m-0 px-4 pb-3 text-sm text-muted">
                  {query.trim().length > 0
                    ? t('forward.noMatches', 'No Chats Match “{{query}}”.', { query: query.trim() })
                    : t('forward.noDestinations', 'No Chats You Can Write To.')}
                </p>
              ) : null}
              {error ? <InlineError message={error} onDismiss={() => setError(null)} className="mx-4 mb-3 rounded-lg" /> : null}
            </>
          ) : (
            <ForwardTopicPicker chat={topicDialog.chat} onPick={pickTopic} />
          )}
        </div>
      </div>
      {pending === null ? null : (
        <ConfirmDialog
          title={t('forward.confirmTitle', 'Forward {{count, number}} Messages', { count })}
          message={
            count === 1
              ? t('forward.confirmOne', 'This Message Will Be Forwarded To {{title}}.', { title: destinationLabel })
              : t('forward.confirmMany', 'These {{count, number}} Messages Will Be Forwarded To {{title}}.', {
                  count,
                  title: destinationLabel,
                })
          }
          confirmLabel={t('messages.forward', 'Forward')}
          // A forward is not destructive, so the action keeps the primary tone.
          tone="accent"
          busy={busy}
          busyLabel={t('forward.forwarding', 'Forwarding…')}
          onConfirm={() => void confirm()}
          onCancel={cancel}
          // A successful forward clears the shell's target, so the whole picker
          // plays its exit beat; the confirmation leaves with it.
          exiting={exiting}
        />
      )}
    </>,
    document.body,
  );
}

/**
Whether a dialog answers the search: its title or username contains the text,
case-insensitively.
*/
function matches(dialog: DialogDto, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) return true;
  return dialog.chat.title.toLowerCase().includes(needle) || (dialog.chat.username?.toLowerCase().includes(needle) ?? false);
}
