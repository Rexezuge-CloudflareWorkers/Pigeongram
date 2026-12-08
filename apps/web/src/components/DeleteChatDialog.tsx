import { useTranslation } from 'react-i18next';
import type { DeleteChatTarget } from '../useDeleteChat';
import { Checkbox } from './Checkbox';
import { ConfirmDialog } from './ConfirmDialog';
import { Presence } from './Presence';

/**
The one confirmation behind both ways of asking to delete a private chat:
the thread header's menu and the chat-list row's menu. A person's checkbox
adds "delete for both" to the same Telegram call; a bot's checkbox asks for
a separate block after the delete, whose failure is reported on its own.
*/
export interface DeleteChatDialogProps {
  target: DeleteChatTarget | null;
  revoke: boolean;
  block: boolean;
  busy: boolean;
  onRevoke: (revoke: boolean) => void;
  onBlock: (block: boolean) => void;
  onConfirm: () => void;
  onCancel: () => void;
  returnFocus: () => void;
}

export function DeleteChatDialog({
  target,
  revoke,
  block,
  busy,
  onRevoke,
  onBlock,
  onConfirm,
  onCancel,
  returnFocus,
}: DeleteChatDialogProps) {
  const { t } = useTranslation();
  const isBot = target?.kind === 'bot';
  return (
    <Presence visible={target !== null}>
      {target ? (
        <ConfirmDialog
          title={t('thread.deleteChatConfirmTitle', 'Delete This Chat?')}
          message={
            isBot
              ? t('thread.deleteChatConfirmBodyBot', 'This Deletes The Conversation From This Account. You Can Also Block {{title}}.', {
                  title: target.title,
                })
              : t(
                  'thread.deleteChatConfirmBodyUser',
                  'This Deletes The Conversation From This Account. {{title}} Keeps Their Copy Unless You Also Delete For Them.',
                  { title: target.title },
                )
          }
          extra={
            <label className="mt-4 flex min-h-10 cursor-pointer items-center gap-3 text-[15px]">
              <Checkbox
                checked={isBot ? block : revoke}
                disabled={busy}
                onChange={(event) => (isBot ? onBlock(event.target.checked) : onRevoke(event.target.checked))}
              />
              <span>
                {isBot
                  ? t('thread.blockBot', 'Block Bot')
                  : t('thread.deleteForBoth', 'Also Delete For {{title}}', { title: target.title })}
              </span>
            </label>
          }
          confirmLabel={t('chats.deleteChat', 'Delete Chat')}
          tone="danger"
          busy={busy}
          busyLabel={t('thread.deletingChat', 'Deleting…')}
          onConfirm={onConfirm}
          onCancel={onCancel}
          returnFocus={returnFocus}
        />
      ) : null}
    </Presence>
  );
}
