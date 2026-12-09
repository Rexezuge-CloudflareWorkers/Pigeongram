import { useTranslation } from 'react-i18next';
import type { BlockChatTarget } from '../useBlockChat';
import { ConfirmDialog } from './ConfirmDialog';
import { Presence } from './Presence';

/**
The one confirmation behind both ways of asking to block a user: the thread
header's menu and the chat-list row's menu. Unblocking asks for nothing —
the shell writes it directly.
*/
export interface BlockChatDialogProps {
  target: BlockChatTarget | null;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  returnFocus: () => void;
}

export function BlockUserDialog({ target, busy, onConfirm, onCancel, returnFocus }: BlockChatDialogProps) {
  const { t } = useTranslation();
  return (
    <Presence visible={target !== null}>
      {target ? (
        <ConfirmDialog
          title={t('thread.blockConfirmTitle', 'Block This User?')}
          message={t(
            'thread.blockConfirmBody',
            '{{title}} Will No Longer Be Able To Message You Or Call You. You Can Unblock Them At Any Time.',
            {
              title: target.title,
            },
          )}
          confirmLabel={t('thread.blockUser', 'Block User')}
          tone="danger"
          busy={busy}
          busyLabel={t('thread.blocking', 'Blocking…')}
          onConfirm={onConfirm}
          onCancel={onCancel}
          returnFocus={returnFocus}
        />
      ) : null}
    </Presence>
  );
}
