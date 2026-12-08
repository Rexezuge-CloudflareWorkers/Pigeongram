import { renderMessageText } from '../richtext';
import type { RichTextHandlers } from '../richtext';
import { useHashtagHandler, useTelegramLinkHandler } from '../telegram-links';
import type { MessageEntityDto } from '../types';

/**
A message body's rich text, with its links and hashtags routed by the app
(see `telegram-links.tsx`): Telegram links open a chat here or hand off to
the installed app, a hashtag opens a search for it, ordinary links keep
their default new-tab behavior.

`imageUrl` resolves an inline rich-text image's document id to a file URL;
only views that hold the message (and so can stream from it) pass it, and the
image span renders nothing where it is absent.
*/
export function MessageText({
  text,
  entities,
  imageUrl,
}: {
  text: string;
  entities: MessageEntityDto[];
  imageUrl?: (documentId: string) => string | null;
}) {
  const link = useTelegramLinkHandler();
  const hashtag = useHashtagHandler();
  const handlers: RichTextHandlers = {
    ...(link !== null && { onLinkClick: link }),
    ...(hashtag !== null && { onHashtagClick: hashtag }),
    ...(imageUrl !== undefined && {
      onImage: (entity: MessageEntityDto): string | null => (entity.documentId === undefined ? null : imageUrl(entity.documentId)),
    }),
  };
  const empty = link === null && hashtag === null && imageUrl === undefined;
  return <>{renderMessageText(text, entities, empty ? undefined : handlers)}</>;
}
