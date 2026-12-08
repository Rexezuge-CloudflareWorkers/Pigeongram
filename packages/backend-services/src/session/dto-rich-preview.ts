import type { MessageEntityDto, RichBlockDto, RichTextDto } from '../types';
import { stripImagePlaceholders } from './dto-rich-text';

/**
Preview flattening of already-mapped rich blocks: the text a chat-list row,
a reply quote or a push snippet shows in place of the post itself. Button
rows and dividers carry no prose; inline-image placeholders are stripped.
*/

const EMPTY_TEXT: RichTextDto = { text: '', entities: [] };

/**
Concatenates rich text parts, rebasing each part's entity offsets.
*/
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

/**
The text of a mapped block when it appears inside another block.
*/
function dtoBlockText(block: RichBlockDto): RichTextDto {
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
      return join([dtoBlocksText(block.blocks), block.caption]);
    }
    case 'details': {
      return join([block.title, dtoBlocksText(block.blocks)]);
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
      return join([dtoBlocksText(block.items), block.caption]);
    }
    case 'embed_post': {
      return join([{ text: block.author, entities: [] }, dtoBlocksText(block.blocks), block.caption]);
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
      // A divider, a button row and an unknown block carry no prose, so a
      // preview never shows them.
      return EMPTY_TEXT;
    }
  }
}

export function dtoBlocksText(blocks: readonly RichBlockDto[]): RichTextDto {
  return join(blocks.map(dtoBlockText));
}

/**
The flattened text of already-mapped blocks, with inline-image placeholders
removed and the remaining spans rebased.
*/
export function richTextOfBlocks(blocks: readonly RichBlockDto[]): RichTextDto {
  return stripImagePlaceholders(dtoBlocksText(blocks));
}
