import { useCallback } from 'react';
import { readWatermark } from './reading';
import { isAtBottom } from './thread-position';
import type { ChatDto, MessageDto } from './types';
import type { ReadWatermarkDebounce } from './useReadWatermark';

/**
Reduces the thread scroll container's current position to a read watermark:
every incoming message at least partially in view, or the newest one when
pinned to the bottom. An already-reported watermark is left alone by the
debounce. Split out of `ThreadView` to keep that module under the god-file
cap.
*/
export function useReportVisible({
  chat,
  messages,
  watermarkDebounce,
}: {
  chat: ChatDto | null;
  messages: readonly MessageDto[];
  watermarkDebounce: ReadWatermarkDebounce;
}): (element: HTMLDivElement) => void {
  return useCallback(
    (element: HTMLDivElement): void => {
      const atBottom = isAtBottom(element);
      const visible = new Set<number>();
      if (!atBottom) {
        const container = element.getBoundingClientRect();
        for (const node of element.querySelectorAll<HTMLElement>('[data-message-ids]')) {
          const rect = node.getBoundingClientRect();
          if (rect.top < container.bottom && rect.bottom > container.top) {
            // An album is one element for several messages: a visible bubble
            // proves every member seen.
            for (const id of (node.dataset.messageIds ?? '').split(' ')) {
              if (id) visible.add(Number(id));
            }
          }
        }
      }
      const watermark = readWatermark(messages, visible, atBottom);
      if (watermark !== null && chat) watermarkDebounce.schedule(chat.id, watermark);
    },
    [chat, messages, watermarkDebounce],
  );
}
