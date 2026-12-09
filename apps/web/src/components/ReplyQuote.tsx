import { useTranslation } from 'react-i18next';
import type { ReactNode } from 'react';
import { mediaPreview, pollPreview, previewOf } from '../format';
import { serviceActionLabel } from '../service-label';
import { richTextOfMessage } from '../rich-flatten';
import type { MessageDto, MessageReplyDto } from '../types';
import { MessageText } from './MessageText';

/**
The quote block a reply renders above its message body, and the composer's
"replying to…" banner.

The snippet resolves in this order: an explicit quoted fragment, the loaded
original, the original the engine read for an out-of-window reply, a media-kind
label, and finally the unavailable body. A loaded original always wins over a
snapshot, so an edit is never hidden behind a stale preview.
*/

export function MessageReplyQuote({
  reply,
  original,
  onJump,
}: {
  reply: MessageReplyDto;
  /**
  The loaded message this one replies to, when it is still in the thread.
  */
  original: MessageDto | null;
  /**
  Scrolls to the replied-to message; without it the quote renders inert.
  */
  onJump?: (messageId: number) => void;
}) {
  const { t } = useTranslation();
  const name = original
    ? original.outgoing
      ? t('thread.you', 'You')
      : original.senderName
    : reply.outgoing
      ? t('thread.you', 'You')
      : reply.senderName;
  let body: ReactNode;
  const richOriginal = original ? richTextOfMessage(original) : null;
  if (reply.quote && reply.text) {
    body = <MessageText text={reply.text} entities={reply.entities} />;
  } else if (original?.serviceAction) {
    body = serviceActionLabel(t, original.serviceAction, original.outgoing);
  } else if (original?.text) {
    body = <MessageText text={original.text} entities={original.entities} />;
  } else if (richOriginal !== null && richOriginal.text.length > 0) {
    // A rich original has no text of its own: its flattened blocks are the quote.
    body = <MessageText text={richOriginal.text} entities={richOriginal.entities} />;
  } else if (original?.poll) {
    body = pollPreview(original.poll);
  } else if (original?.media) {
    body = mediaPreview(original.media.kind);
  } else if (reply.text) {
    body = <MessageText text={reply.text} entities={reply.entities} />;
  } else if (reply.mediaKind) {
    body = mediaPreview(reply.mediaKind);
  } else {
    body = t('thread.quotedUnavailable', 'Quoted Content Unavailable');
  }

  const jumpTarget = original && reply.origin === 'same_chat' ? reply.messageId : null;
  const content = (
    <>
      {name ? <span className="reply-name">{name}</span> : null}
      <span className="reply-text">{body}</span>
    </>
  );

  if (jumpTarget === null || !onJump) {
    return <div className="reply-quote">{content}</div>;
  }
  return (
    <button
      type="button"
      className="reply-quote jumpable"
      title={t('thread.goToReplied', 'Go To The Replied Message')}
      onClick={() => onJump(jumpTarget)}
    >
      {content}
    </button>
  );
}

export function ComposerReply({ message, onCancel }: { message: MessageDto; onCancel: () => void }) {
  const { t } = useTranslation();
  const name = message.outgoing ? t('thread.you', 'You') : (message.senderName ?? t('search.messageFallback', 'Message'));
  const richPreview = richTextOfMessage(message)?.text;
  return (
    <div className="composer-reply">
      <div className="composer-reply-body">
        <span className="reply-name">{t('thread.replyToName', 'Reply To {{name}}', { name })}</span>
        <span className="reply-text">
          {richPreview && richPreview.length > 0
            ? richPreview
            : previewOf(message.text, message.media, message.poll, message.serviceAction ?? null, message.outgoing)}
        </span>
      </div>
      <button
        type="button"
        className="reply-cancel"
        aria-label={t('thread.cancelReply', 'Cancel Reply')}
        title={t('thread.cancelReply', 'Cancel Reply')}
        onClick={onCancel}
      >
        ×
      </button>
    </div>
  );
}

/**
The composer's edit banner: the same shell as a reply, labelled for the edit it
is, so the composer never looks like it is about to send a second message.
*/
export function ComposerEdit({ message, onCancel }: { message: MessageDto; onCancel: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="composer-reply">
      <div className="composer-reply-body">
        <span className="reply-name">{t('thread.editingMessage', 'Editing Message')}</span>
        <span className="reply-text">{previewOf(message.text, message.media, message.poll)}</span>
      </div>
      <button
        type="button"
        className="reply-cancel"
        aria-label={t('thread.cancelEdit', 'Cancel Edit')}
        title={t('thread.cancelEdit', 'Cancel Edit')}
        onClick={onCancel}
      >
        ×
      </button>
    </div>
  );
}
