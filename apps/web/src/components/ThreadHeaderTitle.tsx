import { useTranslation } from 'react-i18next';
import { formatPresence, formatTyping } from '../format';
import type { TypingIndicator } from '../state/typing';
import type { ChatDto, PresenceDto } from '../types';
import { Avatar } from './Avatar';

/**
The open chat's picture and name: the two controls that open its profile, and
the subtitle line beneath the name.

The official header always says where the peer stands; it rides the same
presence the avatar badge shows. A composing peer outranks it for as long as
their entry lives — named in a group, where the name is information, and
plain in a private chat, where the header already says who they are. Split
from `ThreadHeader` so that file stays under the god-file cap.
*/

interface ThreadHeaderTitleProps {
  chat: ChatDto;
  /**
  The open chat's live presence.
  */
  presence: PresenceDto | null;
  /**
  Who is composing in the open chat right now, while anyone is.
  */
  typing: TypingIndicator | null;
  /**
  The open forum topic's title. It takes the subtitle only while nobody is
  typing — a live typing state outranks it, as it outranks presence.
  */
  topicTitle?: string | null;
  /**
  Opens the profile, from the picture or the name — each control hands over
  itself so focus can return to the one that was used.
  */
  onOpenProfile: (opener: HTMLElement | null) => void;
}

export function ThreadHeaderTitle({ chat, presence, typing, topicTitle = null, onOpenProfile }: ThreadHeaderTitleProps) {
  const { t } = useTranslation();
  const presenceLabel = formatPresence(presence);
  const typingLabel = typing === null ? null : formatTyping(typing, chat.kind !== 'user' && chat.kind !== 'bot');
  // A topic title fills the subtitle only while nobody is composing; typing
  // outranks it, and it outranks presence (the topic is where the reader is).
  const topicLabel = typingLabel === null ? topicTitle : null;
  const subtitle = typingLabel ?? topicLabel ?? presenceLabel;
  const isOnline = presence?.status === 'online';
  const subtitleClass = typingLabel
    ? 'thread-presence typing'
    : topicLabel === null && isOnline
      ? 'thread-presence online'
      : 'thread-presence';

  return (
    <>
      {/* The picture and the name are two ways to the same profile, and each
          is a control of its own. */}
      <button
        type="button"
        className="shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        onClick={(event) => onOpenProfile(event.currentTarget)}
        aria-label={t('thread.viewProfileOf', 'View The Profile Of {{title}}', { title: chat.title })}
      >
        <Avatar chatId={chat.id} photo={chat.photo} title={chat.title} kind={chat.kind} small presence={presence} />
      </button>
      <div className="thread-title">
        <button
          type="button"
          className="truncate text-left text-title-md font-semibold transition-colors hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          onClick={(event) => onOpenProfile(event.currentTarget)}
        >
          {chat.title}
        </button>
        {subtitle === null ? null : <span className={subtitleClass}>{subtitle}</span>}
      </div>
    </>
  );
}
