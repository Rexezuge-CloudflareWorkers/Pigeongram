import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { kickChatMember, setChatMemberBanned, setChatMemberRestricted, setChatMemberRole } from '../api';
import { failureText } from '../failure';
import type { ChatDto, ChatMemberDto, PeerId } from '../types';
import { useChatMembers } from '../useChatMembers';
import { Avatar } from './Avatar';
import { Button } from './Button';
import { ConfirmDialog } from './ConfirmDialog';
import { Dialog } from './Dialog';
import { Icon } from './Icon';
import { MemberActionsDialog, PromoteMemberDialog, RestrictMemberDialog, type MemberActionIntent } from './MemberAdminDialogs';
import { Spinner } from './Spinner';
import { TextField } from './TextField';

/**
A chat's participant list, opened from the profile popup's Members row.

The list is Telegram's own page, searched and paged by the engine: rows
are the member summaries the chat list renders, opening one opens that
peer the way the new-chat picker does, and the trailing action button —
present only where the account may manage members — opens the write
dialogs behind it. It is an overlay beside the thread, not a history
layer, like the profile popup itself: Back leaves the thread, as it
always has.

Every write is answer-first: the dialogs close on the bridge's word and
the echo refolds the list, so a refused promotion never repaints as done.
*/

interface MembersDialogProps {
  chatId: PeerId;
  /**
  The chat's title, for the ban and remove confirmations.
  */
  chatTitle: string;
  /**
  The account's own user id, so its row can say so and offer no actions.
  */
  selfId: PeerId | null;
  /**
  Whether the account may manage this chat's members. Without it the list
  is read-only, however the rows look.
  */
  canManage: boolean;
  /**
  Increments on every live member change for this chat; the list re-reads
  its first page when it moves.
  */
  refreshSeq: number;
  onClose: () => void;
  /**
  Opens the member's 1:1 chat, exactly as a new-chat pick does.
  */
  onOpenChat: (chat: ChatDto) => void;
  onError: (message: string) => void;
  returnFocus: () => void;
  exiting?: boolean;
}

type ConfirmKind = 'ban' | 'unban' | 'kick';

export function MembersDialog({
  chatId,
  chatTitle,
  selfId,
  canManage,
  refreshSeq,
  onClose,
  onOpenChat,
  onError,
  returnFocus,
  exiting = false,
}: MembersDialogProps) {
  const { t } = useTranslation();
  const controller = useChatMembers(chatId, refreshSeq);
  const [actionsFor, setActionsFor] = useState<ChatMemberDto | null>(null);
  const [promoteFor, setPromoteFor] = useState<ChatMemberDto | null>(null);
  const [restrictFor, setRestrictFor] = useState<ChatMemberDto | null>(null);
  const [confirmFor, setConfirmFor] = useState<{ kind: ConfirmKind; member: ChatMemberDto } | null>(null);
  const [busy, setBusy] = useState(false);

  const selfRole = controller.members.find((member) => member.peer.id === selfId)?.role ?? null;
  const actionable = (member: ChatMemberDto): boolean =>
    canManage && member.peer.id !== selfId && member.role !== 'creator' && (member.role !== 'admin' || selfRole === 'creator');

  const saved = (): void => {
    setActionsFor(null);
    setPromoteFor(null);
    setRestrictFor(null);
    setConfirmFor(null);
    controller.read();
  };

  const runWrite = (write: () => Promise<unknown>): void => {
    setBusy(true);
    void write()
      .then(() => {
        setBusy(false);
        saved();
      })
      .catch((failure: unknown) => {
        setBusy(false);
        onError(failureText(failure));
      });
  };

  const onIntent = (intent: MemberActionIntent): void => {
    if (actionsFor === null) return;
    const member = actionsFor;
    switch (intent) {
      case 'promote': {
        setActionsFor(null);
        setPromoteFor(member);
        break;
      }
      case 'restrict': {
        setActionsFor(null);
        setRestrictFor(member);
        break;
      }
      case 'demote': {
        setActionsFor(null);
        runWrite(() => setChatMemberRole({ chatId, userId: member.peer.id, admin: false }));
        break;
      }
      case 'unrestrict': {
        setActionsFor(null);
        runWrite(() => setChatMemberRestricted({ chatId, userId: member.peer.id, restricted: false }));
        break;
      }
      case 'ban': {
        setActionsFor(null);
        setConfirmFor({ kind: 'ban', member });
        break;
      }
      case 'unban': {
        setActionsFor(null);
        setConfirmFor({ kind: 'unban', member });
        break;
      }
      case 'kick': {
        setActionsFor(null);
        setConfirmFor({ kind: 'kick', member });
        break;
      }
    }
  };

  const subtitle = (member: ChatMemberDto): string => {
    const parts: string[] = [];
    if (member.peer.username) parts.push(`@${member.peer.username}`);
    if (member.rank) parts.push(member.rank);
    if (member.peer.id === selfId) parts.push(t('members.you', 'You'));
    return parts.join(' · ');
  };

  const roleLabel = (member: ChatMemberDto): string | null => {
    switch (member.role) {
      case 'creator': {
        return t('members.creator', 'Creator');
      }
      case 'admin': {
        return t('members.admin', 'Admin');
      }
      case 'restricted': {
        return t('members.restricted', 'Restricted');
      }
      case 'banned': {
        return t('members.banned', 'Banned');
      }
      default: {
        return null;
      }
    }
  };

  return (
    <>
      <Dialog
        title={t('profile.members', 'Members')}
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
        <div className="flex flex-col gap-3">
          <TextField
            type="search"
            value={controller.query}
            placeholder={t('members.searchPlaceholder', 'Search Members')}
            aria-label={t('a11y.searchMembers', 'Search members')}
            onChange={(event) => controller.setQuery(event.target.value)}
          />
          {controller.loading ? (
            <div className="flex justify-center py-8">
              <Spinner />
            </div>
          ) : controller.error !== null && controller.members.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-6 text-center">
              <p className="text-muted">{t('members.loadError', 'Members Could Not Be Loaded.')}</p>
              <Button variant="outlined" onClick={controller.read}>
                {t('members.retry', 'Retry')}
              </Button>
            </div>
          ) : controller.members.length === 0 ? (
            <p className="py-6 text-center text-muted">
              {controller.query.trim().length > 0 ? t('members.noMatches', 'No Members Found.') : t('members.empty', 'No Members Yet.')}
            </p>
          ) : (
            <>
              <ul className="flex max-h-[50vh] flex-col gap-1 overflow-y-auto">
                {controller.members.map((member) => {
                  const role = roleLabel(member);
                  const line = subtitle(member);
                  return (
                    <li key={member.peer.id} className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          onOpenChat(member.peer);
                          onClose();
                        }}
                        className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors hover:bg-panel focus-visible:bg-panel focus-visible:outline-none"
                      >
                        <Avatar
                          chatId={member.peer.id}
                          photo={member.peer.photo}
                          title={member.peer.title}
                          kind={member.peer.kind}
                          presence={member.peer.presence}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium text-on-surface">{member.peer.title}</span>
                          {line.length > 0 ? <span className="block truncate text-sm text-muted">{line}</span> : null}
                        </span>
                        {role === null ? null : <span className="shrink-0 text-xs font-medium text-primary">{role}</span>}
                      </button>
                      {actionable(member) ? (
                        <button
                          type="button"
                          aria-label={t('a11y.memberActions', 'Member actions')}
                          onClick={() => setActionsFor(member)}
                          className="inline-flex size-9 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-panel focus-visible:bg-panel focus-visible:outline-none"
                        >
                          <Icon name="more-vertical" />
                        </button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
              {controller.nextOffset === null ? null : (
                <Button variant="outlined" onClick={controller.loadMore} disabled={controller.loadingMore}>
                  {t('members.loadMore', 'Load More')}
                </Button>
              )}
            </>
          )}
        </div>
      </Dialog>
      {actionsFor === null ? null : (
        <MemberActionsDialog
          member={actionsFor}
          onClose={() => setActionsFor(null)}
          onIntent={onIntent}
          returnFocus={() => setActionsFor(null)}
        />
      )}
      {promoteFor === null ? null : (
        <PromoteMemberDialog
          chatId={chatId}
          member={promoteFor}
          onClose={() => setPromoteFor(null)}
          onSaved={saved}
          onError={onError}
          returnFocus={() => setPromoteFor(null)}
        />
      )}
      {restrictFor === null ? null : (
        <RestrictMemberDialog
          chatId={chatId}
          member={restrictFor}
          onClose={() => setRestrictFor(null)}
          onSaved={saved}
          onError={onError}
          returnFocus={() => setRestrictFor(null)}
        />
      )}
      {confirmFor === null ? null : (
        <ConfirmDialog
          title={confirmTitle(t, confirmFor.kind, confirmFor.member.peer.title)}
          message={confirmBody(t, confirmFor.kind, confirmFor.member.peer.title, chatTitle)}
          confirmLabel={confirmActionLabel(t, confirmFor.kind)}
          tone="danger"
          busy={busy}
          busyLabel={t('common.working', 'Working…')}
          onConfirm={() => {
            const member = confirmFor.member;
            runWrite(() =>
              confirmFor.kind === 'ban'
                ? setChatMemberBanned({ chatId, userId: member.peer.id, banned: true })
                : confirmFor.kind === 'unban'
                  ? setChatMemberBanned({ chatId, userId: member.peer.id, banned: false })
                  : kickChatMember({ chatId, userId: member.peer.id }),
            );
          }}
          onCancel={() => setConfirmFor(null)}
          returnFocus={() => setConfirmFor(null)}
        />
      )}
    </>
  );
}

function confirmTitle(t: TFunction, kind: ConfirmKind, name: string): string {
  switch (kind) {
    case 'ban': {
      return t('members.banTitle', 'Ban {{name}}?', { name });
    }
    case 'unban': {
      return t('members.unbanTitle', 'Unban {{name}}?', { name });
    }
    case 'kick': {
      return t('members.kickTitle', 'Remove {{name}}?', { name });
    }
  }
}

function confirmBody(t: TFunction, kind: ConfirmKind, name: string, chatTitle: string): string {
  switch (kind) {
    case 'ban': {
      return t('members.banBody', '{{name}} Will No Longer Be In {{title}} And Will Not Be Able To Rejoin.', { name, title: chatTitle });
    }
    case 'unban': {
      return t('members.unbanBody', '{{name}} Will Be Able To Join {{title}} Again.', { name, title: chatTitle });
    }
    case 'kick': {
      return t('members.kickBody', '{{name}} Will Be Removed From {{title}}.', { name, title: chatTitle });
    }
  }
}

function confirmActionLabel(t: TFunction, kind: ConfirmKind): string {
  switch (kind) {
    case 'ban': {
      return t('members.ban', 'Ban Member');
    }
    case 'unban': {
      return t('members.unban', 'Unban Member');
    }
    case 'kick': {
      return t('members.kick', 'Remove From Group');
    }
  }
}
