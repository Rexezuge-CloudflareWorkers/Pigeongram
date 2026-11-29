import type { Message, tl } from '@mtcute/core';
import { MessageEntity } from '@mtcute/core';
import { richTextToTextWithEntities } from '@mtcute/core/utils.js';
import type { MessageEntityDto, RichBlockDto, RichListItemDto, RichMessageDto, RichTableCellDto, RichTextDto } from '../types';
import { toMessageEntityDto } from './dto-entity';

/**
Maps Telegram rich messages onto the bridge's DTO. A rich post carries its
content in `richMessage.blocks` — mutually exclusive with `text` and `media` —
so without this mapping it reaches the SPA as an empty bubble.

Rich-text nodes are flattened into the same text/entities shape ordinary
messages use, which keeps the contract and the SPA renderer small: a new inline
node needs no new DTO. Block-level layout (heading, details, photo, table) is
kept so the SPA can draw the post as Telegram does.
*/

const EMPTY_TEXT: RichTextDto = { text: '', entities: [] };

function asId(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'bigint') return String(value);
  if (typeof value === 'object' && 'toString' in value) return (value as { toString(): string }).toString();
  return null;
}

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

function richText(node: tl.TypeRichText | undefined): RichTextDto {
  if (node === undefined || node._ === 'textEmpty') return EMPTY_TEXT;
  const { text, entities } = richTextToTextWithEntities(node);
  return { text, entities: (entities ?? []).map((raw) => toMessageEntityDto(new MessageEntity(raw, text))) };
}

function caption(node: tl.TypePageCaption | undefined): RichTextDto {
  if (node === undefined || node._ !== 'pageCaption') return EMPTY_TEXT;
  return join([richText(node.text), richText(node.credit)]);
}

const HEADING_LEVELS: Record<string, number> = {
  pageBlockHeading1: 1,
  pageBlockHeading2: 2,
  pageBlockHeading3: 3,
  pageBlockHeading4: 4,
  pageBlockHeading5: 5,
  pageBlockHeading6: 6,
};

function listItem(item: tl.TypePageListItem | tl.TypePageListOrderedItem): RichListItemDto {
  const checked = item.checkbox === true ? item.checked === true : null;
  if ('blocks' in item) return { text: blocksText(item.blocks), checked };
  return { text: richText(item.text), checked };
}

function tableCell(cell: tl.TypePageTableCell): RichTableCellDto {
  return { text: richText(cell.text), header: cell.header === true };
}

function toBlock(block: tl.TypePageBlock): RichBlockDto {
  const heading = HEADING_LEVELS[block._];
  if (heading !== undefined) return { kind: 'heading', level: heading, text: richText((block as { text?: tl.TypeRichText }).text) };
  switch (block._) {
    case 'pageBlockParagraph':
    case 'pageBlockTitle':
    case 'pageBlockSubtitle':
    case 'pageBlockHeader':
    case 'pageBlockSubheader':
    case 'pageBlockFooter':
    case 'pageBlockKicker':
    case 'pageBlockThinking': {
      return { kind: 'paragraph', text: richText(block.text) };
    }
    case 'pageBlockPreformatted': {
      return { kind: 'preformatted', text: richText(block.text), language: block.language };
    }
    case 'pageBlockDivider': {
      return { kind: 'divider' };
    }
    case 'pageBlockDetails': {
      return { kind: 'details', open: block.open === true, title: richText(block.title), blocks: block.blocks.map(toBlock) };
    }
    case 'pageBlockBlockquote': {
      return { kind: 'quote', text: richText(block.text), caption: richText(block.caption), collapsed: block.collapsed === true };
    }
    case 'pageBlockPullquote': {
      return { kind: 'quote', text: richText(block.text), caption: richText(block.caption), collapsed: false };
    }
    case 'pageBlockList': {
      return { kind: 'list', ordered: false, items: block.items.map(listItem) };
    }
    case 'pageBlockOrderedList': {
      return { kind: 'list', ordered: true, items: block.items.map(listItem) };
    }
    case 'pageBlockTable': {
      return { kind: 'table', rows: block.rows.map((row) => row.cells.map(tableCell)) };
    }
    case 'pageBlockPhoto': {
      return { kind: 'photo', photoId: asId(block.photoId), caption: caption(block.caption), spoiler: block.spoiler === true };
    }
    case 'pageBlockEmbed': {
      // `html` is bot-supplied markup and must never reach the page as HTML.
      return { kind: 'embed', url: typeof block.url === 'string' ? block.url : null, caption: caption(block.caption) };
    }
    default: {
      return { kind: 'unsupported', type: block._ };
    }
  }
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
    case 'quote': {
      return join([block.text, block.caption]);
    }
    case 'details': {
      return join([block.title, dtoBlocksText(block.blocks)]);
    }
    case 'photo':
    case 'embed': {
      return block.caption;
    }
    case 'table': {
      return join(block.rows.flat().map((cell) => cell.text));
    }
    case 'list': {
      return join(block.items.map((item) => item.text));
    }
    default: {
      return EMPTY_TEXT;
    }
  }
}

function dtoBlocksText(blocks: readonly RichBlockDto[]): RichTextDto {
  return join(blocks.map(dtoBlockText));
}

function blocksText(blocks: readonly tl.TypePageBlock[]): RichTextDto {
  return dtoBlocksText(blocks.map(toBlock));
}

export function toRichMessage(message: Message): RichMessageDto | null {
  const rich = message.richMessage;
  if (rich == null) return null;
  return { rtl: rich.isRtl ?? false, part: rich.isPart ?? false, blocks: rich.blocks.map(toBlock) };
}

/**
A chat-list preview for a rich post, which has no `message` field.
*/
export function richPreviewText(message: Message): string {
  const rich = message.richMessage;
  return rich == null ? '' : blocksText(rich.blocks).text;
}
