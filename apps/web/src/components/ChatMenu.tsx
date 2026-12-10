import { useTranslation } from 'react-i18next';
import type { DialogDto, PeerId } from '../types';
import { Icon } from './Icon';
import { AnchoredMenu, useAnchoredMenu } from './useAnchoredMenu';

/**
The chat list's context menu: right-click a row, or hold it on touch, for the
actions that belong to the whole chat. Pin moves the chat into the pinned
block (or Unpin drops it back into the activity order); Mute asks for how
long the chat's notifications stay silenced (or Unmute brings them back at
once); Mark As Read clears
an unread badge without opening the chat, and a read chat offers Mark As
Unread instead (or, when the mark is already standing, a Mark As Read that
drops it) — without the write behind it the read item greys out. Groups and channels
the account can leave offer Leave; private chats offer Delete, as do groups
and channels the account created (a creator cannot leave their own chat), and
a peer the account can block offers Block (or Unblock). Blocking asks for
confirmation in the shell; unblocking writes at once.
*/

interface ChatMenuProps {
  /**
  The chat the menu was opened on, as it stood at the gesture.
  */
  dialog: DialogDto;
  /**
  Viewport coordinates of the opening gesture.
  */
  x: number;
  y: number;
  onMarkRead: (chatId: PeerId) => void;
  /**
  Marks the chat as unread, or clears its manual mark. Absent where the list
  cannot write; the item then falls back to the disabled Mark As Read.
  */
  onSetUnreadMarked?: (chatId: PeerId, marked: boolean) => void;
  /**
  Pins or unpins the chat in its list; absent where the list cannot write.
  */
  onSetPinned?: (chatId: PeerId, pinned: boolean) => void;
  /**
  Asks to mute or unmute the chat's notifications. Absent where the list
  cannot write; the shell owns the duration picker and the write.
  */
  onRequestMute?: (chatId: PeerId) => void;
  /**
  Asks to leave a group or channel the account has joined. Absent for private
  chats, for a creator and in places that cannot write.
  */
  onLeaveChat?: (chatId: PeerId) => void;
  /**
  Asks to block or unblock the chat's peer. Absent where the list cannot
  write; the item itself is withheld where the peer cannot be blocked.
  */
  onRequestBlock?: (chatId: PeerId) => void;
  /**
  Deletes a private chat. Absent for groups and channels, whose list
  management is Archive and Leave, and in places that cannot write.
  */
  onDeleteChat?: (chatId: PeerId) => void;
  onClose: () => void;
  /**
  Whether the menu is animating out; the list keeps it mounted (through
  `Presence`) for the exit beat.
  */
  exiting?: boolean;
}

export function ChatMenu({
  dialog,
  x,
  y,
  onMarkRead,
  onSetUnreadMarked,
  onSetPinned,
  onRequestMute,
  onLeaveChat,
  onRequestBlock,
  onDeleteChat,
  onClose,
  exiting = false,
}: ChatMenuProps) {
  const { t } = useTranslation();
  const { menuRef, position, onKeyDown } = useAnchoredMenu({
    open: true,
    onClose,
    anchor: () => ({ kind: 'point', x, y }),
    itemSelector: '[data-chat-menu-item]:not(:disabled)',
  });
  const read = dialog.unread === 0;
  const markedUnread = dialog.unreadMarked === true;
  // One slot, three states: a genuinely unread chat is marked read; a read
  // chat with no manual mark is marked unread; a marked chat's Mark As Read
  // drops the mark itself (there is nothing to read, so no read receipt).
  const showMarkUnread = onSetUnreadMarked !== undefined && read && !markedUnread;
  const clearMark = onSetUnreadMarked !== undefined && markedUnread && read;
  const markDisabled = read && !showMarkUnread && !clearMark;
  const privateChat = dialog.chat.kind === 'user' || dialog.chat.kind === 'bot';
  const groupChat = dialog.chat.kind === 'group' || dialog.chat.kind === 'supergroup' || dialog.chat.kind === 'channel';
  const leaveAction = onLeaveChat !== undefined && groupChat && dialog.chat.canLeave;
  const ownedChat = dialog.chat.canDeleteChat === true;
  const deleteAction = onDeleteChat !== undefined && (privateChat || ownedChat);
  const blockAction = onRequestBlock !== undefined && privateChat && dialog.chat.canBlock;
  const blocked = dialog.chat.blocked === true;

  return (
    <AnchoredMenu
      menuRef={menuRef}
      position={position}
      onKeyDown={onKeyDown}
      className="min-w-[180px] p-1"
      exiting={exiting}
      label={t('a11y.chatActions', 'Chat actions')}
      onContextMenu={(event) => {
        // A right-click inside the open menu must not reopen it through the
        // row's handler (portal events bubble up the React tree).
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      {onSetPinned ? (
        <button
          type="button"
          role="menuitem"
          className="flex min-h-10 w-full items-center gap-3 rounded-lg px-3 text-left text-sm font-medium transition-colors hover:bg-panel focus-visible:bg-panel focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          data-chat-menu-item
          onClick={() => {
            onSetPinned(dialog.chat.id, !dialog.pinned);
            onClose();
          }}
        >
          <Icon name="pin" className="text-muted" size={18} />
          <span>{dialog.pinned ? t('chats.unpin', 'Unpin') : t('chats.pin', 'Pin')}</span>
        </button>
      ) : null}
      {onRequestMute ? (
        <button
          type="button"
          role="menuitem"
          className="flex min-h-10 w-full items-center gap-3 rounded-lg px-3 text-left text-sm font-medium transition-colors hover:bg-panel focus-visible:bg-panel focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          data-chat-menu-item
          onClick={() => {
            onRequestMute(dialog.chat.id);
            onClose();
          }}
        >
          <Icon name={dialog.muted ? 'notifications' : 'notifications-off'} className="text-muted" size={18} />
          <span>{dialog.muted ? t('chats.unmute', 'Unmute') : t('chats.mute', 'Mute')}</span>
        </button>
      ) : null}
      <button
        type="button"
        role="menuitem"
        className="flex min-h-10 w-full items-center gap-3 rounded-lg px-3 text-left text-sm font-medium transition-colors hover:bg-panel focus-visible:bg-panel focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-default disabled:opacity-40"
        data-chat-menu-item
        disabled={markDisabled}
        title={markDisabled ? t('a11y.alreadyRead', 'Already read') : undefined}
        aria-disabled={markDisabled}
        onClick={() => {
          if (showMarkUnread) onSetUnreadMarked?.(dialog.chat.id, true);
          else if (clearMark) onSetUnreadMarked?.(dialog.chat.id, false);
          else onMarkRead(dialog.chat.id);
          onClose();
        }}
      >
        <Icon name={showMarkUnread ? 'unread' : 'done-all'} className="text-muted" size={18} />
        <span>{showMarkUnread ? t('chats.markAsUnread', 'Mark As Unread') : t('chats.markAsRead', 'Mark As Read')}</span>
      </button>
      {leaveAction || deleteAction || blockAction ? (
        <>
          <div className="my-1 h-px bg-line" role="separator" />
          {leaveAction ? (
            <button
              type="button"
              role="menuitem"
              className="flex min-h-10 w-full items-center gap-3 rounded-lg px-3 text-left text-sm font-medium text-danger transition-colors hover:bg-panel focus-visible:bg-panel focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              data-chat-menu-item
              onClick={() => {
                onLeaveChat?.(dialog.chat.id);
                onClose();
              }}
            >
              <Icon name="logout" className="text-danger" size={18} />
              <span>
                {dialog.chat.kind === 'channel' ? t('thread.leaveChannelMenu', 'Leave Channel') : t('thread.leaveGroupMenu', 'Leave Group')}
              </span>
            </button>
          ) : null}
          {deleteAction ? (
            <button
              type="button"
              role="menuitem"
              className="flex min-h-10 w-full items-center gap-3 rounded-lg px-3 text-left text-sm font-medium text-danger transition-colors hover:bg-panel focus-visible:bg-panel focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              data-chat-menu-item
              onClick={() => {
                onDeleteChat?.(dialog.chat.id);
                onClose();
              }}
            >
              <Icon name="delete" className="text-danger" size={18} />
              <span>
                {ownedChat
                  ? dialog.chat.kind === 'channel'
                    ? t('thread.deleteChannelMenu', 'Delete Channel')
                    : t('thread.deleteGroupMenu', 'Delete Group')
                  : t('chats.deleteChat', 'Delete Chat')}
              </span>
            </button>
          ) : null}
          {blockAction ? (
            <button
              type="button"
              role="menuitem"
              className="flex min-h-10 w-full items-center gap-3 rounded-lg px-3 text-left text-sm font-medium text-danger transition-colors hover:bg-panel focus-visible:bg-panel focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              data-chat-menu-item
              onClick={() => {
                onRequestBlock?.(dialog.chat.id);
                onClose();
              }}
            >
              <Icon name="block" className="text-danger" size={18} />
              <span>{blocked ? t('chats.unblockUser', 'Unblock User') : t('chats.blockUser', 'Block User')}</span>
            </button>
          ) : null}
        </>
      ) : null}
    </AnchoredMenu>
  );
}
