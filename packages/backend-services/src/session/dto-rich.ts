import type { Message, tl } from '@mtcute/core';
import { MessageEntity } from '@mtcute/core';
import { richTextToTextWithEntities } from '@mtcute/core/utils.js';
import type {
  MessageButtonDto,
  MessageEntityDto,
  RichBlockDto,
  RichListItemDto,
  RichMessageDto,
  RichTableCellDto,
  RichTextDto,
} from '../types';
import { toMessageEntityDto } from './dto-entity';
import { inlineButtonToDto } from './markup';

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

/**
One rich button row, in the inline keyboard's shape.

A row is one `pageBlockButtonRow`; its buttons keep Telegram's order, and an
unknown or empty button is dropped rather than drawn as a dead cell. A row with
nothing left is dropped entirely.
*/
function buttonRow(block: tl.RawPageBlockButtonRow): RichBlockDto | null {
  const row: MessageButtonDto[] = [];
  for (const button of block.buttons) {
    if (button._ !== 'pageButton') continue;
    const text = richText(button.text).text.trim();
    if (text.length === 0) continue;
    const dto = inlineButtonToDto(text, button.style, button.type);
    if (dto !== null) row.push(dto);
  }
  if (row.length === 0) return null;
  return { kind: 'buttons', markup: { rows: [row] }, align: rowAlign(block) };
}

function rowAlign(block: tl.RawPageBlockButtonRow): 'left' | 'center' | 'right' | null {
  if (block.alignCenter === true) return 'center';
  if (block.alignRight === true) return 'right';
  if (block.alignLeft === true) return 'left';
  return null;
}

/**
Maps a block, or null when the block draws nothing of its own.

`pageBlockAnchor` is a named jump target with no content, and a button row whose
buttons were all dropped is empty: neither earns a card.
*/
function toBlock(wrapped: tl.TypePageBlock): RichBlockDto | null {
  const block = unwrapCover(wrapped);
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
      return { kind: 'details', open: block.open === true, title: richText(block.title), blocks: toBlocks(block.blocks) };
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
    case 'pageBlockButtonRow': {
      return buttonRow(block);
    }
    case 'pageBlockAnchor': {
      return null;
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

function toBlocks(blocks: readonly tl.TypePageBlock[]): RichBlockDto[] {
  const mapped: RichBlockDto[] = [];
  for (const block of blocks) {
    const dto = toBlock(block);
    if (dto !== null) mapped.push(dto);
  }
  return mapped;
}

/**
Strips a cover down to the block it wraps.

Telegram's `pageBlockCover` is a wrapper: the post's hero image (or other block)
is its only child. Unwrapping keeps that block's own layout and drops no
content. A loop rather than a recursive `toBlock`, since covers can nest.
*/
function unwrapCover(block: tl.TypePageBlock): tl.TypePageBlock {
  let current = block;
  while (current._ === 'pageBlockCover') current = current.cover;
  return current;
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
      // A divider, a button row and an unknown block carry no prose, so a
      // preview never shows them.
      return EMPTY_TEXT;
    }
  }
}

function dtoBlocksText(blocks: readonly RichBlockDto[]): RichTextDto {
  return join(blocks.map(dtoBlockText));
}

function blocksText(blocks: readonly tl.TypePageBlock[]): RichTextDto {
  return dtoBlocksText(toBlocks(blocks));
}

export function toRichMessage(message: Message): RichMessageDto | null {
  const rich = message.richMessage;
  if (rich == null) return null;
  return { rtl: rich.isRtl ?? false, part: rich.isPart ?? false, blocks: toBlocks(rich.blocks) };
}

/**
A chat-list preview for a rich post, which has no `message` field.
*/
export function richPreviewText(message: Message): string {
  const rich = message.richMessage;
  return rich == null ? '' : blocksText(rich.blocks).text;
}
