import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { writeClipboard } from '../clipboard';
import { launchTelegramApp, usernameAppLink } from '../links';
import type { ChatDto } from '../types';
import { Icon } from './Icon';

/**
The chat-level section of the thread header's ⋮ menu: archive, mute,
unread mark, auto-delete, block, leave and delete, behind a separator. Split out of
`ThreadHeader` to keep that module under the god-file cap; the header owns
the menu, the profile and the confirms, and passes the asks down. The
auto-delete dialog itself is the header's sibling (a portalled dialog must
outlive the menu that asked for it), so this section only requests it.
*/

interface ThreadHeaderActionsProps {
  kind: ChatDto['kind'];
  archived: boolean;
  muted: boolean;
  canArchive: boolean;
  canMute: boolean;
  canSetAutoDelete: boolean;
  blocked: boolean;
  canBlock: boolean;
  onRequestBlock: () => void;
  canLeave: boolean;
  /**
  Whether the account created this group or channel, so delete is its way
  out (a creator cannot leave). Private chats delete without this flag.
  */
  canDeleteChat: boolean;
  onDeleteChat?: () => void;
  /**
  Closes the menu; every ask here closes it before opening its own layer.
  */
  closeMenu: () => void;
  requestArchive: () => void;
  /**
  Asks to mute or unmute the open chat. The shell owns the duration picker
  (muting) and the write; unmuting writes at once.
  */
  onRequestMute: () => void;
  /**
  Whether the open chat carries the manual unread mark: a marked chat's
  item reads Mark As Read, an unmarked one's Mark As Unread.
  */
  unreadMarked: boolean;
  /**
  Toggles the open chat's manual unread mark. Absent where the chat has no
  dialog in the loaded list, which also hides the item.
  */
  onToggleUnreadMarked?: () => void;
  requestAutoDelete: () => void;
  onLeaveChat: () => void;
}

/**
The ⋮ menu's primary items: View Profile, Scheduled Messages, the copied
handle and Open In Telegram. Split out of `ThreadHeader` to keep that module
under the god-file cap; the header owns what each ask does and passes it down.
*/
export function ThreadHeaderMenuPrimary({
  username,
  onViewProfile,
  onOpenScheduled,
}: {
  username: string | null;
  onViewProfile: () => void;
  onOpenScheduled: () => void;
}) {
  const { t } = useTranslation();
  const openInTelegram = (): void => {
    if (username === null) return;
    const { deepLink, webUrl } = usernameAppLink(username);
    launchTelegramApp(deepLink, webUrl);
  };
  const item =
    'flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left font-medium transition-colors hover:bg-panel focus-visible:bg-panel focus-visible:outline-none';
  return (
    <>
      <button type="button" role="menuitem" className={item} onClick={onViewProfile}>
        <Icon name="person" className="text-muted" />
        <span>{t('thread.viewProfile', 'View Profile')}</span>
      </button>
      <button type="button" role="menuitem" className={item} onClick={onOpenScheduled}>
        <Icon name="schedule" className="text-muted" />
        <span>{t('thread.scheduledMessages', 'Scheduled Messages')}</span>
      </button>
      <CopyUsernameMenuItem username={username} />
      {username ? (
        <button type="button" role="menuitem" className={item} onClick={openInTelegram}>
          <Icon name="open-in-new" className="text-muted" />
          <span>{t('thread.openInTelegram', 'Open In Telegram')}</span>
        </button>
      ) : null}
    </>
  );
}

/**
How long the copied handle stays on the menu item, so the reader sees that
the write happened before the menu goes away.
*/
const COPY_FEEDBACK_MS = 1600;

/**
The ⋮ menu's copy-handle item. It does not close the menu: the feedback
(Copied / Copy Failed) has to be seen where the tap landed.
*/
function CopyUsernameMenuItem({ username }: { username: string | null }) {
  const { t } = useTranslation();
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');

  useEffect(() => {
    if (copyState === 'idle') return;
    const timer = setTimeout(() => setCopyState('idle'), COPY_FEEDBACK_MS);
    return () => clearTimeout(timer);
  }, [copyState]);

  if (username === null) return null;
  const copyUsername = async (): Promise<void> => {
    try {
      await writeClipboard(`@${username}`);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
  };
  return (
    <button
      type="button"
      role="menuitem"
      className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left font-medium transition-colors hover:bg-panel focus-visible:bg-panel focus-visible:outline-none"
      onClick={() => void copyUsername()}
    >
      <Icon name="copy" className="text-muted" />
      <span>
        {copyState === 'copied'
          ? t('thread.copied', 'Copied')
          : copyState === 'failed'
            ? t('thread.copyFailed', 'Copy Failed')
            : t('thread.copyUsername', 'Copy @{{username}}', { username })}
      </span>
    </button>
  );
}

export function ThreadHeaderActions({
  kind,
  archived,
  muted,
  canArchive,
  canMute,
  canSetAutoDelete,
  blocked,
  canBlock,
  onRequestBlock,
  canLeave,
  canDeleteChat,
  onDeleteChat,
  closeMenu,
  requestArchive,
  onRequestMute,
  unreadMarked,
  onToggleUnreadMarked,
  requestAutoDelete,
  onLeaveChat,
}: ThreadHeaderActionsProps) {
  const { t } = useTranslation();
  if (!canArchive && !canMute && !canSetAutoDelete && !canBlock && !canLeave && !onDeleteChat && !onToggleUnreadMarked) return null;
  const item =
    'flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left font-medium transition-colors hover:bg-panel focus-visible:bg-panel focus-visible:outline-none';
  return (
    <>
      <div className="my-1 h-px bg-line" role="separator" />
      {canArchive ? (
        // The archive is Telegram's own place for the chats that are put
        // away; the item offers the move in the direction the chat is not
        // in, and the move asks first.
        <button type="button" role="menuitem" className={item} onClick={requestArchive}>
          <Icon name={archived ? 'unarchive' : 'archive'} className="text-muted" />
          <span>{archived ? t('thread.unarchiveChat', 'Unarchive Chat') : t('thread.archiveChatMenu', 'Archive Chat')}</span>
        </button>
      ) : null}
      {canMute ? (
        <button
          type="button"
          role="menuitem"
          className={item}
          onClick={() => {
            closeMenu();
            onRequestMute();
          }}
        >
          <Icon name={muted ? 'notifications' : 'notifications-off'} className="text-muted" />
          <span>{muted ? t('chats.unmute', 'Unmute') : t('chats.mute', 'Mute')}</span>
        </button>
      ) : null}
      {onToggleUnreadMarked ? (
        <button
          type="button"
          role="menuitem"
          className={item}
          onClick={() => {
            closeMenu();
            onToggleUnreadMarked();
          }}
        >
          <Icon name={unreadMarked ? 'done-all' : 'unread'} className="text-muted" />
          <span>{unreadMarked ? t('chats.markAsRead', 'Mark As Read') : t('chats.markAsUnread', 'Mark As Unread')}</span>
        </button>
      ) : null}
      {canSetAutoDelete ? (
        <button
          type="button"
          role="menuitem"
          className={item}
          onClick={() => {
            closeMenu();
            requestAutoDelete();
          }}
        >
          <Icon name="hourglass" className="text-muted" />
          <span>{t('thread.autoDeleteMenu', 'Auto-Delete Messages')}</span>
        </button>
      ) : null}
      {canBlock ? (
        <button
          type="button"
          role="menuitem"
          className={`${item} text-danger`}
          onClick={() => {
            closeMenu();
            onRequestBlock();
          }}
        >
          <Icon name="block" className="text-danger" />
          <span>{blocked ? t('chats.unblockUser', 'Unblock User') : t('chats.blockUser', 'Block User')}</span>
        </button>
      ) : null}
      {canLeave ? (
        <button
          type="button"
          role="menuitem"
          className={`${item} text-danger`}
          onClick={() => {
            closeMenu();
            onLeaveChat();
          }}
        >
          <Icon name="logout" className="text-danger" />
          <span>{kind === 'channel' ? t('thread.leaveChannelMenu', 'Leave Channel') : t('thread.leaveGroupMenu', 'Leave Group')}</span>
        </button>
      ) : null}
      {onDeleteChat && (kind === 'user' || kind === 'bot' || canDeleteChat) ? (
        <button
          type="button"
          role="menuitem"
          className={`${item} text-danger`}
          onClick={() => {
            closeMenu();
            onDeleteChat();
          }}
        >
          <Icon name="delete" className="text-danger" />
          <span>
            {canDeleteChat && kind !== 'user' && kind !== 'bot'
              ? kind === 'channel'
                ? t('thread.deleteChannelMenu', 'Delete Channel')
                : t('thread.deleteGroupMenu', 'Delete Group')
              : t('thread.deleteChatMenu', 'Delete Chat')}
          </span>
        </button>
      ) : null}
    </>
  );
}
