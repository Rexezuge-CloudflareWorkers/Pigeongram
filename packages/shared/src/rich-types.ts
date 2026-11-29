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
*/

import type { MessageEntityDto, MessageMarkupDto } from './types';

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
}

export type RichBlockDto =
  | { kind: 'heading'; level: number; text: RichTextDto }
  | { kind: 'paragraph'; text: RichTextDto }
  | { kind: 'preformatted'; text: RichTextDto; language: string | null }
  | { kind: 'divider' }
  | { kind: 'details'; open: boolean; title: RichTextDto; blocks: RichBlockDto[] }
  | { kind: 'quote'; text: RichTextDto; caption: RichTextDto; collapsed: boolean }
  | { kind: 'list'; ordered: boolean; items: RichListItemDto[] }
  | { kind: 'table'; rows: RichTableCellDto[][] }
  | { kind: 'photo'; photoId: string | null; caption: RichTextDto; spoiler: boolean }
  | { kind: 'embed'; url: string | null; caption: RichTextDto }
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
  | { kind: 'unsupported'; type: string };

export interface RichMessageDto {
  rtl: boolean;
  part: boolean;
  blocks: RichBlockDto[];
}
