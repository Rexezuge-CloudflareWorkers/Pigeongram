import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { answerChatJoinRequest } from '../api';
import { failureText } from '../failure';
import { formatDateTime } from '../format';
import { useChatJoinRequests } from '../useChatJoinRequests';
import type { ChatJoinRequestDto, PeerId } from '../types';
import { Avatar } from './Avatar';
import { Button } from './Button';
import { Spinner } from './Spinner';

/**
A chat's pending join requests, inside the invite links dialog.

Shown only while a link needs approval or carries a pending count — the
dialog knows from the links themselves. Every answer is answer-first,
like the member writes: the row goes only once the bridge has answered,
and a refusal toasts while the row stays. On success both reads refresh —
the requests, and `onAnswered`'s links re-read, whose pending count is
the dialog's word that the section is done. Memory-only, like the links:
an answered request served from disk would still look pending.
*/

interface JoinRequestsSectionProps {
  chatId: PeerId;
  /**
  Whether any loaded link needs approval or carries a pending count.
  */
  enabled: boolean;
  onError: (message: string) => void;
  onAnswered: () => void;
}

export function JoinRequestsSection({ chatId, enabled, onError, onAnswered }: JoinRequestsSectionProps) {
  const { t } = useTranslation();
  const controller = useChatJoinRequests(chatId, enabled);
  const [busyId, setBusyId] = useState<PeerId | null>(null);

  if (!enabled) return null;

  const answer = (request: ChatJoinRequestDto, approve: boolean): void => {
    setBusyId(request.peer.id);
    void answerChatJoinRequest({ chatId, userId: request.peer.id, approve })
      .then(() => {
        controller.read();
        onAnswered();
      })
      .catch((failure: unknown) => {
        onError(failureText(failure));
      })
      .finally(() => {
        setBusyId(null);
      });
  };

  return (
    <div className="flex flex-col gap-3 border-t border-outline-variant pt-4">
      <p className="font-medium text-on-surface">{t('inviteLinks.joinRequestsTitle', 'Pending Join Requests')}</p>
      {controller.loading && controller.requests.length === 0 ? (
        <div className="flex justify-center py-4">
          <Spinner />
        </div>
      ) : controller.error !== null && controller.requests.length === 0 ? (
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-muted">{t('inviteLinks.joinRequestsLoadError', 'Join Requests Could Not Be Loaded.')}</p>
          <Button variant="text" onClick={controller.read}>
            {t('members.retry', 'Retry')}
          </Button>
        </div>
      ) : controller.requests.length === 0 ? null : (
        <ul className="flex max-h-[42vh] flex-col gap-2 overflow-y-auto">
          {controller.requests.map((request) => (
            <li key={request.peer.id} className="flex items-center gap-3 rounded-lg border border-outline-variant px-3 py-2">
              <Avatar
                chatId={request.peer.id}
                photo={request.peer.photo}
                title={request.peer.title}
                kind={request.peer.kind}
                presence={request.peer.presence}
                small
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-on-surface">{request.peer.title}</span>
                <span className="block truncate text-xs text-muted">
                  {t('inviteLinks.requested', 'Requested {{date}}', { date: formatDateTime(request.requestedAt) })}
                  {request.bio === null || request.bio.length === 0 ? '' : ` · ${request.bio}`}
                </span>
              </span>
              <span className="flex shrink-0 flex-wrap items-center gap-1">
                <Button variant="text" disabled={busyId === request.peer.id} onClick={() => answer(request, true)}>
                  {t('inviteLinks.approve', 'Approve')}
                </Button>
                <Button variant="text" disabled={busyId === request.peer.id} onClick={() => answer(request, false)}>
                  {t('inviteLinks.decline', 'Decline')}
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
