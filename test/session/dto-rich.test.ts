import type { Message } from '@mtcute/core';
import { describe, expect, it } from 'vitest';
import { richPreviewText, toRichMessage } from '../../packages/backend-services/src/session/dto-rich';

/**
Every rich block variant the bridge can name, plus the shapes that fall back.
These live beside `dto.test.ts` because they exercise the mapper's own
branches, not the surrounding message DTO.
*/

type Rich = {
  isRtl?: boolean;
  isPart?: boolean;
  blocks: unknown[];
  photos?: unknown[];
  documents?: unknown[];
};

function message(rich: Rich | null | undefined): Message {
  return { richMessage: rich } as unknown as Message;
}

const plain = (text: string) => ({ _: 'textPlain', text });
const caption = (text: string) => ({ _: 'pageCaption', text: plain(text), credit: { _: 'textEmpty' } });

function allBlocks(): unknown[] {
  const ids = [7, '8', 9n, undefined, null, true, { toString: () => '10' }];
  return [
    { _: 'pageBlockHeading1', text: plain('One') },
    { _: 'pageBlockHeading2', text: plain('Two') },
    { _: 'pageBlockHeading3', text: plain('Three') },
    { _: 'pageBlockHeading4', text: plain('Four') },
    { _: 'pageBlockHeading5', text: plain('Five') },
    { _: 'pageBlockHeading6', text: plain('Six') },
    { _: 'pageBlockTitle', text: plain('Title') },
    { _: 'pageBlockSubtitle', text: plain('Subtitle') },
    { _: 'pageBlockHeader', text: plain('Header') },
    { _: 'pageBlockSubheader', text: plain('Subheader') },
    { _: 'pageBlockFooter', text: plain('Footer') },
    { _: 'pageBlockKicker', text: plain('Kicker') },
    { _: 'pageBlockThinking', text: plain('Thinking') },
    { _: 'pageBlockPreformatted', text: plain('Code'), language: 'ts' },
    { _: 'pageBlockDivider' },
    {
      _: 'pageBlockDetails',
      open: true,
      title: plain('More'),
      blocks: [{ _: 'pageBlockParagraph', text: plain('Nested') }],
    },
    {
      _: 'pageBlockBlockquote',
      text: plain('Quoted'),
      caption: plain('By author'),
      collapsed: true,
    },
    { _: 'pageBlockPullquote', text: plain('Pulled'), caption: plain('Credit') },
    {
      _: 'pageBlockList',
      items: [
        { _: 'pageListItemText', text: plain('Done'), checkbox: true, checked: true },
        { _: 'pageListItemText', text: plain('Todo'), checkbox: true, checked: false },
      ],
    },
    {
      _: 'pageBlockOrderedList',
      items: [
        { _: 'pageListOrderedItemText', text: plain('First'), checkbox: false },
        {
          _: 'pageListOrderedItemBlocks',
          blocks: [{ _: 'pageBlockParagraph', text: plain('Second') }],
          checkbox: false,
        },
      ],
    },
    {
      _: 'pageBlockTable',
      rows: [
        {
          cells: [
            { _: 'pageTableCell', text: plain('Head'), header: true },
            { _: 'pageTableCell', text: plain('Cell'), header: false },
          ],
        },
      ],
    },
    ...ids.map((photoId) => ({ _: 'pageBlockPhoto', photoId, spoiler: true, caption: caption('Photo') })),
    { _: 'pageBlockEmbed', url: 'https://example.com', caption: caption('Embed') },
    { _: 'pageBlockEmbed', caption: { _: 'textPlain', text: 'No url' } },
    { _: 'pageBlockPhoto', caption: undefined },
    { _: 'pageBlockParagraph', text: undefined },
    { _: 'pageBlockTomorrow' },
  ];
}

describe('dto-rich', () => {
  it('names every supported block and falls back for the rest', () => {
    const rich = toRichMessage(message({ blocks: allBlocks() }));
    expect(rich?.rtl).toBe(false);
    expect(rich?.part).toBe(false);
    const kinds = rich?.blocks.map((block) => block.kind);
    expect(kinds).toEqual([
      ...Array.from({ length: 6 }, () => 'heading'),
      'paragraph',
      'paragraph',
      'paragraph',
      'paragraph',
      'paragraph',
      'paragraph',
      'paragraph',
      'preformatted',
      'divider',
      'details',
      'quote',
      'quote',
      'list',
      'list',
      'table',
      'photo',
      'photo',
      'photo',
      'photo',
      'photo',
      'photo',
      'photo',
      'embed',
      'embed',
      'photo',
      'paragraph',
      'unsupported',
    ]);
  });

  it('converts ids, flags and captions defensively', () => {
    const rich = toRichMessage(message({ blocks: allBlocks() }));
    const blocks = rich?.blocks as unknown as Array<Record<string, unknown>>;
    expect(blocks.slice(21, 28).map((block) => block.photoId)).toEqual(['7', '8', '9', null, null, null, '10']);
    expect(blocks[15]).toMatchObject({ open: true, title: { text: 'More' } });
    expect(blocks[16]).toMatchObject({ collapsed: true, caption: { text: 'By author' } });
    expect(blocks[17]).toMatchObject({ collapsed: false });
    expect(blocks[18]).toMatchObject({
      items: [
        { checked: true, text: { text: 'Done' } },
        { checked: false, text: { text: 'Todo' } },
      ],
    });
    expect((blocks[20].rows as unknown[])[0]).toMatchObject([{ header: true }, { header: false }]);
    expect(blocks[28]).toMatchObject({ url: 'https://example.com', caption: { text: 'Embed' } });
    expect(blocks[29]).toMatchObject({ url: null, caption: { text: '' } });
    expect(blocks[30]).toMatchObject({ photoId: null, caption: { text: '' } });
    expect(blocks[32]).toMatchObject({ type: 'pageBlockTomorrow' });
  });

  it('defaults absent flags and returns no rich message when none is present', () => {
    const rich = toRichMessage(message({ blocks: [] }));
    expect(rich).toMatchObject({ rtl: false, part: false, blocks: [] });
    expect(toRichMessage(message(null))).toBeNull();
    expect(toRichMessage(message(undefined))).toBeNull();
    expect(richPreviewText(message(null))).toBe('');
  });

  it('flattens the text of every nested block for previews', () => {
    const preview = richPreviewText(message({ blocks: allBlocks() }));
    for (const text of ['One', 'Nested', 'Quoted', 'Second', 'Head', 'Photo', 'Embed', 'By author']) {
      expect(preview).toContain(text);
    }
  });

  it('maps a rich button row onto the inline keyboard shape', () => {
    const rich = toRichMessage(
      message({
        blocks: [
          {
            _: 'pageBlockButtonRow',
            alignCenter: true,
            buttons: [
              { _: 'pageButton', text: plain('Open'), type: { _: 'inlineButtonTypeUrl', url: 'https://t.me/bob' } },
              { _: 'pageButton', text: plain('Press'), type: { _: 'inlineButtonTypeCallback', data: new Uint8Array([1, 2, 3]) } },
              { _: 'pageButton', text: plain('Copy'), type: { _: 'inlineButtonTypeCopy', copyText: '' } },
              { _: 'pageButton', text: plain(' '.repeat(3)), type: { _: 'inlineButtonTypeUrl', url: 'https://example.com' } },
              {
                _: 'pageButton',
                text: plain('More'),
                type: { _: 'inlineButtonTypeDisabled' },
                style: { _: 'richButtonStyle', link: true },
              },
            ],
          },
        ],
      }),
    );
    expect(rich?.blocks).toEqual([
      {
        kind: 'buttons',
        align: 'center',
        markup: {
          rows: [
            [
              { text: 'Open', style: null, kind: 'url', url: 'https://t.me/bob' },
              { text: 'Press', style: null, kind: 'callback', data: 'AQID', requiresPassword: false },
              { text: 'Copy', style: null, kind: 'copy', copyText: 'Copy' },
              { text: 'More', style: null, link: true, kind: 'disabled' },
            ],
          ],
        },
      },
    ]);
  });

  it('unwraps a cover and drops blocks that draw nothing', () => {
    const rich = toRichMessage(
      message({
        blocks: [
          { _: 'pageBlockCover', cover: { _: 'pageBlockPhoto', photoId: 5, caption: caption('Hero') } },
          { _: 'pageBlockAnchor', name: 'intro' },
          { _: 'pageBlockButtonRow', buttons: [] },
          { _: 'pageBlockParagraph', text: plain('After') },
        ],
      }),
    );
    expect(rich?.blocks.map((block) => block.kind)).toEqual(['photo', 'paragraph']);
  });

  it('keeps button labels out of the chat-list preview', () => {
    const preview = richPreviewText(
      message({
        blocks: [
          { _: 'pageBlockParagraph', text: plain('Body') },
          {
            _: 'pageBlockButtonRow',
            buttons: [{ _: 'pageButton', text: plain('Open'), type: { _: 'inlineButtonTypeUrl', url: 'https://example.com' } }],
          },
        ],
      }),
    );
    expect(preview).toBe('Body');
  });
});
