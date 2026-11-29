import { useTranslation } from 'react-i18next';
import type { ChatKind } from '../types';
import { ConfirmDialog } from './ConfirmDialog';
import { Presence } from './Presence';

/**
The two confirmations the thread header's ⋮ menu asks before it changes what
the account holds: a move into or out of the archive, and a leave. They live
beside the header rather than inside it so the header stays under the
god-file cap; the parent owns the open and busy state for both.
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

interface LeaveConfirmDialogProps extends ConfirmationProps {
  kind: ChatKind;
  title: string;
}

export function LeaveConfirmDialog({ open, kind, title, busy, onConfirm, onCancel, returnFocus }: LeaveConfirmDialogProps) {
  const { t } = useTranslation();
  const isChannel = kind === 'channel';
  return (
    <Presence visible={open}>
      {open ? (
        <ConfirmDialog
          title={
            isChannel
              ? t('thread.leaveChannelConfirmTitle', 'Leave This Channel?')
              : t('thread.leaveGroupConfirmTitle', 'Leave This Group?')
          }
          message={
            isChannel
              ? t('thread.leaveChannelConfirmBody', 'You Will No Longer See {{title}}. You Can Only Return If Someone Invites You Back.', {
                  title,
                })
              : t('thread.leaveGroupConfirmBody', 'You Will No Longer See {{title}}. You Can Only Return If Someone Invites You Back.', {
                  title,
                })
          }
          confirmLabel={isChannel ? t('thread.leaveChannel', 'Leave Channel') : t('thread.leaveGroup', 'Leave Group')}
          tone="danger"
          busy={busy}
          busyLabel={t('thread.leaving', 'Leaving…')}
          onConfirm={onConfirm}
          onCancel={onCancel}
          returnFocus={returnFocus}
        />
      ) : null}
    </Presence>
  );
}
