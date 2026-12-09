import { previewOf } from '../format';
import { mediaIcon } from '../media-icons';
import type { DialogMessageDto } from '../types';
import { Icon } from './Icon';

/**
The preview line's contents: the media kind's glyph, then the label or caption.

The glyph stays beside a caption too — the glyph says the last message carries
media, the text says what the peer wrote — and a kind with no glyph of its own
(an emoji-led sticker, an unsupported payload) simply starts with its text.
Split from `ChatList` so that file stays under the god-file cap.
*/
export function ChatPreviewBody({ message }: { message: DialogMessageDto }) {
  const icon = message.media === null ? null : mediaIcon(message.media.kind);
  return (
    <>
      {icon === null ? null : <Icon name={icon} size={14} />}
      {previewOf(message.text, message.media, message.poll, message.serviceAction ?? null, message.outgoing)}
    </>
  );
}
