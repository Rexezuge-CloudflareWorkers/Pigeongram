import { useTranslation } from 'react-i18next';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { formatListStamp, formatTyping, previewOf } from '../format';
import type { TypingIndicator } from '../state/typing';
import { mediaIcon } from '../media-icons';
import type { PendingMessage } from '../outbox';
import { withPendingDialogs } from '../outbox';
import type { ChatDto, DialogDto, DialogMessageDto, PeerId } from '../types';
import { Avatar } from './Avatar';
import { Badge } from './Badge';
import { ChatMenu } from './ChatMenu';
import { Icon } from './Icon';
import { Presence } from './Presence';

/**
How long a touch must hold a chat row before its context menu opens, and how
far it may drift first: the slop is what lets a press that turns into a
scroll keep scrolling instead of opening the menu.
*/
const LONG_PRESS_MS = 500;
const LONG_PRESS_SLOP_PX = 10;
/**
Horizontal swipe distance that reveals the row's quick actions.
*/
const SWIPE_REVEAL_PX = 56;

interface ChatListProps {
  dialogs: DialogDto[];
  activeChatId: PeerId | null;
  loading: boolean;
  /**
  Sends still in flight, folded over the server dialogs for the preview and
  ordering only. Dropping one from the outbox is the rollback.
  */
  pending?: readonly PendingMessage[];
  /**
  Who is composing in a chat, while anyone is: the row's preview shows it
  above the draft and the last message, as an overlay only — the dialog it
  rides on is never written, so expiry restores the preview underneath.
  */
  typingFor?: (chatId: PeerId) => TypingIndicator | null;
  onSelect: (chat: ChatDto) => void;
  /**
  Marks a chat read from its context menu, including an unread backlog no
  thread has loaded.
  */
  onMarkRead?: (chatId: PeerId) => void;
  /**
  Pins the chat in this list, or unpins it.
  */
  onSetPinned?: (chatId: PeerId, pinned: boolean) => void;
  /**
  Mutes the chat's notifications, or unmutes them.
  */
  onSetMuted?: (chatId: PeerId, muted: boolean) => void;
  /**
  Asks to leave a group or channel from its row's context menu. Absent where
  the list cannot write.
  */
  onLeaveChat?: (chatId: PeerId) => void;
  /**
  Asks to block or unblock a row's peer from its context menu. Absent where
  the list cannot write.
  */
  onRequestBlock?: (chatId: PeerId) => void;
  /**
  Deletes a private chat from its row's context menu. Absent where the list
  cannot write.
  */
  onDeleteChat?: (chatId: PeerId) => void;
  /**
  What an empty list says. The archive has its own wording: an empty
  archive is not an account without chats.
  */
  emptyLabel?: string;
}

interface ChatMenuState {
  chatId: PeerId;
  x: number;
  y: number;
}

/**
The preview line's contents: the media kind's glyph, then the label or caption.

The glyph stays beside a caption too — the glyph says the last message carries
media, the text says what the peer wrote — and a kind with no glyph of its own
(an emoji-led sticker, an unsupported payload) simply starts with its text.
*/
function ChatPreviewBody({ message }: { message: DialogMessageDto }) {
  const icon = message.media === null ? null : mediaIcon(message.media.kind);
  return (
    <>
      {icon === null ? null : <Icon name={icon} size={14} />}
      {previewOf(message.text, message.media, message.poll, message.serviceAction ?? null, message.outgoing)}
    </>
  );
}

export function ChatList({
  dialogs,
  activeChatId,
  loading,
  pending = [],
  typingFor,
  onSelect,
  onMarkRead,
  onSetPinned,
  onSetMuted,
  onLeaveChat,
  onRequestBlock,
  onDeleteChat,
  emptyLabel,
}: ChatListProps) {
  const { t } = useTranslation();
  const emptyText = emptyLabel ?? t('chats.empty', 'No Chats Yet.');
  /**
  The open context menu, named by chat rather than by dialog: a live update
  can replace the row's DTO while the menu is open, and the disabled state
  should follow the current one.
  */
  const [menu, setMenu] = useState<ChatMenuState | null>(null);
  const [swipedId, setSwipedId] = useState<PeerId | null>(null);
  const [swipeOffset, setSwipeOffset] = useState(0);
  const press = useRef<{ x: number; y: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  // FLIP bookkeeping (below): each row's last layout top and the cleanup
  // timers of any glide still running.
  const rowNodes = useRef(new Map<PeerId, HTMLLIElement>());
  const previousTops = useRef(new Map<PeerId, number>());
  const flipTimers = useRef(new Map<PeerId, ReturnType<typeof setTimeout>>());
  /**
  A long press that matured already opened the menu; the click the browser
  dispatches when the finger lifts must not also open the chat.
  */
  const suppressClick = useRef(false);

  // A long press must not outlive the list (a live update can unmount a row).
  useEffect(
    () => () => {
      if (press.current !== null) clearTimeout(press.current.timer);
      for (const timer of flipTimers.current.values()) clearTimeout(timer);
      flipTimers.current.clear();
    },
    [],
  );

  const rows = pending.length === 0 ? dialogs : withPendingDialogs(dialogs, pending, activeChatId);

  // Reorder FLIP: a pin move or a fresher message re-sorts the list, and the
  // rows glide to their new places instead of jumping. Each row's previous
  // layout top is remembered; a moved row is inverted by the delta on its
  // inner `.chat-row` (never the `li`, whose entrance fill would override the
  // inline transform, and never the swipe-transformed button) and played
  // back to rest. New rows have no previous top and keep their entrance;
  // the archive/main swap shares no ids, so nothing glides across lists.
  // `offsetTop` ignores transforms and scroll, so the deltas stay layout-true.
  useLayoutEffect(() => {
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const previous = previousTops.current;
    const next = new Map<PeerId, number>();
    for (const dialog of rows) {
      const row = rowNodes.current.get(dialog.chat.id);
      if (row === undefined) continue;
      const top = row.offsetTop;
      next.set(dialog.chat.id, top);
      if (reduced) continue;
      const previousTop = previous.get(dialog.chat.id);
      if (previousTop === undefined || previousTop === top) continue;
      const target = row.firstElementChild instanceof HTMLElement ? row.firstElementChild : null;
      if (target === null) continue;
      const running = flipTimers.current.get(dialog.chat.id);
      if (running !== undefined) clearTimeout(running);
      target.style.transition = 'none';
      target.style.transform = `translateY(${String(previousTop - top)}px)`;
      void target.offsetHeight;
      const play = (): void => {
        target.style.transition = 'transform var(--dur-base) var(--ease-out)';
        target.style.transform = '';
        const timer = setTimeout(() => {
          target.style.transition = '';
          flipTimers.current.delete(dialog.chat.id);
        }, 250);
        flipTimers.current.set(dialog.chat.id, timer);
      };
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(play);
      else play();
    }
    previousTops.current = next;
  }, [rows]);

  if (loading && dialogs.length === 0) {
    // The official clients shimmer placeholder rows rather than spin: the
    // layout arrives complete and the photos fill in. The live region keeps
    // the wait audible; the bones are decorative.
    return (
      <>
        <span role="status" className="sr-only">
          {t('a11y.loadingChats', 'Loading chats…')}
        </span>
        <ul className="chat-skeleton" aria-hidden="true">
          {Array.from({ length: 7 }, (_, index) => (
            <li key={index} className="chat-skeleton-row row-enter" style={{ ['--row-index' as string]: Math.min(index, 8) }}>
              <span className="skeleton skeleton-circle" />
              <span className="skeleton-stack">
                <span className="skeleton skeleton-line short" />
                <span className="skeleton skeleton-line long" />
              </span>
            </li>
          ))}
        </ul>
      </>
    );
  }
  if (rows.length === 0) {
    return <p className="muted pad">{emptyText}</p>;
  }
  const menuDialog = menu === null ? null : (rows.find((dialog) => dialog.chat.id === menu.chatId) ?? null);
  const cancelPress = (): void => {
    if (press.current === null) return;
    clearTimeout(press.current.timer);
    press.current = null;
  };
  const openMenu = (dialog: DialogDto, x: number, y: number): void => {
    setMenu({ chatId: dialog.chat.id, x, y });
  };

  return (
    <>
      <ul className="chats">
        {rows.map((dialog, index) => {
          const last = dialog.lastMessage;
          // An unsent draft outranks the last message as the row's preview,
          // the way the official clients show it; clearing the draft gives
          // the preview back to the newest message.
          const draftText = dialog.draft?.text;
          // A composing peer outranks even the draft: the official clients
          // show the live state while it lasts, then hand the preview back.
          const typing = typingFor?.(dialog.chat.id) ?? null;
          const isSwiped = swipedId === dialog.chat.id;
          return (
            <li
              key={dialog.chat.id}
              ref={(element) => {
                if (element === null) rowNodes.current.delete(dialog.chat.id);
                else rowNodes.current.set(dialog.chat.id, element);
              }}
              className="row-enter"
              style={{ ['--row-index' as string]: Math.min(index, 8) }}
            >
              <div className="chat-row">
                {isSwiped && dialog.unread > 0 ? (
                  <div className="chat-swipe-actions">
                    <button
                      type="button"
                      className="swipe-btn"
                      onClick={() => {
                        onMarkRead?.(dialog.chat.id);
                        setSwipedId(null);
                        setSwipeOffset(0);
                      }}
                    >
                      <Icon name="check" size={14} /> {t('chats.read', 'Read')}
                    </button>
                  </div>
                ) : null}
                <button
                  type="button"
                  data-tappable
                  data-unread={dialog.unread > 0 ? 'true' : undefined}
                  className={`chat group${dialog.chat.id === activeChatId ? ' active' : ''}${isSwiped ? ' is-swiping' : ''}`}
                  style={isSwiped ? { transform: `translateX(${-SWIPE_REVEAL_PX}px)` } : undefined}
                  onClick={() => {
                    if (suppressClick.current) {
                      suppressClick.current = false;
                      return;
                    }
                    if (isSwiped) {
                      setSwipedId(null);
                      setSwipeOffset(0);
                      return;
                    }
                    onSelect(dialog.chat);
                  }}
                  onContextMenu={(event) => {
                    const rect = event.currentTarget.getBoundingClientRect();
                    openMenu(dialog, event.clientX || rect.left + rect.width / 2, event.clientY || rect.top + rect.height / 2);
                    event.preventDefault();
                  }}
                  onPointerDown={(event) => {
                    suppressClick.current = false;
                    if (event.pointerType !== 'touch') return;
                    cancelPress();
                    const { clientX: x, clientY: y } = event;
                    press.current = {
                      x,
                      y,
                      timer: setTimeout(() => {
                        press.current = null;
                        suppressClick.current = true;
                        openMenu(
                          {
                            chat: dialog.chat,
                            unread: dialog.unread,
                            pinned: dialog.pinned,
                            archived: dialog.archived,
                            lastMessage: dialog.lastMessage,
                          } as DialogDto,
                          x,
                          y,
                        );
                      }, LONG_PRESS_MS),
                    };
                    setSwipedId((current) => (current === dialog.chat.id ? null : current));
                  }}
                  onPointerMove={(event) => {
                    const current = press.current;
                    if (current === null) return;
                    const dx = event.clientX - current.x;
                    const dy = Math.abs(event.clientY - current.y);
                    // A horizontal swipe left reveals mark-read.
                    if (dx < -LONG_PRESS_SLOP_PX && Math.abs(dx) > dy * 1.2) {
                      cancelPress();
                      setSwipeOffset(Math.max(dx, -SWIPE_REVEAL_PX));
                      if (dx <= -SWIPE_REVEAL_PX) {
                        setSwipedId(dialog.chat.id);
                      }
                      return;
                    }
                    if (
                      Math.abs(event.clientX - current.x) > LONG_PRESS_SLOP_PX ||
                      Math.abs(event.clientY - current.y) > LONG_PRESS_SLOP_PX
                    ) {
                      cancelPress();
                    }
                  }}
                  onPointerUp={() => {
                    cancelPress();
                    if (swipeOffset !== 0 && swipedId !== dialog.chat.id) setSwipeOffset(0);
                  }}
                  onPointerCancel={() => {
                    cancelPress();
                    setSwipeOffset(0);
                  }}
                >
                  <Avatar
                    chatId={dialog.chat.id}
                    photo={dialog.chat.photo}
                    title={dialog.chat.title}
                    kind={dialog.chat.kind}
                    presence={dialog.chat.presence}
                  />
                  <span className="chat-body">
                    <span className="chat-top">
                      <span className="chat-title">{dialog.chat.title}</span>
                      {typing !== null ? null : dialog.draft ? (
                        <span className="chat-stamp">{formatListStamp(dialog.draft.date)}</span>
                      ) : last ? (
                        <span className="chat-stamp">{formatListStamp(last.date)}</span>
                      ) : null}
                    </span>
                    <span className="chat-bottom">
                      {typing !== null ? (
                        <span className="chat-preview chat-preview-draft">{formatTyping(typing, false)}</span>
                      ) : draftText ? (
                        <span className="chat-preview chat-preview-draft">
                          {t('chats.draftPreview', 'Draft: {{text}}', { text: draftText })}
                        </span>
                      ) : (
                        <span className="chat-preview">{last ? <ChatPreviewBody message={last} /> : '—'}</span>
                      )}
                      {/* The count and the pin share one slot: the count has priority,
                        so an unread pinned chat drops the pin. */}
                      {dialog.unread > 0 ? (
                        <Badge count={dialog.unread} muted={dialog.muted} />
                      ) : dialog.pinned ? (
                        <span data-pin="pinned" aria-hidden="true" className="shrink-0 text-muted">
                          <Icon name="pin" size={14} />
                        </span>
                      ) : null}
                    </span>
                  </span>
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      <Presence visible={menu !== null}>
        {menu && menuDialog ? (
          <ChatMenu
            dialog={menuDialog}
            x={menu.x}
            y={menu.y}
            onMarkRead={(chatId) => onMarkRead?.(chatId)}
            onSetPinned={onSetPinned}
            onSetMuted={onSetMuted}
            onLeaveChat={onLeaveChat}
            onRequestBlock={onRequestBlock}
            onDeleteChat={onDeleteChat}
            onClose={() => setMenu(null)}
          />
        ) : null}
      </Presence>
    </>
  );
}
