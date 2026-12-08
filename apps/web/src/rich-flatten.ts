import type { MessageDto, MessageEntityDto, RichBlockDto, RichTextDto } from './types';

/**
Flattening a rich post's blocks to plain rich text, for the surfaces that show
a snippet instead of the post itself (reply quotes, the composer's reply
banner). The engine flattens the same way for its own previews; this is the
DTO-side mirror, over blocks that arrived already mapped.

Inline-image placeholders (the glyph the engine parked an `image` span on)
are stripped and the remaining spans rebased, so a preview never shows the
placeholder character.
*/

const EMPTY_TEXT: RichTextDto = { text: '', entities: [] };
const IMAGE_PLACEHOLDER = '￼';

function join(parts: readonly RichTextDto[]): RichTextDto {
  let text = '';
  const entities: MessageEntityDto[] = [];
  for (const part of parts) {
    if (part.text.length === 0) continue;
    const prefix = text.length === 0 ? '' : '\n';
    const base = text.length + prefix.length;
    text += prefix + part.text;
    for (const entity of part.entities) entities.push({ ...entity, offset: entity.offset + base });
  }
  return { text, entities };
}

function blockText(block: RichBlockDto): RichTextDto {
  switch (block.kind) {
    case 'heading':
    case 'paragraph':
    case 'preformatted': {
      return block.text;
    }
    case 'quote':
    case 'pullquote': {
      return join([block.text, block.caption]);
    }
    case 'quote_blocks': {
      return join([join(block.blocks.map(blockText)), block.caption]);
    }
    case 'details': {
      return join([block.title, join(block.blocks.map(blockText))]);
    }
    case 'photo':
    case 'video':
    case 'audio':
    case 'document':
    case 'embed':
    case 'map': {
      return block.caption;
    }
    case 'collage':
    case 'slideshow': {
      return join([join(block.items.map(blockText)), block.caption]);
    }
    case 'embed_post': {
      return join([{ text: block.author, entities: [] }, join(block.blocks.map(blockText)), block.caption]);
    }
    case 'math': {
      return { text: block.source, entities: [] };
    }
    case 'author_date': {
      return block.author;
    }
    case 'channel': {
      return { text: block.title ?? '', entities: [] };
    }
    case 'related_articles': {
      return join([block.title, ...block.articles.map((article) => ({ text: article.title ?? article.description ?? '', entities: [] }))]);
    }
    case 'table': {
      return join([block.title, ...block.rows.flat().map((cell) => cell.text)]);
    }
    case 'list': {
      return join(block.items.map((item) => item.text));
    }
    default: {
      return EMPTY_TEXT;
    }
  }
}

function stripImages(flat: RichTextDto): RichTextDto {
  if (!flat.text.includes(IMAGE_PLACEHOLDER)) return flat;
  const entities: MessageEntityDto[] = [];
  for (const entity of flat.entities) {
    if (entity.kind === 'image') continue;
    const offset = flat.text.slice(0, entity.offset).split(IMAGE_PLACEHOLDER).join('').length;
    entities.push({ ...entity, offset });
  }
  return { text: flat.text.split(IMAGE_PLACEHOLDER).join(''), entities };
}

/**
The flattened text of a rich message, or null when the message is not rich.
*/
export function richTextOfMessage(message: MessageDto): RichTextDto | null {
  const rich = message.rich ?? null;
  if (rich === null) return null;
  return stripImages(join(rich.blocks.map(blockText)));
}
