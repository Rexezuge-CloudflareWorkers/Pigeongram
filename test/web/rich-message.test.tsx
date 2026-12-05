import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RichMessage } from '../../apps/web/src/components/RichMessage';
import type { MessageDto, RichBlockDto, RichMessageDto } from '../../apps/web/src/types';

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
          { kind: 'photo', photoId: '77', caption: { text: 'Cover', entities: [] }, spoiler: false },
          { kind: 'embed', url: 'https://example.com', caption: { text: '', entities: [] } },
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
          { kind: 'embed', url: 'data:text/html,hi', caption: { text: '', entities: [] } },
          { kind: 'embed', url: '/relative/path', caption: { text: '', entities: [] } },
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
            rows: [
              [
                { text: { text: 'Head', entities: [] }, header: true },
                { text: { text: 'Value', entities: [] }, header: false },
              ],
            ],
          },
        ])}
      />,
    );

    const cells = [...container.querySelectorAll(':scope [data-rich-block="table"] td')];
    expect(cells.map((cell) => cell.textContent)).toEqual(['Head', 'Value']);
  });

  it('shows a photo block with no id as its caption only', () => {
    const { container } = render(
      <RichMessage
        message={message}
        rich={rich([{ kind: 'photo', photoId: null, caption: { text: 'No Image', entities: [] }, spoiler: false }])}
      />,
    );

    expect(container.querySelector(':scope [data-rich-block="photo"] img')).toBeNull();
    expect(screen.getByText('No Image')).toBeTruthy();
  });

  it('renders an embed with no url as its caption only', () => {
    const { container } = render(
      <RichMessage message={message} rich={rich([{ kind: 'embed', url: null, caption: { text: 'Nothing', entities: [] } }])} />,
    );

    expect(container.querySelector(':scope [data-rich-block="embed"] a')).toBeNull();
    expect(screen.getByText('Nothing')).toBeTruthy();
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
