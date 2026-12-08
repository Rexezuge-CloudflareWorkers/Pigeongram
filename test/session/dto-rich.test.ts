import type { Message } from '@mtcute/core';
import { describe, expect, it } from 'vitest';
import { richPreviewText, toRichMessage } from '../../packages/backend-services/src/session/dto-rich';
import { richTextOfBlocks } from '../../packages/backend-services/src/session/dto-rich-preview';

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
      start: 3,
      reversed: true,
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
      title: plain('Facts'),
      bordered: true,
      striped: true,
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
    { _: 'pageBlockVideo', videoId: 42, autoplay: true, loop: true, spoiler: true, caption: caption('Clip') },
    { _: 'pageBlockAudio', audioId: '43', caption: caption('Song') },
    { _: 'pageBlockDocument', documentId: 44, caption: caption('File') },
    {
      _: 'pageBlockCollage',
      items: [{ _: 'pageBlockPhoto', photoId: 5, caption: caption('In collage') }],
      caption: caption('Collage caption'),
    },
    {
      _: 'pageBlockSlideshow',
      items: [{ _: 'pageBlockParagraph', text: plain('Slide text') }],
      caption: caption('Slideshow caption'),
    },
    {
      _: 'pageBlockEmbedPost',
      url: 'https://example.com/post',
      author: 'Ann',
      date: 1_700_000_000,
      blocks: [{ _: 'pageBlockParagraph', text: plain('Embedded body') }],
      caption: caption('Post caption'),
    },
    {
      _: 'pageBlockBlockquoteBlocks',
      collapsed: true,
      blocks: [{ _: 'pageBlockParagraph', text: plain('Nested quote') }],
      caption: plain('Quote credit'),
    },
    { _: 'pageBlockAuthorDate', author: plain('Jane'), publishedDate: 1_700_000_000 },
    { _: 'pageBlockChannel', channel: { _: 'channel', id: 555, title: 'News', username: 'news' } },
    {
      _: 'pageBlockRelatedArticles',
      title: plain('Read Next'),
      articles: [
        {
          _: 'pageRelatedArticle',
          url: 'https://example.com/a',
          title: 'Article',
          description: 'Desc',
          author: 'Bob',
          publishedDate: 1_700_000_000,
        },
      ],
    },
    {
      _: 'pageBlockMap',
      geo: { _: 'geoPoint', lat: 1.5, long: 2.5 },
      zoom: 17,
      w: 100,
      h: 80,
      caption: caption('Here'),
    },
    { _: 'pageBlockMap', geo: { _: 'geoPointEmpty' }, zoom: 13, w: 100, h: 80, caption: caption('Nowhere') },
    { _: 'pageBlockMath', source: 'x^2 + y^2' },
    { _: 'pageBlockUnsupported' },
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
      'pullquote',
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
      'video',
      'audio',
      'document',
      'collage',
      'slideshow',
      'embed_post',
      'quote_blocks',
      'author_date',
      'channel',
      'related_articles',
      'map',
      'map',
      'math',
      'unsupported',
    ]);
  });

  it('converts ids, flags and captions defensively', () => {
    const rich = toRichMessage(message({ blocks: allBlocks() }));
    const blocks = rich?.blocks as unknown as Array<Record<string, unknown>>;
    expect(blocks.slice(21, 28).map((block) => block.photoId)).toEqual(['7', '8', '9', null, null, null, '10']);
    expect(blocks[15]).toMatchObject({ open: true, title: { text: 'More' } });
    expect(blocks[16]).toMatchObject({ collapsed: true, caption: { text: 'By author' } });
    expect(blocks[17]).toMatchObject({ kind: 'pullquote' });
    expect(blocks[18]).toMatchObject({
      items: [
        { checked: true, text: { text: 'Done' } },
        { checked: false, text: { text: 'Todo' } },
      ],
    });
    expect((blocks[20].rows as unknown[])[0]).toMatchObject([{ header: true }, { header: false }]);
    expect(blocks[6]).toMatchObject({ kind: 'paragraph', variant: 'title' });
    expect(blocks[19]).toMatchObject({ kind: 'list', ordered: true, start: 3, reversed: true });
    expect(blocks[20]).toMatchObject({ kind: 'table', bordered: true, striped: true, compact: false });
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
    for (const text of [
      'One',
      'Nested',
      'Quoted',
      'Second',
      'Head',
      'Photo',
      'Embed',
      'By author',
      'Clip',
      'Song',
      'File',
      'In collage',
      'Slide text',
      'Embedded body',
      'Nested quote',
      'Jane',
      'Article',
      'x^2 + y^2',
    ]) {
      expect(preview).toContain(text);
    }
  });

  it('names the flags and payloads of the media and reference blocks', () => {
    const rich = toRichMessage(message({ blocks: allBlocks() }));
    const blocks = rich?.blocks as unknown as Array<Record<string, unknown>>;
    expect(blocks[33]).toMatchObject({ kind: 'video', documentId: '42', autoplay: true, loop: true, spoiler: true });
    expect(blocks[34]).toMatchObject({ kind: 'audio', documentId: '43' });
    expect(blocks[35]).toMatchObject({ kind: 'document', documentId: '44' });
    expect(blocks[38]).toMatchObject({ kind: 'embed_post', url: 'https://example.com/post', author: 'Ann', date: 1_700_000_000_000 });
    expect(blocks[39]).toMatchObject({ kind: 'quote_blocks', collapsed: true });
    expect(blocks[40]).toMatchObject({ kind: 'author_date', publishedDate: 1_700_000_000_000 });
    expect(blocks[41]).toMatchObject({ kind: 'channel', title: 'News', username: 'news' });
    expect(blocks[41].channelId).toEqual(expect.any(Number));
    expect(blocks[42]).toMatchObject({ kind: 'related_articles' });
    expect(blocks[43]).toMatchObject({ kind: 'map', latitude: 1.5, longitude: 2.5, zoom: 17 });
    expect(blocks[44]).toMatchObject({ kind: 'map', latitude: null, longitude: null });
    expect(blocks[45]).toMatchObject({ kind: 'math', source: 'x^2 + y^2' });
    expect(blocks[46]).toMatchObject({ kind: 'unsupported', type: 'pageBlockUnsupported' });
  });

  it('enriches a media block from the rich message document list', () => {
    const doc = { id: 42, fileName: 'clip.mp4', mimeType: 'video/mp4', fileSize: 1234, width: 640, height: 360, duration: 12 };
    const rich = toRichMessage(
      message({
        blocks: [{ _: 'pageBlockVideo', videoId: 42, caption: caption('Clip') }],
        documents: new Map([[42, doc]]) as unknown as unknown[],
      }),
    );
    expect(rich?.blocks[0]).toMatchObject({
      kind: 'video',
      documentId: '42',
      fileName: 'clip.mp4',
      mime: 'video/mp4',
      size: 1234,
      width: 640,
      height: 360,
      duration: 12,
    });
  });

  it('keeps subscript, superscript, marked, diff and image spans the plain walker drops', () => {
    const rich = toRichMessage(
      message({
        blocks: [
          {
            _: 'pageBlockParagraph',
            text: {
              _: 'textConcat',
              texts: [
                plain('H'),
                { _: 'textSubscript', text: plain('2') },
                plain(' and X'),
                { _: 'textSuperscript', text: plain('3') },
                { _: 'textMarked', text: plain(' note') },
                { _: 'textDiff', text: plain(' new'), oldText: plain(' old') },
                { _: 'textImage', documentId: 99, w: 16, h: 8 },
                { _: 'textAnchor', text: plain('end'), name: 'anchor' },
              ],
            },
          },
        ],
      }),
    );
    const block = rich?.blocks[0] as unknown as { kind: string; text: { text: string; entities: Array<Record<string, unknown>> } };
    expect(block.kind).toBe('paragraph');
    expect(block.text.text).toContain('￼');
    expect(block.text.text).toContain(' new');
    expect(block.text.text).not.toContain(' old');
    expect(block.text.entities).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'subscript', offset: 1, length: 1 }),
        expect.objectContaining({ kind: 'superscript' }),
        expect.objectContaining({ kind: 'marked' }),
        expect.objectContaining({ kind: 'diff_insert' }),
        expect.objectContaining({ kind: 'image', documentId: '99', width: 16, height: 8 }),
      ]),
    );
  });

  it('strips inline-image placeholders out of previews', () => {
    const blocks = [
      {
        _: 'pageBlockParagraph',
        text: {
          _: 'textConcat',
          texts: [plain('before'), { _: 'textImage', documentId: 7, w: 1, h: 1 }, { _: 'textBold', text: plain('after') }],
        },
      },
    ];
    expect(richPreviewText(message({ blocks }))).toBe('beforeafter');
    const rich = toRichMessage(message({ blocks }));
    expect(richTextOfBlocks(rich?.blocks ?? [])).toEqual({
      text: 'beforeafter',
      entities: [{ offset: 6, length: 5, kind: 'bold' }],
    });
  });

  it('finds document facts by scanning a values-only map and tolerates a miss', () => {
    const doc = { id: 42, fileName: 'clip.mp4', mimeType: 'video/mp4' };
    const video = { _: 'pageBlockVideo', videoId: 42, caption: caption('Clip') };
    const scanned = toRichMessage(message({ blocks: [video], documents: { values: () => [doc] } as unknown as unknown[] }));
    expect(scanned?.blocks[0]).toMatchObject({ kind: 'video', fileName: 'clip.mp4', mime: 'video/mp4' });

    const missing = toRichMessage(message({ blocks: [video], documents: { values: () => [] } as unknown as unknown[] }));
    expect(missing?.blocks[0]).toMatchObject({ kind: 'video', documentId: '42' });
    expect(missing?.blocks[0]).not.toHaveProperty('fileName');
  });

  it('survives a document map whose lookup throws, and enriches photos', () => {
    const doc = { id: 42, fileName: 'clip.mp4' };
    const throwing = {
      get: () => {
        throw new Error('bad map');
      },
      values: () => [doc],
    };
    const video = toRichMessage(
      message({ blocks: [{ _: 'pageBlockVideo', videoId: 42, caption: caption('Clip') }], documents: throwing as unknown as unknown[] }),
    );
    expect(video?.blocks[0]).toMatchObject({ kind: 'video', fileName: 'clip.mp4' });

    const photo = { id: 7, width: 800, height: 600 };
    const withPhoto = toRichMessage(
      message({
        blocks: [{ _: 'pageBlockPhoto', photoId: 7, caption: caption('Pic') }],
        photos: new Map([[7, photo]]) as unknown as unknown[],
      }),
    );
    expect(withPhoto?.blocks[0]).toMatchObject({ kind: 'photo', photoId: '7', width: 800, height: 600 });
  });

  it('names user, chat and unknown channel-block variants', () => {
    const rich = toRichMessage(
      message({
        blocks: [
          { _: 'pageBlockChannel', channel: { _: 'user', id: 31, firstName: 'Ada', lastName: 'Byron', username: 'ada' } },
          { _: 'pageBlockChannel', channel: { _: 'chat', id: 32, title: 'Group' } },
          { _: 'pageBlockChannel', channel: { _: 'channelEmpty', id: 33 } },
        ],
      }),
    );
    expect(rich?.blocks).toMatchObject([
      { kind: 'channel', title: 'Ada Byron', username: 'ada' },
      { kind: 'channel', title: 'Group', username: null },
      { kind: 'channel', title: null, username: null, channelId: null },
    ]);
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
