import { useTranslation } from 'react-i18next';
import { fileUrl } from '../api';
import { formatDateTime } from '../format';
import { isExternalWebLink } from '../links';
import { safeHref } from '../safe-url';
import { useTelegramLinkHandler } from '../telegram-links';
import type { MessageButtonDto, MessageDto, RichBlockDto, RichMessageDto } from '../types';
import { MessageButtons } from './MessageButtons';
import { ExternalLink, RichMediaBlock, RichTextValue, inlineText } from './RichMediaBlocks';

/**
Telegram's rich-message blocks. Inline rich text arrives already flattened to
text/entities by the engine, so each block reuses the ordinary message renderer
and this component only owns layout.

Bot-supplied `pageBlockEmbed.html` never reaches the page: only its URL is
rendered, as a labelled link. A button row is handed to the inline-keyboard
renderer, so a rich post's buttons press exactly like a message's own keyboard.
Unknown constructors get the same labelled card as any other content the client
cannot draw, with the constructor kept in a data attribute so a bridge response
can be inspected without a debugger.

Media blocks stream from the message itself (`documentId`/`photoId` file
URLs), so a video plays with native controls and a document downloads through
the same Access-gated route as ordinary media.
*/

interface RichMessageProps {
  message: MessageDto;
  rich: RichMessageDto;
  /**
  Whether a callback press on this message is in flight.
  */
  pressing?: boolean;
  /**
  Runs a button's press; absent in views that do not press (a preview).
  */
  onPressButton?: (message: MessageDto, button: MessageButtonDto) => void;
}

const PARAGRAPH_VARIANT_CLASS: Record<string, string> = {
  title: 'px-3 pt-2 text-lg font-semibold',
  subtitle: 'px-3 text-sm text-on-surface-variant',
  header: 'px-3 pt-2 font-semibold',
  subheader: 'px-3 text-sm font-medium',
  footer: 'px-3 pb-1 text-xs text-on-surface-variant',
  kicker: 'px-3 pt-2 text-xs font-semibold tracking-wide text-primary uppercase',
  thinking: 'px-3 text-on-surface-variant italic',
};

function Block({
  message,
  block,
  pressing,
  onPressButton,
}: {
  message: MessageDto;
  block: RichBlockDto;
  pressing?: boolean;
  onPressButton?: (message: MessageDto, button: MessageButtonDto) => void;
}) {
  const { t } = useTranslation();
  const handleLink = useTelegramLinkHandler();
  switch (block.kind) {
    case 'heading': {
      const Tag = `h${Math.min(Math.max(block.level, 1), 6)}` as 'h1';
      return (
        <Tag className="px-3 pt-2 text-base font-semibold" data-rich-block="heading">
          {inlineText(block.text, message)}
        </Tag>
      );
    }
    case 'paragraph': {
      return (
        <div
          className={block.variant === undefined ? undefined : (PARAGRAPH_VARIANT_CLASS[block.variant] ?? undefined)}
          data-rich-block="paragraph"
          {...(block.variant !== undefined && { 'data-rich-variant': block.variant })}
        >
          <RichTextValue value={block.text} message={message} />
        </div>
      );
    }
    case 'preformatted': {
      return (
        <pre
          className="mx-3 my-1 overflow-x-auto whitespace-pre-wrap text-sm"
          data-rich-block="preformatted"
          {...(block.language !== null && block.language.length > 0 && { 'data-rich-language': block.language })}
        >
          {inlineText(block.text, message)}
        </pre>
      );
    }
    case 'divider': {
      return <hr className="mx-3 my-2 border-outline-variant" data-rich-block="divider" />;
    }
    case 'details': {
      return (
        <details className="mx-3 my-1" data-rich-block="details" open={block.open}>
          <summary className="cursor-pointer font-medium">{inlineText(block.title, message)}</summary>
          {block.blocks.map((child, index) => (
            <Block key={index} message={message} block={child} pressing={pressing} onPressButton={onPressButton} />
          ))}
        </details>
      );
    }
    case 'quote': {
      if (block.collapsed) {
        return (
          <details className="mx-3 my-1 border-l-2 border-primary pl-2" data-rich-block="quote">
            <summary className="cursor-pointer">{inlineText(block.text, message)}</summary>
            <RichTextValue value={block.caption} message={message} />
          </details>
        );
      }
      return (
        <blockquote className="mx-3 my-1 border-l-2 border-primary pl-2" data-rich-block="quote">
          <RichTextValue value={block.text} message={message} />
          <RichTextValue value={block.caption} message={message} />
        </blockquote>
      );
    }
    case 'pullquote': {
      return (
        <blockquote className="mx-3 my-1 text-center" data-rich-block="pullquote">
          <div className="text-lg italic">{inlineText(block.text, message)}</div>
          <div className="text-sm text-on-surface-variant">{inlineText(block.caption, message)}</div>
        </blockquote>
      );
    }
    case 'quote_blocks': {
      if (block.collapsed && block.caption.text.length > 0) {
        return (
          <details className="mx-3 my-1 border-l-2 border-primary pl-2" data-rich-block="quote_blocks">
            <summary className="cursor-pointer">{inlineText(block.caption, message)}</summary>
            {block.blocks.map((child, index) => (
              <Block key={index} message={message} block={child} pressing={pressing} onPressButton={onPressButton} />
            ))}
          </details>
        );
      }
      return (
        <blockquote className="mx-3 my-1 border-l-2 border-primary pl-2" data-rich-block="quote_blocks">
          {block.blocks.map((child, index) => (
            <Block key={index} message={message} block={child} pressing={pressing} onPressButton={onPressButton} />
          ))}
          <RichTextValue value={block.caption} message={message} />
        </blockquote>
      );
    }
    case 'list': {
      const Tag = block.ordered ? 'ol' : 'ul';
      return (
        <Tag
          className={`mx-3 my-1 pl-5 ${block.ordered ? 'list-decimal' : 'list-disc'}`}
          data-rich-block="list"
          {...(block.ordered && block.start !== undefined && { start: block.start })}
          {...(block.ordered && block.reversed === true && { reversed: true })}
        >
          {block.items.map((item, index) => (
            <li key={index}>
              {item.checked === null ? null : <input type="checkbox" checked={item.checked} readOnly className="mr-1" aria-hidden="true" />}
              {inlineText(item.text, message)}
            </li>
          ))}
        </Tag>
      );
    }
    case 'table': {
      const cellClass = block.bordered ? 'border border-outline-variant' : '';
      const renderRow = (row: (typeof block.rows)[number], header: boolean) =>
        row.map((cell, cellIndex) => {
          const content = inlineText(cell.text, message);
          const shared = {
            className: `${block.compact ? 'px-1 py-0.5 text-xs' : 'px-2 py-0.5 text-sm'} ${cellClass}`,
            ...(cell.colspan !== 1 && { colSpan: cell.colspan }),
            ...(cell.rowspan !== 1 && { rowSpan: cell.rowspan }),
            ...(cell.align !== null && { style: { textAlign: cell.align } }),
          };
          return header && cell.header ? (
            <th key={cellIndex} scope="col" {...shared}>
              {content}
            </th>
          ) : cell.header ? (
            <th key={cellIndex} scope="row" {...shared}>
              {content}
            </th>
          ) : (
            <td key={cellIndex} {...shared}>
              {content}
            </td>
          );
        });
      const firstRow = block.rows[0];
      const headRow = firstRow !== undefined && firstRow.length > 0 && firstRow.every((cell) => cell.header);
      return (
        <div className="my-1 overflow-x-auto" data-rich-block="table">
          {block.title.text.length > 0 ? <div className="px-3 pb-1 text-sm font-medium">{inlineText(block.title, message)}</div> : null}
          <table className={`w-full text-left ${block.bordered ? 'border-collapse border border-outline-variant' : ''}`}>
            {headRow ? (
              <thead>
                <tr>{renderRow(firstRow, true)}</tr>
              </thead>
            ) : null}
            <tbody className={block.striped ? '[&_tr:nth-child(even)]:bg-on-surface/5' : undefined}>
              {(headRow ? block.rows.slice(1) : block.rows).map((row, rowIndex) => (
                <tr key={rowIndex}>{renderRow(row, false)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }
    case 'photo':
    case 'video':
    case 'audio':
    case 'document': {
      return <RichMediaBlock message={message} block={block} />;
    }
    case 'collage': {
      return (
        <div className="my-1 px-3" data-rich-block="collage">
          <div className="grid grid-cols-2 gap-1">
            {block.items.map((child, index) => (
              <Block key={index} message={message} block={child} pressing={pressing} onPressButton={onPressButton} />
            ))}
          </div>
          <RichTextValue value={block.caption} message={message} />
        </div>
      );
    }
    case 'slideshow': {
      return (
        <div className="my-1" data-rich-block="slideshow">
          <div className="flex snap-x gap-2 overflow-x-auto px-3">
            {block.items.map((child, index) => (
              <div key={index} className="min-w-[70%] snap-center">
                <Block message={message} block={child} pressing={pressing} onPressButton={onPressButton} />
              </div>
            ))}
          </div>
          <RichTextValue value={block.caption} message={message} />
        </div>
      );
    }
    case 'embed': {
      const href = block.url === null ? null : safeHref(block.url);
      return (
        <div className={block.fullWidth ? 'my-1 w-full' : 'mx-3 my-1'} data-rich-block="embed">
          {block.posterPhotoId === null ? null : (
            <img
              className="mb-1 max-h-80 w-auto max-w-full rounded-lg"
              src={fileUrl(message.chatId, message.id, { photoId: block.posterPhotoId, thumb: true })}
              alt={block.caption.text}
              {...(block.width !== null && block.height !== null && { width: block.width, height: block.height })}
            />
          )}
          <RichTextValue value={block.caption} message={message} />
          {block.url === null ? null : href === null ? (
            <span className="break-all">{block.url}</span>
          ) : (
            <a
              className="text-primary hover:underline"
              href={href}
              target="_blank"
              rel="noreferrer"
              onClick={(event) => {
                if (isExternalWebLink(href) && handleLink?.(href)) event.preventDefault();
              }}
            >
              {block.url}
            </a>
          )}
        </div>
      );
    }
    case 'embed_post': {
      return (
        <div className="mx-3 my-1 rounded-lg border border-outline-variant p-2" data-rich-block="embed_post">
          <div className="pb-1 text-sm font-medium">
            <ExternalLink url={block.url}>{block.author}</ExternalLink>
            {block.date > 0 ? <span className="pl-2 text-xs text-on-surface-variant">{formatDateTime(block.date)}</span> : null}
          </div>
          {block.blocks.map((child, index) => (
            <Block key={index} message={message} block={child} pressing={pressing} onPressButton={onPressButton} />
          ))}
          <RichTextValue value={block.caption} message={message} />
        </div>
      );
    }
    case 'buttons': {
      // One row, handed to the inline keyboard's renderer: the press, the
      // disabled reasons and the link routing are all shared with a message's
      // own keyboard. Telegram's alignment only applies when it asked for one;
      // an unaligned row keeps the keyboard's full-width cells.
      return (
        <div className="mx-3 my-1" data-rich-block="buttons" {...(block.align === null ? {} : { 'data-rich-align': block.align })}>
          <MessageButtons message={message} markup={block.markup} pressing={pressing} onPress={onPressButton} />
        </div>
      );
    }
    case 'math': {
      return (
        <pre className="mx-3 my-1 overflow-x-auto text-center font-mono whitespace-pre-wrap" data-rich-block="math">
          {block.source}
        </pre>
      );
    }
    case 'author_date': {
      return (
        <div className="mx-3 my-1 flex flex-wrap items-baseline gap-x-2 text-sm text-on-surface-variant" data-rich-block="author_date">
          <span className="font-medium text-on-surface">{inlineText(block.author, message)}</span>
          {block.publishedDate > 0 ? <span>{formatDateTime(block.publishedDate)}</span> : null}
        </div>
      );
    }
    case 'channel': {
      if (block.username !== null) {
        return (
          <div className="mx-3 my-1" data-rich-block="channel">
            <ExternalLink url={`https://t.me/${block.username}`} className="text-primary hover:underline">
              {block.title ?? `@${block.username}`}
            </ExternalLink>
          </div>
        );
      }
      return (
        <div className="mx-3 my-1 font-medium" data-rich-block="channel">
          {block.title}
        </div>
      );
    }
    case 'related_articles': {
      return (
        <div className="mx-3 my-1" data-rich-block="related_articles">
          <RichTextValue value={block.title} message={message} />
          <ul className="mt-1 space-y-2">
            {block.articles.map((article, index) => (
              <li key={index}>
                <ExternalLink url={article.url} className="text-primary hover:underline">
                  {article.title ?? article.url}
                </ExternalLink>
                {article.description === null ? null : <div className="text-sm text-on-surface-variant">{article.description}</div>}
                {article.author === null && article.publishedDate === null ? null : (
                  <div className="text-xs text-on-surface-variant">
                    {article.author}
                    {article.author === null || article.publishedDate === null ? '' : ' · '}
                    {article.publishedDate === null ? '' : formatDateTime(article.publishedDate)}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      );
    }
    case 'map': {
      const located = block.latitude !== null && block.longitude !== null;
      const url = located
        ? `https://t.me/map?lat=${String(block.latitude)}&long=${String(block.longitude)}${block.zoom === null ? '' : `&zoom=${String(Math.trunc(block.zoom))}`}`
        : null;
      return (
        <div className="mx-3 my-1" data-rich-block="map">
          {located && url !== null ? (
            <ExternalLink url={url} className="text-primary hover:underline">
              {`${String(block.latitude)}, ${String(block.longitude)}`}
            </ExternalLink>
          ) : null}
          <RichTextValue value={block.caption} message={message} />
        </div>
      );
    }
    default: {
      return (
        <div className="mx-3 my-1 text-sm text-on-surface-variant" data-rich-block="unsupported" data-rich-block-type={block.type}>
          {t('media.unsupportedTitle', "This Message Isn't Supported Yet")}
        </div>
      );
    }
  }
}

export function RichMessage({ message, rich, pressing, onPressButton }: RichMessageProps) {
  return (
    <div className="rich-message py-1" data-rich-message={rich.part ? 'part' : 'full'} {...(rich.rtl ? { dir: 'rtl' as const } : {})}>
      {rich.blocks.map((block, index) => (
        <Block key={index} message={message} block={block} pressing={pressing} onPressButton={onPressButton} />
      ))}
    </div>
  );
}
