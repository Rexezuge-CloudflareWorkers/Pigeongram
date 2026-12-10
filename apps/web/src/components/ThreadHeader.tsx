import { useTranslation } from 'react-i18next';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useProfile } from '../useProfile';
import type { ThreadHeaderProps } from '../thread-header-props';
import { Icon } from './Icon';
import { IconButton } from './IconButton';
import { Presence } from './Presence';
import { AutoDeleteDialog } from './AutoDeleteDialog';
import { ProfilePopup } from './ProfilePopup';
import { ThreadHeaderActions, ThreadHeaderMenuPrimary } from './ThreadHeaderActions';
import { ArchiveConfirmDialog, ChatInviteLinksDialog, ChatMembersDialog, ChatProfileEditor } from './ThreadHeaderDialogs';
import { ThreadHeaderTitle } from './ThreadHeaderTitle';
import { AnchoredMenu, useAnchoredMenu } from './useAnchoredMenu';

/**
The nav bar of the open chat: who it is, and what can be done with it. The
picture and name open the profile; ⋮ holds the chat actions — profile, copy,
open in the app, archive, mute, auto-delete, leave and delete. The menu is a fixed portal,
clamped to the viewport, with focus returned to the trigger on close.
*/

export function ThreadHeader({
  chat,
  presence,
  typing,
  topicTitle,
  archived,
  onBack,
  onBackToTopics,
  onSetArchived,
  canArchive,
  muted,
  canMute,
  onRequestMute,
  unreadMarked = false,
  onSetUnreadMarked,
  autoDeletePeriodSeconds,
  canSetAutoDelete,
  onSetAutoDelete,
  onError,
  blocked,
  canBlock,
  onRequestBlock,
  canLeave,
  onLeaveChat,
  onDeleteChat,
  onSearch,
  onCall,
  callActive,
  onOpenScheduled,
  onOpenChat,
  selfId,
  memberChange,
}: ThreadHeaderProps) {
  const { t } = useTranslation();
  const { profile, loading, error, read, noteAutoDelete, noteChatProfile } = useProfile(chat.id);
  const [menuOpen, setMenuOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [autoDeleteOpen, setAutoDeleteOpen] = useState(false);
  const [autoDeleting, setAutoDeleting] = useState(false);
  const [membersOpen, setMembersOpen] = useState(false);
  const [inviteLinksOpen, setInviteLinksOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const menuId = useId();
  const username = chat.username;
  const closeProfile = useCallback((): void => {
    setProfileOpen(false);
  }, []);

  const { menuRef, position, onKeyDown } = useAnchoredMenu({
    open: menuOpen,
    onClose: () => setMenuOpen(false),
    anchor: () => {
      const trigger = triggerRef.current;
      return trigger ? { kind: 'trigger', rect: trigger.getBoundingClientRect() } : null;
    },
    align: 'end',
    trigger: triggerRef,
    returnFocus: () => triggerRef.current?.focus(),
  });

  // The profile belongs to the chat that was open when it was asked for, so a
  // chat the reader has moved on from must not be described by it.
  const openProfile = (opener: HTMLElement | null): void => {
    openerRef.current = opener;
    setProfileOpen(true);
    read(chat.id);
  };

  /**
  The menu item asks before it moves: the archive takes the chat out of the
  list, and the reader may only have meant to look at the menu.
  */
  const requestArchive = (): void => {
    setMenuOpen(false);
    setArchiveConfirmOpen(true);
  };

  const confirmArchive = useCallback(async (): Promise<void> => {
    setArchiving(true);
    try {
      await onSetArchived(!archived);
      setArchiveConfirmOpen(false);
    } finally {
      setArchiving(false);
    }
  }, [archived, onSetArchived]);

  // The dialog's period (folded live into the lists) is the picker's starting
  // point; the profile's full-peer period stands in when the dialog read did
  // not carry one. Folding the dialog value back into the kept profile keeps
  // a later profile paint from resurrecting the old timer.
  const effectiveAutoDeletePeriod = autoDeletePeriodSeconds ?? profile?.autoDeletePeriodSeconds ?? null;

  useEffect(() => {
    if (autoDeletePeriodSeconds !== null) noteAutoDelete(chat.id, autoDeletePeriodSeconds);
  }, [autoDeletePeriodSeconds, chat.id, noteAutoDelete]);

  // A rename folded into the header's chat (the edit dialog's save, another
  // tab's echo) must not be repainted over by the popup's kept profile.
  useEffect(() => {
    noteChatProfile(chat.id, { title: chat.title, photo: chat.photo });
  }, [chat.id, chat.photo, chat.title, noteChatProfile]);

  const openEditProfile = useCallback((): void => {
    setProfileOpen(false);
    setEditProfileOpen(true);
  }, []);

  const confirmAutoDelete = useCallback(
    async (periodSeconds: number): Promise<void> => {
      setAutoDeleting(true);
      try {
        await onSetAutoDelete(periodSeconds);
        setAutoDeleteOpen(false);
      } finally {
        setAutoDeleting(false);
      }
    },
    [onSetAutoDelete],
  );

  const openAutoDelete = useCallback((): void => {
    setProfileOpen(false);
    setAutoDeleteOpen(true);
  }, []);

  const openMembers = useCallback((): void => {
    setProfileOpen(false);
    setMembersOpen(true);
  }, []);

  const openInviteLinks = useCallback((): void => {
    setProfileOpen(false);
    setInviteLinksOpen(true);
  }, []);

  const canListMembers = chat.kind === 'group' || chat.kind === 'supergroup' || chat.kind === 'channel';
  const membersRefreshSeq = memberChange !== null && memberChange.chatId === chat.id ? memberChange.seq : 0;

  const requestBlockFromProfile = useCallback((): void => {
    setProfileOpen(false);
    onRequestBlock();
  }, [onRequestBlock]);

  return (
    <>
      <header className="thread-head">
        {/* In a topic the one back affordance steps to the topics list
            instead of the chat list, and says so. */}
        <button
          type="button"
          className="back"
          onClick={onBackToTopics ?? onBack}
          aria-label={onBackToTopics ? t('a11y.backToTopics', 'Back To Topics') : t('a11y.backToChatList', 'Back To Chat List')}
        >
          <Icon name="arrow-left" />
        </button>
        <ThreadHeaderTitle chat={chat} presence={presence} typing={typing} topicTitle={topicTitle} onOpenProfile={openProfile} />
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <IconButton size="small" onClick={onSearch} aria-label={t('thread.searchIn', 'Search In {{title}}', { title: chat.title })}>
            <Icon name="search" />
          </IconButton>
          {chat.kind === 'user' ? (
            <IconButton
              size="small"
              onClick={onCall}
              disabled={callActive}
              aria-label={t('thread.callFor', 'Call {{title}}', { title: chat.title })}
            >
              <Icon name="call" />
            </IconButton>
          ) : null}
          <IconButton
            ref={triggerRef}
            size="small"
            onClick={() => setMenuOpen((open) => !open)}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-controls={menuId}
            aria-label={t('thread.menuFor', 'Menu For {{title}}', { title: chat.title })}
          >
            <Icon name="more-vertical" />
          </IconButton>
        </div>
      </header>

      <Presence visible={menuOpen}>
        {menuOpen ? (
          <AnchoredMenu
            menuRef={menuRef}
            position={position}
            onKeyDown={onKeyDown}
            id={menuId}
            className="w-[220px] max-w-[calc(100vw-16px)] p-2"
            label={t('thread.menuFor', 'Menu For {{title}}', { title: chat.title })}
          >
            <ThreadHeaderMenuPrimary
              username={username}
              onViewProfile={() => {
                setMenuOpen(false);
                openProfile(triggerRef.current);
              }}
              onOpenScheduled={() => {
                setMenuOpen(false);
                onOpenScheduled();
              }}
            />
            <ThreadHeaderActions
              kind={chat.kind}
              archived={archived}
              muted={muted}
              canArchive={canArchive}
              canMute={canMute}
              canSetAutoDelete={canSetAutoDelete}
              blocked={blocked}
              canBlock={canBlock}
              onRequestBlock={onRequestBlock}
              canLeave={canLeave}
              canDeleteChat={chat.canDeleteChat === true}
              onDeleteChat={onDeleteChat}
              closeMenu={() => setMenuOpen(false)}
              requestArchive={requestArchive}
              onRequestMute={onRequestMute}
              unreadMarked={unreadMarked}
              onToggleUnreadMarked={
                onSetUnreadMarked === undefined
                  ? undefined
                  : () => {
                      const marked = !unreadMarked;
                      onSetUnreadMarked(marked);
                      // Marking would be undone by the next scroll-driven read receipt, so it leaves the thread.
                      if (marked) onBack();
                    }
              }
              requestAutoDelete={() => setAutoDeleteOpen(true)}
              onLeaveChat={onLeaveChat}
            />
          </AnchoredMenu>
        ) : null}
      </Presence>

      <Presence visible={profileOpen}>
        {profileOpen ? (
          <ProfilePopup
            chat={chat}
            profile={profile}
            loading={loading}
            error={error}
            onRetry={() => read(chat.id, true)}
            onClose={closeProfile}
            returnFocus={() => openerRef.current?.focus()}
            autoDeletePeriodSeconds={autoDeletePeriodSeconds}
            onOpenAutoDelete={canSetAutoDelete ? openAutoDelete : undefined}
            onEditProfile={chat.canEditProfile ? openEditProfile : undefined}
            blocked={profile?.blocked ?? blocked}
            onRequestBlock={canBlock ? requestBlockFromProfile : undefined}
            onOpenMembers={canListMembers ? openMembers : undefined}
            onOpenInviteLinks={chat.canManageInviteLinks === true ? openInviteLinks : undefined}
          />
        ) : null}
      </Presence>

      <ChatProfileEditor
        open={editProfileOpen}
        chat={chat}
        onClose={() => setEditProfileOpen(false)}
        onSaved={(change) => noteChatProfile(chat.id, change)}
        onError={onError}
        returnFocus={() => openerRef.current?.focus()}
      />

      <Presence visible={autoDeleteOpen}>
        {autoDeleteOpen ? (
          <AutoDeleteDialog
            periodSeconds={effectiveAutoDeletePeriod}
            busy={autoDeleting}
            onClose={() => setAutoDeleteOpen(false)}
            onConfirm={(periodSeconds) => void confirmAutoDelete(periodSeconds)}
            returnFocus={() => triggerRef.current?.focus()}
          />
        ) : null}
      </Presence>

      <ChatMembersDialog
        open={membersOpen}
        chatId={chat.id}
        chatTitle={chat.title}
        selfId={selfId}
        canManage={chat.canManageMembers === true}
        refreshSeq={membersRefreshSeq}
        onClose={() => setMembersOpen(false)}
        onOpenChat={onOpenChat}
        onError={onError}
        returnFocus={() => openerRef.current?.focus()}
      />

      <ChatInviteLinksDialog
        open={inviteLinksOpen}
        chatId={chat.id}
        chatTitle={chat.title}
        onClose={() => setInviteLinksOpen(false)}
        onError={onError}
        returnFocus={() => openerRef.current?.focus()}
      />

      <ArchiveConfirmDialog
        open={archiveConfirmOpen}
        archived={archived}
        title={chat.title}
        busy={archiving}
        onConfirm={() => void confirmArchive()}
        onCancel={() => setArchiveConfirmOpen(false)}
        returnFocus={() => triggerRef.current?.focus()}
      />
    </>
  );
}
