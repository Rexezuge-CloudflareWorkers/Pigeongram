import type { tl } from '@mtcute/core';
import { MessageEntity } from '@mtcute/core';
import { richTextToTextWithEntities } from '@mtcute/core/utils.js';
import type { MessageEntityDto, RichTextDto } from '../types';
import { toMessageEntityDto } from './dto-entity';
import { idText } from './dto-id';

/**
The inline half of the rich-message mapper: Telegram rich-text nodes flattened
onto the bridge's text/entities shape.

Standard nodes delegate to mtcute's walker (which maps them onto ordinary
message entities); the nodes it drops — inline images, subscript/superscript/
marked spans and diffs — are handled here so no content silently vanishes.
Block layout lives in `dto-rich.ts`; preview flattening of mapped blocks
lives in `dto-rich-preview.ts`.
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

export function richText(node: tl.TypeRichText | undefined): RichTextDto {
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

export function caption(node: tl.TypePageCaption | undefined): RichTextDto {
  if (node === undefined || node._ !== 'pageCaption') return EMPTY_TEXT;
  return join([richText(node.text), richText(node.credit)]);
}

/**
Removes inline-image placeholders from flattened text, dropping their spans
and rebasing the rest. Previews (chat list, reply quotes, push snippets)
read text from here, never the placeholder glyph.
*/
export function stripImagePlaceholders(flat: RichTextDto): RichTextDto {
  if (!flat.text.includes(IMAGE_PLACEHOLDER)) return flat;
  const entities: MessageEntityDto[] = [];
  for (const entity of flat.entities) {
    if (entity.kind === 'image') continue;
    const before = flat.text.slice(0, entity.offset).split(IMAGE_PLACEHOLDER).join('').length;
    entities.push({ ...entity, offset: before });
  }
  return { text: flat.text.split(IMAGE_PLACEHOLDER).join(''), entities };
}
