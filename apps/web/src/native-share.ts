import { fileUrl } from './api';
import { downloadFileName, isDownloadable } from './media-download';
import type { NativeSharePayload } from './native-shell';
import type { MessageDto } from './types';

/**
What one message hands to Android's share sheet.

A downloadable message is shared as its original bytes through the
same-origin Access-gated file route the shell is already signed in to. A
text message shares its text and, when the chat has a public link, that
link. The native side accepts only the deployment's own HTTPS `/user/file`
URLs and never sees an account token in the URL.
*/
export function nativeSharePayload(message: MessageDto, link: string | null): NativeSharePayload | null {
  if (message.service) return null;
  if (isDownloadable(message)) {
    const url = new URL(fileUrl(message.chatId, message.id, { quality: 'max', download: true }), location.origin).href;
    const caption = message.text.trim();
    return { url, fileName: downloadFileName(message), ...(caption.length > 0 && { text: caption }) };
  }
  const text = message.text.trim();
  if (text.length > 0) {
    const combined = link === null || text.includes(link) ? text : `${text}\n\n${link}`;
    return { text: combined };
  }
  if (link !== null) return { text: link };
  return null;
}
