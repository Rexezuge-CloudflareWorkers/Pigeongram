import type { MessageEntity } from '@mtcute/core';
import type { MessageEntityDto } from '../types';

/**
Maps one of mtcute's high-level message entities onto the bridge's shape.
Rich messages reuse this too: their rich-text nodes are flattened into
ordinary entities, so both kinds of span are rendered by the same SPA code.
*/
export function toMessageEntityDto(entity: MessageEntity): MessageEntityDto {
  const params = entity.params;
  const dto: MessageEntityDto = {
    offset: entity.offset,
    length: entity.length,
    kind: entity.kind,
  };
  if (params.kind === 'text_link') dto.url = params.url;
  if (params.kind === 'pre' && params.language !== undefined) dto.language = params.language;
  if (params.kind === 'text_mention') dto.userId = params.userId;
  return dto;
}
