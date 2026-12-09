import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { fileUrl } from '../api/uploads';
import { serviceActionLabel } from '../service-label';
import type { MessageDto } from '../types';
import { MessageText } from './MessageText';

/**
A service message's rich card: the localised label, the media the action
names (the new group photo, a suggested photo, a gift's sticker) and any text
Telegram attached to the action.

The media streams through `/user/file` addressed by the photo/document id
inside the action, exactly like rich-message media. A file that no longer
resolves hides itself — the label alone still says what happened.
*/
export function ServiceMessageCard({ message }: { message: MessageDto }) {
  const { t } = useTranslation();
  const action = message.serviceAction;
  const [mediaFailed, setMediaFailed] = useState(false);
  if (action === null || action === undefined) return null;
  const label = serviceActionLabel(t, action, message.outgoing);
  const mediaUrl = action.photoId
    ? fileUrl(message.chatId, message.id, { photoId: action.photoId })
    : action.documentId
      ? fileUrl(message.chatId, message.id, { documentId: action.documentId })
      : null;
  return (
    <div className="service-card" data-service-kind={action.kind}>
      {mediaUrl === null || mediaFailed ? null : (
        <img className="service-media" src={mediaUrl} alt="" onError={() => setMediaFailed(true)} />
      )}
      <span>{label}</span>
      {action.message !== null && action.message.text.length > 0 ? (
        <div className="service-attached">
          <MessageText text={action.message.text} entities={action.message.entities} />
        </div>
      ) : null}
    </div>
  );
}
