import type { Message, tl } from '@mtcute/core';
import { getMarkedPeerId, MessageEntity } from '@mtcute/core';
import { richTextToTextWithEntities } from '@mtcute/core/utils.js';
import type {
  MessageButtonDto,
  MessageEntityDto,
  RichBlockDto,
  RichListItemDto,
  RichMediaFactsDto,
  RichMessageDto,
  RichParagraphVariant,
  RichTableCellDto,
  RichTextDto,
} from '../types';
import { toMessageEntityDto } from './dto-entity';
import { idText } from './dto-id';
import { inlineButtonToDto } from './markup';

/**
Maps Telegram rich messages onto the bridge's DTO. A rich post carries its
content in `richMessage.blocks` — mutually exclusive with `text` and `media` —
so without this mapping it reaches the SPA as an empty bubble.

Rich-text nodes are flattened into the same text/entities shape ordinary
messages use, which keeps the contract and the SPA renderer small: a new inline
node needs no new DTO. Block-level layout (heading, details, photo, table) is
kept so the SPA can draw the post as Telegram does.

Inline flattening delegates the standard nodes to mtcute's walker (which maps
them onto ordinary message entities) and handles the nodes it drops — inline
images, subscript/superscript/marked spans and diffs — itself, so no content
silently vanishes.
*/

const EMPTY_TEXT: RichTextDto = { text: '', entities: [] };

/**
The placeholder an inline image occupies in the flattened text. It keeps the
image entity's span inside the text (a zero-length span would be clamped
away), and preview flatteners strip it back out.
*/
const IMAGE_PLACEHOLDER = '￼';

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

function wrapWhole(inner: RichTextDto, kind: MessageEntityDto['kind']): RichTextDto {
  if (inner.text.length === 0) return inner;
  return { text: inner.text, entities: [...inner.entities, { offset: 0, length: inner.text.length, kind }] };
}

function richText(node: tl.TypeRichText | undefined): RichTextDto {
  if (node === undefined || node._ === 'textEmpty') return EMPTY_TEXT;
  switch (node._) {
    case 'textConcat': {
      // Contiguous parts, unlike `join`'s newline-separated blocks: recurse
      // per part so the special nodes below are seen wherever they nest.
      let text = '';
      const entities: MessageEntityDto[] = [];
      for (const part of node.texts) {
        const piece = richText(part);
        const base = text.length;
        text += piece.text;
        for (const entity of piece.entities) entities.push({ ...entity, offset: entity.offset + base });
      }
      return { text, entities };
    }
    case 'textSubscript': {
      return wrapWhole(richText(node.text), 'subscript');
    }
    case 'textSuperscript': {
      return wrapWhole(richText(node.text), 'superscript');
    }
    case 'textMarked': {
      return wrapWhole(richText(node.text), 'marked');
    }
    case 'textDiff': {
      // The new text is what shows; the old text stays on Telegram's side.
      return wrapWhole(richText(node.text), 'diff_insert');
    }
    case 'textImage': {
      const documentId = idText(node.documentId);
      const entity: MessageEntityDto = {
        offset: 0,
        length: IMAGE_PLACEHOLDER.length,
        kind: 'image',
        ...(documentId !== null && { documentId }),
        ...(typeof node.w === 'number' && node.w > 0 && { width: node.w }),
        ...(typeof node.h === 'number' && node.h > 0 && { height: node.h }),
      };
      return { text: IMAGE_PLACEHOLDER, entities: [entity] };
    }
    case 'textAnchor':
    case 'textButton': {
      // An anchor keeps its text and drops its name, exactly as a block-level
      // anchor is dropped; an inline button keeps its label, while the press
      // itself belongs to block-level button rows, which carry their own DTO.
      // eslint-disable-next-line unicorn/no-useless-recursion -- the passthrough is the mapping: this node's whole content is its inner text
      return richText(node.text);
    }
    default: {
      const { text, entities } = richTextToTextWithEntities(node);
      return { text, entities: (entities ?? []).map((raw) => toMessageEntityDto(new MessageEntity(raw, text))) };
    }
  }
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

function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
Looks a file up in one of the rich message's own id maps (photos/documents).
Both are `LongMap`s keyed by the raw `Long` the block carries; the values
fallback covers a map-like shape without a compatible `get`.
*/
function lookupById(map: unknown, rawId: unknown, id: string | null): unknown {
  if (id === null || map === null || map === undefined) return null;
  const candidate = map as { get?: (key: never) => unknown; values?: () => Iterable<unknown> };
  if (typeof candidate.get === 'function') {
    try {
      const found = candidate.get(rawId as never);
      if (found !== undefined && found !== null) return found;
    } catch {
      // Fall through to the scan.
    }
  }
  if (typeof candidate.values === 'function') {
    try {
      for (const value of candidate.values()) {
        const record = value as { id?: unknown; raw?: { id?: unknown } } | null;
        const valueId = record?.id ?? record?.raw?.id;
        if (valueId !== undefined && valueId !== null && idText(valueId) === id) return value;
      }
    } catch {
      // A map that cannot be scanned names no facts.
    }
  }
  return null;
}

function factsOf(value: unknown): Partial<RichMediaFactsDto> {
  if (value === null || typeof value !== 'object') return {};
  const record = value as Record<string, unknown>;
  const width = numberOrNull(record.width);
  const height = numberOrNull(record.height);
  const duration = numberOrNull(record.duration);
  const size = numberOrNull(record.fileSize);
  const fileName = typeof record.fileName === 'string' ? record.fileName : null;
  const mime = typeof record.mimeType === 'string' ? record.mimeType : null;
  return {
    ...(fileName !== null && { fileName }),
    ...(mime !== null && { mime }),
    ...(size !== null && { size }),
    ...(width !== null && { width }),
    ...(height !== null && { height }),
    ...(duration !== null && { duration }),
  };
}

/**
The file facts for one media block, read from the rich message the block rode
in on. A block whose file the message did not carry names no facts.
*/
function mediaFacts(
  message: Message | null,
  rawId: unknown,
  id: string | null,
  source: 'photos' | 'documents',
): Partial<RichMediaFactsDto> {
  try {
    const rich = message?.richMessage as { photos?: unknown; documents?: unknown } | null | undefined;
    if (rich === null || rich === undefined) return {};
    // The maps are lazy getters over the raw lists: a photo with no sizes (or
    // a document mtcute cannot parse) throws here, and facts are enrichment,
    // never worth losing the whole message over.
    return factsOf(lookupById(source === 'photos' ? rich.photos : rich.documents, rawId, id));
  } catch {
    return {};
  }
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

function dtoBlocksText(blocks: readonly RichBlockDto[]): RichTextDto {
  return join(blocks.map(dtoBlockText));
}

function blocksText(blocks: readonly tl.TypePageBlock[]): RichTextDto {
  return dtoBlocksText(toBlocks(blocks));
}

/**
The flattened text of already-mapped blocks, with inline-image placeholders
removed and the remaining spans rebased. Previews (chat list, reply quotes,
push snippets) read text from here, never the placeholder glyph.
*/
export function richTextOfBlocks(blocks: readonly RichBlockDto[]): RichTextDto {
  const flat = dtoBlocksText(blocks);
  if (!flat.text.includes(IMAGE_PLACEHOLDER)) return flat;
  let text = '';
  const entities: MessageEntityDto[] = [];
  for (const entity of flat.entities) {
    if (entity.kind === 'image') continue;
    const before = flat.text.slice(0, entity.offset).split(IMAGE_PLACEHOLDER).join('').length;
    entities.push({ ...entity, offset: before });
  }
  text = flat.text.split(IMAGE_PLACEHOLDER).join('');
  return { text, entities };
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
