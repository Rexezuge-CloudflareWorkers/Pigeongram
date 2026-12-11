import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import type { ActiveReplyKeyboard } from '../reply-keyboard';
import type { BotCommandDto, ChatDto, MessageDto, MessageReplyKeyboardButtonDto, PollDraft, StickerDto } from '../types';
import { chatThreadKey } from '../thread-state';
import type { UploadRequest } from '../upload';
import { Composer } from './Composer';

/**
The bottom of the thread: the composer, the Join action for a preview, the
blocked notice, or the notice that explains why the account cannot post
here.

Split from `ThreadView.tsx` so the view keeps the scroll and read logic
while this one decides which of them takes the composer's place.
*/

interface ThreadFooterProps {
  chat: ChatDto;
  /**
  The forum topic the open thread shows (`1` is General): the composer is
  keyed per chat-and-topic, so a topic switch reseeds its draft instead of
  leaking the previous topic's text.
  */
  topicId?: number | null;
  /**
  The open chat as a public preview, when the account has not joined it.
  */
  preview: { joining: boolean; requested: boolean } | null;
  onJoin: () => void;
  /**
  Whether the open chat's peer is blocked: the notice with the Unblock
  action takes the composer's place, because a send would go nowhere.
  */
  blocked: boolean;
  /**
  Whether the peer may be unblocked from here (capability and a loaded
  dialog). Without it the notice stands alone.
  */
  canBlock: boolean;
  /**
  Asks to unblock the open chat's peer; absent shaping is the caller's.
  */
  onRequestBlock: () => void;
  /**
  The message being edited, or null when the composer is composing a new
  message. The footer hands it to the composer with the reply target.
  */
  editTarget: MessageDto | null;
  onCancelEdit: () => void;
  onSaveEdit: (text: string) => Promise<void>;
  replyTarget: MessageDto | null;
  botCommands: readonly BotCommandDto[];
  /**
  The chat's active reply keyboard, or null when it shows none. A keyboard
  only makes sense where the composer does, so it rides here.
  */
  replyKeyboard: ActiveReplyKeyboard | null;
  onCancelReply: () => void;
  onSend: (text: string, replyTo?: number) => Promise<void>;
  onSchedule: (text: string, scheduleDate: number, replyTo?: number) => Promise<void>;
  onAttach: (request: UploadRequest) => Promise<void>;
  onSendSticker: (sticker: StickerDto, set: { id: string; accessHash: string } | null, replyTo?: number) => Promise<void>;
  /**
  Creates a poll from the composer's dialog; absent (a private chat) hides
  the poll entry from the attach menu.
  */
  onCreatePoll?: (draft: PollDraft, replyTo?: number) => Promise<void>;
  /**
  Presses a reply keyboard button. The reply target rides along, so a
  keyboard send matches a typed one.
  */
  onPressReplyKeyboard: (button: MessageReplyKeyboardButtonDto, replyTo?: number) => void;
  /**
  The draft Telegram holds for this chat, seeded into the composer. The
  reply half rides the view's own restore, which knows the loaded window.
  */
  draftText?: string;
  /**
  Keeps the server draft in step with the composer while composing.
  */
  onDraftSync?: (text: string, replyToId?: number) => void;
}

export function ThreadFooter({
  chat,
  topicId = null,
  preview,
  blocked,
  canBlock,
  onRequestBlock,
  onJoin,
  editTarget,
  onCancelEdit,
  onSaveEdit,
  replyTarget,
  botCommands,
  replyKeyboard,
  onCancelReply,
  onSend,
  onSchedule,
  onAttach,
  onSendSticker,
  onCreatePoll,
  onPressReplyKeyboard,
  draftText,
  onDraftSync,
}: ThreadFooterProps) {
  const { t } = useTranslation();
  if (preview !== null) {
    return (
      <div className="composer composer-notice flex items-center justify-between gap-3">
        <span>{t('thread.previewFooter', 'You Are Previewing This Chat. Join It To Send Messages.')}</span>
        <button
          type="button"
          className="shrink-0 rounded-full bg-accent px-4 py-2 font-semibold text-on-primary transition-colors hover:bg-accent/90 focus-visible:bg-accent/90 focus-visible:outline-none disabled:cursor-default disabled:opacity-50"
          onClick={onJoin}
          disabled={preview.joining || preview.requested}
        >
          {preview.joining
            ? t('common.joining', 'Joining…')
            : preview.requested
              ? t('common.requestSent', 'Request Sent')
              : t('common.join', 'Join')}
        </button>
      </div>
    );
  }
  if (blocked) {
    return (
      <div className="composer composer-notice flex items-center justify-between gap-3">
        <span>{t('thread.blockedNotice', 'You Blocked This User. Unblock Them To Resume The Conversation.')}</span>
        {canBlock ? (
          <button
            type="button"
            className="shrink-0 rounded-full bg-accent px-4 py-2 font-semibold text-on-primary transition-colors hover:bg-accent/90 focus-visible:bg-accent/90 focus-visible:outline-none"
            onClick={onRequestBlock}
          >
            {t('chats.unblockUser', 'Unblock User')}
          </button>
        ) : null}
      </div>
    );
  }
  if (!chat.canSendMessages) {
    return <p className="composer composer-notice">{sendBlockedNotice(t, chat)}</p>;
  }
  return (
    <>
      {/*
      A per-chat-and-topic instance keeps a draft and an open command menu
      from leaking into the next thread or topic.
      */}
      <Composer
        key={chatThreadKey(chat.id, topicId)}
        placeholder={replyKeyboard?.keyboard.placeholder ?? t('thread.messagePlaceholder', 'Message')}
        editTarget={editTarget}
        replyTarget={replyTarget}
        botCommands={botCommands}
        replyKeyboard={replyKeyboard}
        onCancelReply={onCancelReply}
        onCancelEdit={onCancelEdit}
        onSaveEdit={onSaveEdit}
        onSend={onSend}
        onSchedule={onSchedule}
        onAttach={onAttach}
        onSendSticker={onSendSticker}
        {...(onCreatePoll !== undefined && { onCreatePoll })}
        onPressReplyKeyboard={onPressReplyKeyboard}
        initialText={draftText}
        onDraftSync={onDraftSync}
      />
    </>
  );
}

/**
The read-only notice shown in place of the composer: a broadcast channel
explains itself, everything else was restricted by the chat's admins.
*/
function sendBlockedNotice(t: TFunction, chat: ChatDto): string {
  return chat.kind === 'channel'
    ? t('thread.channelRestricted', 'Only Admins Can Post In This Channel.')
    : t('thread.sendRestricted', 'The Admins Of This Chat Have Restricted Your Ability To Send Messages.');
}
