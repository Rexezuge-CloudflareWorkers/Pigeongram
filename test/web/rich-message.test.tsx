import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RichMessage } from '../../apps/web/src/components/RichMessage';
import { ComposerReply, MessageReplyQuote } from '../../apps/web/src/components/ReplyQuote';
import type { MessageDto, MessagePollDto, MessageReplyDto, RichBlockDto, RichMessageDto } from '../../apps/web/src/types';

/**
Rich posts arrive as typed blocks; the SPA only owns layout. These cases pin
the block markup, the rich photo URL, and the rule that bot-supplied embed HTML
never becomes live page content.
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

function rich(blocks: RichBlockDto[]): RichMessageDto {
  return { rtl: false, part: false, blocks };
}

afterEach(cleanup);

describe('RichMessage', () => {
  it('renders headings, paragraphs and nested details', () => {
    const { container } = render(
      <RichMessage
        message={message}
        rich={rich([
          { kind: 'heading', level: 4, text: { text: 'Release Notes', entities: [] } },
          { kind: 'paragraph', text: { text: 'Second line', entities: [] } },
          {
            kind: 'details',
            open: true,
            title: { text: 'More', entities: [] },
            blocks: [{ kind: 'paragraph', text: { text: 'Hidden text', entities: [] } }],
          },
        ])}
      />,
    );
    expect(container.querySelector('h4')?.textContent).toBe('Release Notes');
    expect(container.querySelector('[data-rich-block="paragraph"]')?.textContent).toBe('Second line');
    expect(container.querySelector('details')?.hasAttribute('open')).toBe(true);
    expect(screen.getByText('Hidden text')).toBeTruthy();
  });

  it('loads a rich photo by its id and renders embeds as links only', () => {
    const { container } = render(
      <RichMessage
        message={message}
        rich={rich([
          { kind: 'photo', photoId: '77', caption: { text: 'Cover', entities: [] }, spoiler: false, url: null },
          {
            kind: 'embed',
            url: 'https://example.com',
            caption: { text: '', entities: [] },
            posterPhotoId: null,
            width: null,
            height: null,
            fullWidth: false,
          },
        ])}
      />,
    );
    const image = container.querySelector<HTMLImageElement>(':scope [data-rich-block="photo"] img');
    expect(image?.getAttribute('src')).toContain('photoId=77');
    expect(image?.getAttribute('alt')).toBe('Cover');
    const link = container.querySelector<HTMLAnchorElement>(':scope [data-rich-block="embed"] a');
    expect(link?.getAttribute('href')).toBe('https://example.com');
    expect(container.querySelector('script')).toBeNull();
  });

  it('renders an embed with an unsafe scheme as inert text', () => {
    const { container } = render(
      <RichMessage
        message={message}
        rich={rich([
          {
            kind: 'embed',
            url: 'data:text/html,hi',
            caption: { text: '', entities: [] },
            posterPhotoId: null,
            width: null,
            height: null,
            fullWidth: false,
          },
          {
            kind: 'embed',
            url: '/relative/path',
            caption: { text: '', entities: [] },
            posterPhotoId: null,
            width: null,
            height: null,
            fullWidth: false,
          },
        ])}
      />,
    );
    expect(container.querySelectorAll(':scope [data-rich-block="embed"] a').length).toBe(0);
    expect(screen.getByText('data:text/html,hi')).toBeTruthy();
    expect(screen.getByText('/relative/path')).toBeTruthy();
  });

  it('labels a block whose constructor the bridge does not know', () => {
    const { container } = render(<RichMessage message={message} rich={rich([{ kind: 'unsupported', type: 'pageBlockTomorrow' }])} />);
    const card = container.querySelector<HTMLElement>('[data-rich-block="unsupported"]');
    expect(card?.dataset.richBlock).toBe('unsupported');
    expect(card?.dataset.richBlockType).toBe('pageBlockTomorrow');
    expect(screen.getByText("This Message Isn't Supported Yet")).toBeTruthy();
  });

  it('renders a button row through the inline keyboard and presses it', () => {
    const onPress = vi.fn();
    const { container } = render(
      <RichMessage
        message={message}
        rich={rich([
          {
            kind: 'buttons',
            align: 'center',
            markup: {
              rows: [
                [
                  { kind: 'url', url: 'https://t.me/bob', text: 'Open', style: null },
                  { kind: 'callback', data: 'AQID', requiresPassword: false, text: 'Press', style: null, link: true },
                ],
              ],
            },
          },
        ])}
        onPressButton={onPress}
      />,
    );

    const wrapper = container.querySelector<HTMLElement>('[data-rich-block="buttons"]');
    expect(wrapper?.dataset.richAlign).toBe('center');
    expect(screen.getByRole('link', { name: 'Open' }).getAttribute('href')).toBe('https://t.me/bob');

    const press = screen.getByRole('button', { name: 'Press' });
    expect(press.className).toContain('link');
    fireEvent.click(press);
    expect(onPress).toHaveBeenCalledWith(message, expect.objectContaining({ kind: 'callback', data: 'AQID' }));
  });

  it('disables a rich button while a press is in flight and without a handler', () => {
    const block: RichBlockDto = {
      kind: 'buttons',
      align: null,
      markup: { rows: [[{ kind: 'callback', data: 'AQID', requiresPassword: false, text: 'Press', style: null }]] },
    };
    const { rerender } = render(<RichMessage message={message} rich={rich([block])} pressing />);
    expect(screen.getByRole('button', { name: 'Press' }).hasAttribute('disabled')).toBe(true);

    rerender(<RichMessage message={message} rich={rich([block])} />);
    expect(screen.getByRole('button', { name: 'Press' }).hasAttribute('disabled')).toBe(true);
  });

  it('renders preformatted text, a divider and a quote with its caption', () => {
    const { container } = render(
      <RichMessage
        message={message}
        rich={rich([
          { kind: 'preformatted', language: null, text: { text: 'const x = 1;', entities: [] } },
          { kind: 'divider' },
          { kind: 'quote', text: { text: 'Quoted', entities: [] }, caption: { text: 'Source', entities: [] }, collapsed: false },
        ])}
      />,
    );

    expect(container.querySelector('pre')?.textContent).toBe('const x = 1;');
    expect(container.querySelector('hr')).not.toBeNull();
    const quote = container.querySelector(':scope [data-rich-block="quote"]');
    expect(quote?.textContent).toContain('Quoted');
    expect(quote?.textContent).toContain('Source');
  });

  it('renders an ordered list with checkboxes for a chosen item', () => {
    const { container } = render(
      <RichMessage
        message={message}
        rich={rich([
          {
            kind: 'list',
            ordered: true,
            items: [
              { text: { text: 'Done', entities: [] }, checked: true },
              { text: { text: 'Plain', entities: [] }, checked: null },
            ],
          },
        ])}
      />,
    );

    expect(container.querySelector(':scope ol')).not.toBeNull();
    const checkboxes = container.querySelectorAll('input[type="checkbox"]');
    expect(checkboxes.length).toBe(1);
    expect((checkboxes[0] as HTMLInputElement).checked).toBe(true);
  });

  it('renders a table cell by cell', () => {
    const { container } = render(
      <RichMessage
        message={message}
        rich={rich([
          {
            kind: 'table',
            title: { text: 'Facts', entities: [] },
            bordered: true,
            striped: false,
            compact: false,
            rows: [
              [
                { text: { text: 'Head', entities: [] }, header: true, colspan: 1, rowspan: 1, align: null },
                { text: { text: 'Value', entities: [] }, header: true, colspan: 2, rowspan: 1, align: 'center' },
              ],
              [{ text: { text: 'Cell', entities: [] }, header: false, colspan: 1, rowspan: 1, align: null }],
            ],
          },
        ])}
      />,
    );

    const heads = [...container.querySelectorAll(':scope [data-rich-block="table"] th')];
    expect(heads.map((cell) => cell.textContent)).toEqual(['Head', 'Value']);
    expect(heads[1]?.getAttribute('colspan')).toBe('2');
    const cells = [...container.querySelectorAll(':scope [data-rich-block="table"] td')];
    expect(cells.map((cell) => cell.textContent)).toEqual(['Cell']);
    expect(screen.getByText('Facts')).toBeTruthy();
  });

  it('renders video and audio blocks with controls and no autoplay', () => {
    const { container } = render(
      <RichMessage
        message={message}
        rich={rich([
          {
            kind: 'video',
            documentId: '42',
            caption: { text: 'Clip', entities: [] },
            autoplay: true,
            loop: true,
            spoiler: false,
          },
          { kind: 'audio', documentId: '43', caption: { text: 'Song', entities: [] } },
          { kind: 'document', documentId: '44', caption: { text: '', entities: [] }, fileName: 'report.pdf' },
        ])}
      />,
    );
    const video = container.querySelector('video');
    expect(video?.hasAttribute('controls')).toBe(true);
    expect(video?.hasAttribute('autoplay')).toBe(false);
    expect(video?.getAttribute('src')).toContain('documentId=42');
    const audio = container.querySelector('audio');
    expect(audio?.getAttribute('src')).toContain('documentId=43');
    expect(screen.getByText(/report\.pdf/)).toBeTruthy();
  });

  it('renders math, author-date, channel, related articles and map blocks', () => {
    const { container } = render(
      <RichMessage
        message={message}
        rich={rich([
          { kind: 'math', source: 'x^2 + y^2' },
          { kind: 'author_date', author: { text: 'Jane', entities: [] }, publishedDate: 1_700_000_000_000 },
          { kind: 'channel', channelId: -100_555, title: 'News', username: 'news' },
          {
            kind: 'related_articles',
            title: { text: 'Read Next', entities: [] },
            articles: [{ url: 'https://example.com/a', title: 'Article', description: 'Desc', author: 'Bob', publishedDate: null }],
          },
          { kind: 'map', latitude: 1.5, longitude: 2.5, zoom: 17, caption: { text: 'Here', entities: [] } },
        ])}
      />,
    );
    expect(container.querySelector('[data-rich-block="math"]')?.textContent).toContain('x^2 + y^2');
    expect(screen.getByText('Jane')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'News' }).getAttribute('href')).toBe('https://t.me/news');
    expect(screen.getByRole('link', { name: 'Article' }).getAttribute('href')).toBe('https://example.com/a');
    expect(container.querySelector(':scope [data-rich-block="map"] a')?.getAttribute('href')).toContain('t.me/map?lat=1.5&long=2.5');
  });

  it('renders collage and slideshow children and an embed post recursively', () => {
    const { container } = render(
      <RichMessage
        message={message}
        rich={rich([
          {
            kind: 'collage',
            items: [{ kind: 'photo', photoId: '5', caption: { text: 'In collage', entities: [] }, spoiler: false, url: null }],
            caption: { text: '', entities: [] },
          },
          {
            kind: 'slideshow',
            items: [{ kind: 'paragraph', text: { text: 'Slide text', entities: [] } }],
            caption: { text: '', entities: [] },
          },
          {
            kind: 'embed_post',
            url: 'https://example.com/post',
            author: 'Ann',
            date: 1_700_000_000_000,
            blocks: [{ kind: 'paragraph', text: { text: 'Embedded body', entities: [] } }],
            caption: { text: '', entities: [] },
          },
        ])}
      />,
    );
    expect(container.querySelector(':scope [data-rich-block="collage"] img')).not.toBeNull();
    expect(screen.getByText('Slide text')).toBeTruthy();
    expect(screen.getByText('Embedded body')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ann' }).getAttribute('href')).toBe('https://example.com/post');
  });

  it('collapses a collapsed quote block and reveals a spoiler photo on tap', () => {
    const { container } = render(
      <RichMessage
        message={message}
        rich={rich([
          {
            kind: 'quote_blocks',
            blocks: [{ kind: 'paragraph', text: { text: 'Nested quote', entities: [] } }],
            caption: { text: 'Quote credit', entities: [] },
            collapsed: true,
          },
          { kind: 'photo', photoId: '9', caption: { text: '', entities: [] }, spoiler: true, url: null },
        ])}
      />,
    );
    const quote = container.querySelector('details[data-rich-block="quote_blocks"]');
    expect(quote).not.toBeNull();
    expect(screen.getByText('Nested quote')).toBeTruthy();
    const spoilerButton = screen.getByRole('button', { name: 'Show spoiler photo' });
    fireEvent.click(spoilerButton);
    const revealed = container.querySelector(':scope [data-rich-block="photo"] img');
    expect(revealed?.className).not.toContain('blur-md');
  });

  it('applies the rtl flag to the rich message root', () => {
    const { container } = render(<RichMessage message={message} rich={{ rtl: true, part: false, blocks: [{ kind: 'divider' }] }} />);
    expect(container.querySelector<HTMLElement>(':scope [data-rich-message]')?.getAttribute('dir')).toBe('rtl');
  });

  it('shows a photo block with no id as its caption only', () => {
    const { container } = render(
      <RichMessage
        message={message}
        rich={rich([{ kind: 'photo', photoId: null, caption: { text: 'No Image', entities: [] }, spoiler: false, url: null }])}
      />,
    );

    expect(container.querySelector(':scope [data-rich-block="photo"] img')).toBeNull();
    expect(screen.getByText('No Image')).toBeTruthy();
  });

  it('renders an embed with no url as its caption only', () => {
    const { container } = render(
      <RichMessage
        message={message}
        rich={rich([
          {
            kind: 'embed',
            url: null,
            caption: { text: 'Nothing', entities: [] },
            posterPhotoId: null,
            width: null,
            height: null,
            fullWidth: false,
          },
        ])}
      />,
    );

    expect(container.querySelector(':scope [data-rich-block="embed"] a')).toBeNull();
    expect(screen.getByText('Nothing')).toBeTruthy();
  });

  it('renders a collapsed quote closed, a pullquote centred and an expanded quote block', () => {
    const { container } = render(
      <RichMessage
        message={message}
        rich={rich([
          {
            kind: 'quote',
            text: { text: 'Collapsed quote', entities: [] },
            caption: { text: 'Shown inside', entities: [] },
            collapsed: true,
          },
          { kind: 'pullquote', text: { text: 'Pulled text', entities: [] }, caption: { text: 'Pull credit', entities: [] } },
          {
            kind: 'quote_blocks',
            blocks: [{ kind: 'paragraph', text: { text: 'Expanded nested', entities: [] } }],
            caption: { text: '', entities: [] },
            collapsed: false,
          },
          { kind: 'channel', channelId: -1007, title: 'Quiet Channel', username: null },
        ])}
      />,
    );
    const collapsed = container.querySelector('details[data-rich-block="quote"]');
    expect(collapsed?.hasAttribute('open')).toBe(false);
    expect(screen.getByText('Pulled text')).toBeTruthy();
    expect(container.querySelector('[data-rich-block="quote_blocks"]')?.tagName).toBe('BLOCKQUOTE');
    expect(screen.getByText('Expanded nested')).toBeTruthy();
    expect(screen.getByText('Quiet Channel')).toBeTruthy();
  });

  it('streams an inline image from the message document list', () => {
    const { container } = render(
      <RichMessage
        message={message}
        rich={rich([
          {
            kind: 'paragraph',
            text: {
              text: 'a￼b',
              entities: [{ offset: 1, length: 1, kind: 'image', documentId: '99', width: 16, height: 8 }],
            },
          },
        ])}
      />,
    );
    const image = container.querySelector('img.rich-inline-image');
    expect(image?.getAttribute('src')).toContain('documentId=99');
    expect(image?.getAttribute('src')).toContain('messageId=10');
  });

  it('quotes a rich original by its flattened blocks', () => {
    const original: MessageDto = {
      ...message,
      rich: { rtl: false, part: false, blocks: [{ kind: 'paragraph', text: { text: 'Rich body', entities: [] } }] },
    };
    const reply: MessageReplyDto = {
      origin: 'same_chat',
      messageId: 10,
      chatId: null,
      senderName: 'Bot',
      outgoing: false,
      date: null,
      text: '',
      entities: [],
      mediaKind: null,
      quote: false,
    };
    render(<MessageReplyQuote reply={reply} original={original} />);
    expect(screen.getByText('Rich body')).toBeTruthy();
  });

  it('keeps an explicit fragment and a poll original ahead of the rich flattening', () => {
    const poll: MessagePollDto = {
      id: '7',
      question: 'Pick One',
      answers: [],
      totalVoters: null,
      closed: false,
      quiz: false,
      multiple: false,
      revotingDisabled: false,
      hideResultsUntilClose: false,
      solution: null,
    };
    const reply: MessageReplyDto = {
      origin: 'same_chat',
      messageId: 10,
      chatId: null,
      senderName: 'Bot',
      outgoing: false,
      date: null,
      text: 'Fragment',
      entities: [],
      mediaKind: null,
      quote: true,
    };
    render(<MessageReplyQuote reply={reply} original={null} />);
    expect(screen.getByText('Fragment')).toBeTruthy();
    cleanup();
    render(<MessageReplyQuote reply={{ ...reply, quote: false, text: '' }} original={{ ...message, poll }} />);
    expect(screen.getByText('Poll: Pick One')).toBeTruthy();
  });

  it('renders the quiet branches: missing files, dates and names', () => {
    const { container } = render(
      <RichMessage
        message={message}
        rich={rich([
          { kind: 'paragraph', variant: 'thinking', text: { text: 'Thinking aloud', entities: [] } },
          { kind: 'preformatted', text: { text: 'plain code', entities: [] }, language: null },
          { kind: 'photo', photoId: '12', caption: { text: '', entities: [] }, spoiler: false, url: 'https://example.com/photo-page' },
          {
            kind: 'video',
            documentId: null,
            caption: { text: 'No video file', entities: [] },
            autoplay: false,
            loop: false,
            spoiler: false,
          },
          { kind: 'audio', documentId: null, caption: { text: 'No audio file', entities: [] } },
          { kind: 'document', documentId: null, caption: { text: '', entities: [] } },
          { kind: 'document', documentId: '5', caption: { text: '', entities: [] }, fileName: 'notes.pdf', size: 2048 },
          {
            kind: 'embed',
            url: 'https://example.com/embed',
            caption: { text: '', entities: [] },
            posterPhotoId: '21',
            width: 640,
            height: 480,
            fullWidth: true,
          },
          {
            kind: 'table',
            title: { text: '', entities: [] },
            bordered: false,
            striped: false,
            compact: true,
            rows: [[{ text: { text: 'Only cell', entities: [] }, header: false, colspan: 1, rowspan: 1, align: null }]],
          },
          {
            kind: 'list',
            ordered: true,
            start: 3,
            reversed: true,
            items: [{ text: { text: 'Third', entities: [] }, checked: null }],
          },
          {
            kind: 'quote_blocks',
            blocks: [{ kind: 'paragraph', text: { text: 'Shown anyway', entities: [] } }],
            caption: { text: '', entities: [] },
            collapsed: true,
          },
          { kind: 'channel', channelId: -1009, title: null, username: 'quiet' },
          { kind: 'map', latitude: null, longitude: null, zoom: null, caption: { text: 'Unlocated', entities: [] } },
          { kind: 'author_date', author: { text: 'Anon', entities: [] }, publishedDate: 0 },
          {
            kind: 'related_articles',
            title: { text: '', entities: [] },
            articles: [
              { url: 'https://example.com/only', title: null, description: 'Only desc', author: null, publishedDate: 1_700_000_000_000 },
            ],
          },
          {
            kind: 'embed_post',
            url: 'https://example.com/post',
            author: 'NoDate',
            date: 0,
            blocks: [],
            caption: { text: '', entities: [] },
          },
        ])}
      />,
    );
    expect(screen.getByText('Thinking aloud')).toBeTruthy();
    expect(screen.getByText('plain code')).toBeTruthy();
    expect(container.querySelector(':scope [data-rich-block="photo"] a')?.getAttribute('href')).toBe('https://example.com/photo-page');
    expect(container.querySelector(':scope [data-rich-block="video"] video')).toBeNull();
    expect(screen.getByText('No video file')).toBeTruthy();
    expect(screen.getByText('No audio file')).toBeTruthy();
    expect(screen.getByText(/notes\.pdf/)).toBeTruthy();
    expect(screen.getByText('Document')).toBeTruthy();
    expect(container.querySelector(':scope [data-rich-block="embed"] img')?.getAttribute('src')).toContain('photoId=21');
    expect(container.querySelector(':scope [data-rich-block="table"] th')).toBeNull();
    expect(screen.getByText('Only cell')).toBeTruthy();
    expect(container.querySelector(':scope ol')?.getAttribute('start')).toBe('3');
    expect(screen.getByText('Shown anyway')).toBeTruthy();
    expect(screen.getByRole('link', { name: '@quiet' }).getAttribute('href')).toBe('https://t.me/quiet');
    expect(screen.getByText('Unlocated')).toBeTruthy();
    expect(screen.getByText('Anon')).toBeTruthy();
    expect(screen.getByText('Only desc')).toBeTruthy();
    expect(screen.getByText('NoDate')).toBeTruthy();
  });

  it('previews a rich message in the composer reply banner', () => {
    const richMessage: MessageDto = {
      ...message,
      rich: { rtl: false, part: false, blocks: [{ kind: 'paragraph', text: { text: 'Rich preview', entities: [] } }] },
    };
    render(<ComposerReply message={richMessage} onCancel={() => {}} />);
    expect(screen.getByText('Rich preview')).toBeTruthy();
  });

  it('marks a partial rich post so a part renders differently from a full one', () => {
    const { container, rerender } = render(
      <RichMessage message={message} rich={{ rtl: false, part: true, blocks: [{ kind: 'divider' }] }} />,
    );
    expect(container.querySelector<HTMLElement>(':scope [data-rich-message]')?.dataset.richMessage).toBe('part');

    rerender(<RichMessage message={message} rich={{ rtl: false, part: false, blocks: [{ kind: 'divider' }] }} />);
    expect(container.querySelector<HTMLElement>(':scope [data-rich-message]')?.dataset.richMessage).toBe('full');
  });
});
