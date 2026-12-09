import type { Message } from '@mtcute/core';
import { toServiceActionDto } from './dto-service';
import { serviceFallbackText } from './service-fallback';

/**
English fallback label for a service message.

mtcute leaves `Message.text` empty for service messages on purpose — the
label is the client's job. The structured DTO (`dto-service.ts`) is what
the SPA renders localised; this sentence (built in `service-fallback.ts`)
is the bridge's `MessageDto.text` for push snippets and older surfaces.
Non-service messages answer ''.
*/
export function serviceText(message: Message, senderName: string | null): string {
  if (!message.isService) return '';
  return serviceFallbackText(toServiceActionDto(message, senderName), message, senderName);
}
