/**
Telegram rich messages: a message whose content lives in `richMessage.blocks`
instead of `text` or `media` (mtcute says the three are mutually exclusive).

Each block keeps its layout, but its inline rich text is flattened to the
bridge's text/entities shape. That reuses the SPA's existing message renderer
and keeps the contract small: a new Telegram rich-text node needs no new DTO.
The HTML inside `pageBlockEmbed` is deliberately dropped — bot markup must
never be injected into the page; only the URL crosses the bridge.

A button row reuses the inline-keyboard button DTO (`MessageButtonDto`), so a
press behaves exactly as it does under a message's own keyboard. A cover block
is unwrapped by the engine into the block it wraps, so the contract never
carries a wrapper with nothing of its own to draw.

Media blocks (`video`, `audio`, `document`) name their file by the decimal
document id the engine resolved inside the rich message, never by a file
reference: `/user/file?documentId=…` streams it, exactly as `photoId` does
for `photo`. Ids are decimal strings because a 64-bit `Long` has no JSON
representation. Every field the engine cannot name is `null`, so an older
bridge (or a cached message from one) still renders.
*/

import type { MessageEntityDto, MessageMarkupDto, PeerId } from './types';

export interface RichTextDto {
  text: string;
  entities: MessageEntityDto[];
}

export interface RichListItemDto {
  text: RichTextDto;
  /**
  Checkbox state from a rich list item: `true`/`false` checked, `null` plain.
  */
  checked: boolean | null;
}

export interface RichTableCellDto {
  text: RichTextDto;
  header: boolean;
  /**
  Cells spanned by this one, at least 1. The SPA renders them as
  `colspan`/`rowspan` so a merged header row keeps its shape.
  */
  colspan: number;
  rowspan: number;
  /**
  Telegram's requested cell alignment; `null` when the cell asked for none.
  */
  align: 'left' | 'center' | 'right' | null;
}

/**
What a `paragraph` block was in Telegram's vocabulary. The variants the SPA
draws differently are named here; an absent variant is an ordinary paragraph,
which is what older bridges send for every one of them.
*/
export type RichParagraphVariant = 'title' | 'subtitle' | 'header' | 'subheader' | 'footer' | 'kicker' | 'thinking';

/**
File facts the engine read from the rich message's own document/photo lists,
when it could name them. Every field is nullable: an id Telegram carried but
did not resolve still renders, just without the facts.
*/
export interface RichMediaFactsDto {
  fileName: string | null;
  mime: string | null;
  size: number | null;
  width: number | null;
  height: number | null;
  duration: number | null;
}

export interface RichRelatedArticleDto {
  url: string;
  title: string | null;
  description: string | null;
  author: string | null;
  /**
  Unix milliseconds, or null when Telegram sent no date.
  */
  publishedDate: number | null;
}

export type RichBlockDto =
  | { kind: 'heading'; level: number; text: RichTextDto }
  | { kind: 'paragraph'; text: RichTextDto; variant?: RichParagraphVariant }
  | { kind: 'preformatted'; text: RichTextDto; language: string | null }
  | { kind: 'divider' }
  | { kind: 'details'; open: boolean; title: RichTextDto; blocks: RichBlockDto[] }
  | { kind: 'quote'; text: RichTextDto; caption: RichTextDto; collapsed: boolean }
  | { kind: 'pullquote'; text: RichTextDto; caption: RichTextDto }
  | { kind: 'quote_blocks'; blocks: RichBlockDto[]; caption: RichTextDto; collapsed: boolean }
  | { kind: 'list'; ordered: boolean; items: RichListItemDto[]; start?: number; reversed?: boolean }
  | {
      kind: 'table';
      title: RichTextDto;
      bordered: boolean;
      striped: boolean;
      compact: boolean;
      rows: RichTableCellDto[][];
    }
  | ({ kind: 'photo'; photoId: string | null; caption: RichTextDto; spoiler: boolean; url: string | null } & Partial<RichMediaFactsDto>)
  | ({
      kind: 'video';
      documentId: string | null;
      caption: RichTextDto;
      autoplay: boolean;
      loop: boolean;
      spoiler: boolean;
    } & Partial<RichMediaFactsDto>)
  | ({ kind: 'audio'; documentId: string | null; caption: RichTextDto } & Partial<RichMediaFactsDto>)
  | ({ kind: 'document'; documentId: string | null; caption: RichTextDto } & Partial<RichMediaFactsDto>)
  | { kind: 'collage'; items: RichBlockDto[]; caption: RichTextDto }
  | { kind: 'slideshow'; items: RichBlockDto[]; caption: RichTextDto }
  | {
      kind: 'embed';
      url: string | null;
      caption: RichTextDto;
      posterPhotoId: string | null;
      width: number | null;
      height: number | null;
      fullWidth: boolean;
    }
  | { kind: 'embed_post'; url: string; author: string; date: number; blocks: RichBlockDto[]; caption: RichTextDto }
  | {
      kind: 'buttons';
      /**
      The row's buttons, in Telegram's shape, so the SPA can hand the block to
      the same renderer an inline keyboard uses.
      */
      markup: MessageMarkupDto;
      /**
      Telegram's row alignment; `null` when the row did not ask for one.
      */
      align: 'left' | 'center' | 'right' | null;
    }
  | { kind: 'math'; source: string }
  | { kind: 'author_date'; author: RichTextDto; publishedDate: number }
  | { kind: 'channel'; channelId: PeerId | null; title: string | null; username: string | null }
  | { kind: 'related_articles'; title: RichTextDto; articles: RichRelatedArticleDto[] }
  | { kind: 'map'; latitude: number | null; longitude: number | null; zoom: number | null; caption: RichTextDto }
  | { kind: 'unsupported'; type: string };

export interface RichMessageDto {
  rtl: boolean;
  part: boolean;
  blocks: RichBlockDto[];
}
