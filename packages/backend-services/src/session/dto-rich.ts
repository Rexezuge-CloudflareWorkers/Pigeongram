import type { Message, tl } from '@mtcute/core';
import { getMarkedPeerId } from '@mtcute/core';
import type {
  MessageButtonDto,
  RichBlockDto,
  RichListItemDto,
  RichMessageDto,
  RichParagraphVariant,
  RichTableCellDto,
  RichTextDto,
} from '../types';
import { idText } from './dto-id';
import { inlineButtonToDto } from './markup';
import { mediaFacts, numberOrNull } from './dto-rich-media';
import { dtoBlocksText, richTextOfBlocks } from './dto-rich-preview';
import { caption, richText } from './dto-rich-text';

/**
Maps Telegram rich messages onto the bridge's DTO. A rich post carries its
content in `richMessage.blocks` — mutually exclusive with `text` and `media` —
so without this mapping it reaches the SPA as an empty bubble.

Rich-text nodes are flattened into the same text/entities shape ordinary
messages use, which keeps the contract and the SPA renderer small: a new inline
node needs no new DTO. Block-level layout (heading, details, photo, table) is
kept so the SPA can draw the post as Telegram does.

Inline flattening lives in `dto-rich-text.ts`, preview flattening of the
mapped blocks in `dto-rich-preview.ts`, and media-fact enrichment in
`dto-rich-media.ts`; this module owns the block mapping itself.
*/

const HEADING_LEVELS: Record<string, number> = {
  pageBlockHeading1: 1,
  pageBlockHeading2: 2,
  pageBlockHeading3: 3,
  pageBlockHeading4: 4,
  pageBlockHeading5: 5,
  pageBlockHeading6: 6,
};

const PARAGRAPH_VARIANTS: Record<string, RichParagraphVariant> = {
  pageBlockTitle: 'title',
  pageBlockSubtitle: 'subtitle',
  pageBlockHeader: 'header',
  pageBlockSubheader: 'subheader',
  pageBlockFooter: 'footer',
  pageBlockKicker: 'kicker',
  pageBlockThinking: 'thinking',
};

function listItem(item: tl.TypePageListItem | tl.TypePageListOrderedItem): RichListItemDto {
  const checked = item.checkbox === true ? item.checked === true : null;
  if ('blocks' in item) return { text: blocksText(item.blocks), checked };
  return { text: richText(item.text), checked };
}

function spanOf(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 1 ? Math.trunc(value) : 1;
}

function tableCell(cell: tl.TypePageTableCell): RichTableCellDto {
  return {
    text: richText(cell.text),
    header: cell.header === true,
    colspan: spanOf(cell.colspan),
    rowspan: spanOf(cell.rowspan),
    align: cell.alignCenter === true ? 'center' : cell.alignRight === true ? 'right' : null,
  };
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

function channelBlock(block: tl.RawPageBlockChannel): RichBlockDto {
  const chat = block.channel as unknown as Record<string, unknown>;
  const text = (value: unknown): string | null => (typeof value === 'string' && value.length > 0 ? value : null);
  const first = text(chat.firstName);
  const last = text(chat.lastName);
  const title = text(chat.title) ?? (first === null && last === null ? null : [first, last].filter((part) => part !== null).join(' '));
  const rawId = chat.id;
  let channelId: number | null = null;
  try {
    switch (chat._) {
      case 'channel': {
        channelId = getMarkedPeerId({ _: 'peerChannel', channelId: rawId as never });
        break;
      }
      case 'user': {
        channelId = getMarkedPeerId({ _: 'peerUser', userId: rawId as never });
        break;
      }
      case 'chat': {
        channelId = getMarkedPeerId({ _: 'peerChat', chatId: rawId as never });
        break;
      }
      default: {
        break;
      }
    }
  } catch {
    channelId = null;
  }
  return { kind: 'channel', channelId, title, username: text(chat.username) };
}

/**
Maps a block, or null when the block draws nothing of its own.

`pageBlockAnchor` is a named jump target with no content, and a button row whose
buttons were all dropped is empty: neither earns a card.
*/
function toBlock(wrapped: tl.TypePageBlock, message: Message | null = null): RichBlockDto | null {
  const block = unwrapCover(wrapped);
  const heading = HEADING_LEVELS[block._];
  if (heading !== undefined) return { kind: 'heading', level: heading, text: richText((block as { text?: tl.TypeRichText }).text) };
  switch (block._) {
    case 'pageBlockParagraph': {
      return { kind: 'paragraph', text: richText(block.text) };
    }
    case 'pageBlockTitle':
    case 'pageBlockSubtitle':
    case 'pageBlockHeader':
    case 'pageBlockSubheader':
    case 'pageBlockFooter':
    case 'pageBlockKicker':
    case 'pageBlockThinking': {
      const variant = PARAGRAPH_VARIANTS[block._];
      return { kind: 'paragraph', text: richText(block.text), ...(variant !== undefined && { variant }) };
    }
    case 'pageBlockPreformatted': {
      return { kind: 'preformatted', text: richText(block.text), language: block.language };
    }
    case 'pageBlockDivider': {
      return { kind: 'divider' };
    }
    case 'pageBlockDetails': {
      return { kind: 'details', open: block.open === true, title: richText(block.title), blocks: toBlocks(block.blocks, message) };
    }
    case 'pageBlockBlockquote': {
      return { kind: 'quote', text: richText(block.text), caption: richText(block.caption), collapsed: block.collapsed === true };
    }
    case 'pageBlockPullquote': {
      return { kind: 'pullquote', text: richText(block.text), caption: richText(block.caption) };
    }
    case 'pageBlockBlockquoteBlocks': {
      return {
        kind: 'quote_blocks',
        blocks: toBlocks(block.blocks, message),
        caption: richText(block.caption),
        collapsed: block.collapsed === true,
      };
    }
    case 'pageBlockList': {
      return { kind: 'list', ordered: false, items: block.items.map(listItem) };
    }
    case 'pageBlockOrderedList': {
      return {
        kind: 'list',
        ordered: true,
        items: block.items.map(listItem),
        ...(typeof block.start === 'number' && { start: block.start }),
        ...(block.reversed === true && { reversed: true }),
      };
    }
    case 'pageBlockTable': {
      return {
        kind: 'table',
        title: richText(block.title),
        bordered: block.bordered === true,
        striped: block.striped === true,
        compact: block.compact === true,
        rows: block.rows.map((row) => row.cells.map(tableCell)),
      };
    }
    case 'pageBlockPhoto': {
      const photoId = idText(block.photoId);
      return {
        kind: 'photo',
        photoId,
        caption: caption(block.caption),
        spoiler: block.spoiler === true,
        url: typeof block.url === 'string' && block.url.length > 0 ? block.url : null,
        ...mediaFacts(message, block.photoId, photoId, 'photos'),
      };
    }
    case 'pageBlockVideo': {
      const documentId = idText(block.videoId);
      return {
        kind: 'video',
        documentId,
        caption: caption(block.caption),
        autoplay: block.autoplay === true,
        loop: block.loop === true,
        spoiler: block.spoiler === true,
        ...mediaFacts(message, block.videoId, documentId, 'documents'),
      };
    }
    case 'pageBlockAudio': {
      const documentId = idText(block.audioId);
      return { kind: 'audio', documentId, caption: caption(block.caption), ...mediaFacts(message, block.audioId, documentId, 'documents') };
    }
    case 'pageBlockDocument': {
      const documentId = idText(block.documentId);
      return {
        kind: 'document',
        documentId,
        caption: caption(block.caption),
        ...mediaFacts(message, block.documentId, documentId, 'documents'),
      };
    }
    case 'pageBlockCollage': {
      return { kind: 'collage', items: toBlocks(block.items, message), caption: caption(block.caption) };
    }
    case 'pageBlockSlideshow': {
      return { kind: 'slideshow', items: toBlocks(block.items, message), caption: caption(block.caption) };
    }
    case 'pageBlockButtonRow': {
      return buttonRow(block);
    }
    case 'pageBlockAnchor': {
      return null;
    }
    case 'pageBlockEmbed': {
      // `html` is bot-supplied markup and must never reach the page as HTML.
      return {
        kind: 'embed',
        url: typeof block.url === 'string' ? block.url : null,
        caption: caption(block.caption),
        posterPhotoId: idText(block.posterPhotoId),
        width: numberOrNull(block.w),
        height: numberOrNull(block.h),
        fullWidth: block.fullWidth === true,
      };
    }
    case 'pageBlockEmbedPost': {
      return {
        kind: 'embed_post',
        url: typeof block.url === 'string' ? block.url : '',
        author: typeof block.author === 'string' ? block.author : '',
        date: typeof block.date === 'number' ? block.date * 1000 : 0,
        blocks: toBlocks(block.blocks, message),
        caption: caption(block.caption),
      };
    }
    case 'pageBlockAuthorDate': {
      return {
        kind: 'author_date',
        author: richText(block.author),
        publishedDate: typeof block.publishedDate === 'number' ? block.publishedDate * 1000 : 0,
      };
    }
    case 'pageBlockChannel': {
      return channelBlock(block);
    }
    case 'pageBlockRelatedArticles': {
      return {
        kind: 'related_articles',
        title: richText(block.title),
        articles: block.articles.map((article) => ({
          url: typeof article.url === 'string' ? article.url : '',
          title: typeof article.title === 'string' ? article.title : null,
          description: typeof article.description === 'string' ? article.description : null,
          author: typeof article.author === 'string' ? article.author : null,
          publishedDate: typeof article.publishedDate === 'number' ? article.publishedDate * 1000 : null,
        })),
      };
    }
    case 'pageBlockMap': {
      const geo = block.geo as { _?: string; lat?: unknown; long?: unknown } | undefined;
      const located = geo?._ === 'geoPoint';
      return {
        kind: 'map',
        latitude: located ? numberOrNull(geo?.lat) : null,
        longitude: located ? numberOrNull(geo?.long) : null,
        zoom: numberOrNull(block.zoom),
        caption: caption(block.caption),
      };
    }
    case 'pageBlockMath': {
      return { kind: 'math', source: typeof block.source === 'string' ? block.source : '' };
    }
    default: {
      return { kind: 'unsupported', type: block._ };
    }
  }
}

function toBlocks(blocks: readonly tl.TypePageBlock[], message: Message | null = null): RichBlockDto[] {
  const mapped: RichBlockDto[] = [];
  for (const block of blocks) {
    const dto = toBlock(block, message);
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

function blocksText(blocks: readonly tl.TypePageBlock[]): RichTextDto {
  return dtoBlocksText(toBlocks(blocks));
}

export function toRichMessage(message: Message): RichMessageDto | null {
  const rich = message.richMessage;
  if (rich == null) return null;
  return { rtl: rich.isRtl ?? false, part: rich.isPart ?? false, blocks: toBlocks(rich.blocks, message) };
}

/**
A chat-list preview for a rich post, which has no `message` field.
*/
export function richPreviewText(message: Message): string {
  const rich = message.richMessage;
  return rich == null ? '' : richTextOfBlocks(toBlocks(rich.blocks)).text;
}
