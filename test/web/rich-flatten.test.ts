import { describe, expect, it } from 'vitest';
import { richTextOfMessage } from '../../apps/web/src/rich-flatten';
import type { MessageDto, RichBlockDto } from '../../apps/web/src/types';

/**
The DTO-side block flattening behind reply quotes and the composer's reply
banner: every block kind contributes its text, button rows and dividers
contribute nothing, and inline-image placeholders are stripped with their
spans rebased.
*/

const message: MessageDto = {
  id: 10,
  chatId: -100,
  groupedId: null,
  senderId: 1,
  senderName: 'Bot',
  senderPhoto: null,
  outgoing: false,
  date: 1_700_000_000_000,
  pinned: false,
  editDate: null,
  text: '',
  entities: [],
  rich: null,
  reactions: [],
  service: false,
  media: null,
  webPage: null,
  poll: null,
  markup: null,
  replyKeyboard: null,
  reply: null,
  forward: null,
  views: null,
  comments: null,
};

function rich(blocks: RichBlockDto[]): MessageDto {
  return { ...message, rich: { rtl: false, part: false, blocks } };
}

const text = (value: string) => ({ text: value, entities: [] });

describe('richTextOfMessage', () => {
  it('returns null for a message that is not rich', () => {
    expect(richTextOfMessage(message)).toBeNull();
  });

  it('flattens every block kind to its prose', () => {
    const flattened = richTextOfMessage(
      rich([
        { kind: 'heading', level: 2, text: text('Head') },
        { kind: 'paragraph', text: text('Body') },
        { kind: 'preformatted', text: text('code'), language: 'ts' },
        { kind: 'divider' },
        { kind: 'details', open: true, title: text('More'), blocks: [{ kind: 'paragraph', text: text('Inside') }] },
        { kind: 'quote', text: text('Quoted'), caption: text('Credit'), collapsed: false },
        { kind: 'pullquote', text: text('Pulled'), caption: text('PullCredit') },
        {
          kind: 'quote_blocks',
          blocks: [{ kind: 'paragraph', text: text('NestedQuote') }],
          caption: text('QuoteCaption'),
          collapsed: false,
        },
        { kind: 'list', ordered: false, items: [{ text: text('Item'), checked: null }] },
        {
          kind: 'table',
          title: text('TableTitle'),
          bordered: false,
          striped: false,
          compact: false,
          rows: [[{ text: text('Cell'), header: true, colspan: 1, rowspan: 1, align: null }]],
        },
        { kind: 'photo', photoId: '5', caption: text('PhotoCaption'), spoiler: false, url: null },
        { kind: 'video', documentId: '6', caption: text('VideoCaption'), autoplay: false, loop: false, spoiler: false },
        { kind: 'audio', documentId: '7', caption: text('AudioCaption') },
        { kind: 'document', documentId: '8', caption: text('DocumentCaption') },
        { kind: 'collage', items: [{ kind: 'paragraph', text: text('CollageItem') }], caption: text('CollageCaption') },
        { kind: 'slideshow', items: [{ kind: 'paragraph', text: text('SlideItem') }], caption: text('SlideCaption') },
        {
          kind: 'embed',
          url: 'https://example.com',
          caption: text('EmbedCaption'),
          posterPhotoId: null,
          width: null,
          height: null,
          fullWidth: false,
        },
        {
          kind: 'embed_post',
          url: 'https://example.com/post',
          author: 'Ann',
          date: 1_700_000_000_000,
          blocks: [{ kind: 'paragraph', text: text('PostBody') }],
          caption: text('PostCaption'),
        },
        { kind: 'math', source: 'x^2' },
        { kind: 'author_date', author: text('Jane'), publishedDate: 1_700_000_000_000 },
        { kind: 'channel', channelId: -1001, title: 'News', username: 'news' },
        {
          kind: 'related_articles',
          title: text('ReadNext'),
          articles: [{ url: 'https://example.com/a', title: 'Article', description: null, author: null, publishedDate: null }],
        },
        { kind: 'map', latitude: 1, longitude: 2, zoom: 3, caption: text('MapCaption') },
        { kind: 'buttons', markup: { rows: [[{ kind: 'url', url: 'https://example.com', text: 'Open', style: null }]] }, align: null },
        { kind: 'unsupported', type: 'pageBlockTomorrow' },
      ]),
    );
    expect(flattened?.text).toContain('Head');
    for (const fragment of [
      'Body',
      'code',
      'More',
      'Inside',
      'Quoted',
      'Credit',
      'Pulled',
      'PullCredit',
      'NestedQuote',
      'QuoteCaption',
      'Item',
      'TableTitle',
      'Cell',
      'PhotoCaption',
      'VideoCaption',
      'AudioCaption',
      'DocumentCaption',
      'CollageItem',
      'CollageCaption',
      'SlideItem',
      'SlideCaption',
      'EmbedCaption',
      'Ann',
      'PostBody',
      'PostCaption',
      'x^2',
      'Jane',
      'News',
      'ReadNext',
      'Article',
      'MapCaption',
    ]) {
      expect(flattened?.text).toContain(fragment);
    }
    expect(flattened?.text).not.toContain('Open');
  });

  it('tolerates a nameless channel and a title-less article', () => {
    const flattened = richTextOfMessage(
      rich([
        { kind: 'channel', channelId: null, title: null, username: null },
        {
          kind: 'related_articles',
          title: { text: '', entities: [] },
          articles: [
            { url: 'https://example.com/a', title: null, description: 'Desc only', author: null, publishedDate: null },
            { url: 'https://example.com/b', title: null, description: null, author: null, publishedDate: null },
          ],
        },
      ]),
    );
    expect(flattened?.text).toBe('Desc only');
  });

  it('strips inline-image placeholders and rebases the spans after them', () => {
    const flattened = richTextOfMessage(
      rich([
        {
          kind: 'paragraph',
          text: {
            text: 'a￼bold',
            entities: [
              { offset: 1, length: 1, kind: 'image', documentId: '99' },
              { offset: 2, length: 4, kind: 'bold' },
            ],
          },
        },
      ]),
    );
    expect(flattened).toEqual({ text: 'abold', entities: [{ offset: 1, length: 4, kind: 'bold' }] });
  });
});
