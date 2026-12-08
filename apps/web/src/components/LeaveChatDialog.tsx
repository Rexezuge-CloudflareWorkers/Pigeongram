import { useTranslation } from 'react-i18next';
import type { LeaveChatTarget } from '../useLeaveChat';
import { ConfirmDialog } from './ConfirmDialog';
import { Presence } from './Presence';

/**
The one confirmation behind both ways of asking to leave a group or a
channel: the thread header's menu and the chat-list row's menu. The wording
follows the peer's kind, but a channel and a group take the same bridge call
and the same local fold.
*/
export interface LeaveChatDialogProps {
  target: LeaveChatTarget | null;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  returnFocus: () => void;
}

export function LeaveChatDialog({ target, busy, onConfirm, onCancel, returnFocus }: LeaveChatDialogProps) {
  const { t } = useTranslation();
  const isChannel = target?.kind === 'channel';
  return (
    <Presence visible={target !== null}>
      {target ? (
        <ConfirmDialog
          title={
            isChannel
              ? t('thread.leaveChannelConfirmTitle', 'Leave This Channel?')
              : t('thread.leaveGroupConfirmTitle', 'Leave This Group?')
          }
          message={
            isChannel
              ? t('thread.leaveChannelConfirmBody', 'You Will No Longer See {{title}}. You Can Only Return If Someone Invites You Back.', {
                  title: target.title,
                })
              : t('thread.leaveGroupConfirmBody', 'You Will No Longer See {{title}}. You Can Only Return If Someone Invites You Back.', {
                  title: target.title,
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
