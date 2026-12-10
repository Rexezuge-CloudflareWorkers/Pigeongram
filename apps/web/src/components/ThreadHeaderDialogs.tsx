import { useTranslation } from 'react-i18next';
import type { ChatDto, PeerId } from '../types';
import type { ChatProfileChange } from '../state/chat-profile';
import { ConfirmDialog } from './ConfirmDialog';
import { EditChatProfileDialog } from './EditChatProfileDialog';
import { InviteLinksDialog } from './InviteLinksDialog';
import { MembersDialog } from './MembersDialog';
import { Presence } from './Presence';

/**
The confirmation the thread header's ⋮ menu asks before it moves a chat into
or out of the archive. It lives beside the header rather than inside it so
the header stays under the god-file cap; the parent owns the open and busy
state. LeaveChatDialog owns the leave confirmation, shared by both menus.
*/
interface ConfirmationProps {
  open: boolean;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  returnFocus: () => void;
}

interface ArchiveConfirmDialogProps extends ConfirmationProps {
  archived: boolean;
  title: string;
}

/**
The profile editor behind its presence gate, kept beside the archive
confirmation for the same reason: the header owns the open state, this
component owns only the mount-and-exit shape around the dialog.
*/
interface ChatProfileEditorProps {
  open: boolean;
  chat: ChatDto;
  onClose: () => void;
  onSaved: (change: ChatProfileChange) => void;
  onError: (message: string) => void;
  returnFocus: () => void;
}

export function ChatProfileEditor({ open, chat, onClose, onSaved, onError, returnFocus }: ChatProfileEditorProps) {
  return (
    <Presence visible={open}>
      {open ? <EditChatProfileDialog chat={chat} onClose={onClose} onSaved={onSaved} onError={onError} returnFocus={returnFocus} /> : null}
    </Presence>
  );
}

export function ArchiveConfirmDialog({ open, archived, title, busy, onConfirm, onCancel, returnFocus }: ArchiveConfirmDialogProps) {
  const { t } = useTranslation();
  return (
    <Presence visible={open}>
      {open ? (
        <ConfirmDialog
          title={
            archived ? t('thread.unarchiveConfirmTitle', 'Bring The Chat Back?') : t('thread.archiveConfirmTitle', 'Archive This Chat?')
          }
          message={
            archived
              ? t('thread.unarchiveConfirmBody', '{{title}} Comes Back To The Chat List.', { title })
              : t(
                  'thread.archiveConfirmBody',
                  '{{title}} Leaves The Chat List And Goes To The Archive. You Can Bring It Back At Any Time.',
                  { title },
                )
          }
          confirmLabel={archived ? t('thread.unarchive', 'Unarchive') : t('thread.archive', 'Archive')}
          tone={archived ? 'accent' : 'danger'}
          busy={busy}
          busyLabel={archived ? t('thread.unarchiving', 'Unarchiving…') : t('thread.archiving', 'Archiving…')}
          onConfirm={onConfirm}
          onCancel={onCancel}
          returnFocus={returnFocus}
        />
      ) : null}
    </Presence>
  );
}

/**
The participant list behind its presence gate, kept beside the profile
editor for the same reason: the header owns the open state, this
component owns only the mount-and-exit shape around the dialog.
*/
interface ChatMembersDialogProps {
  open: boolean;
  chatId: PeerId;
  chatTitle: string;
  selfId: PeerId | null;
  canManage: boolean;
  refreshSeq: number;
  onClose: () => void;
  onOpenChat: (chat: ChatDto) => void;
  onError: (message: string) => void;
  returnFocus: () => void;
}

/**
The invite links behind their presence gate, kept beside the participant
list for the same reason: the header owns the open state, this component
owns only the mount-and-exit shape around the dialog.
*/
interface ChatInviteLinksDialogProps {
  open: boolean;
  chatId: PeerId;
  chatTitle: string;
  onClose: () => void;
  onError: (message: string) => void;
  returnFocus: () => void;
}

export function ChatInviteLinksDialog({ open, chatId, chatTitle, onClose, onError, returnFocus }: ChatInviteLinksDialogProps) {
  return (
    <Presence visible={open}>
      {open ? (
        <InviteLinksDialog chatId={chatId} chatTitle={chatTitle} onClose={onClose} onError={onError} returnFocus={returnFocus} />
      ) : null}
    </Presence>
  );
}

export function ChatMembersDialog({
  open,
  chatId,
  chatTitle,
  selfId,
  canManage,
  refreshSeq,
  onClose,
  onOpenChat,
  onError,
  returnFocus,
}: ChatMembersDialogProps) {
  return (
    <Presence visible={open}>
      {open ? (
        <MembersDialog
          chatId={chatId}
          chatTitle={chatTitle}
          selfId={selfId}
          canManage={canManage}
          refreshSeq={refreshSeq}
          onClose={onClose}
          onOpenChat={onOpenChat}
          onError={onError}
          returnFocus={returnFocus}
        />
      ) : null}
    </Presence>
  );
}
