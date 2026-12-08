import { useTranslation } from 'react-i18next';
import { ConfirmDialog } from './ConfirmDialog';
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
