import { useTranslation } from 'react-i18next';
import { fileUrl } from '../api';
import { safeHref } from '../safe-url';
import type { MessageButtonDto, MessageDto, RichBlockDto, RichMessageDto, RichTextDto } from '../types';
import { MessageButtons } from './MessageButtons';
import { MessageText } from './MessageText';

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

function RichTextValue({ value }: { value: RichTextDto }) {
  if (value.text.length === 0) return null;
  return (
    <div className="text">
      <MessageText text={value.text} entities={value.entities} />
    </div>
  );
}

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
  switch (block.kind) {
    case 'heading': {
      const Tag = `h${Math.min(Math.max(block.level, 1), 6)}` as 'h1';
      return (
        <Tag className="px-3 pt-2 text-base font-semibold" data-rich-block="heading">
          <MessageText text={block.text.text} entities={block.text.entities} />
        </Tag>
      );
    }
    case 'paragraph': {
      return (
        <div data-rich-block="paragraph">
          <RichTextValue value={block.text} />
        </div>
      );
    }
    case 'preformatted': {
      return (
        <pre className="mx-3 my-1 overflow-x-auto whitespace-pre-wrap text-sm" data-rich-block="preformatted">
          <MessageText text={block.text.text} entities={block.text.entities} />
        </pre>
      );
    }
    case 'divider': {
      return <hr className="mx-3 my-2 border-outline-variant" data-rich-block="divider" />;
    }
    case 'details': {
      return (
        <details className="mx-3 my-1" data-rich-block="details" open={block.open}>
          <summary className="cursor-pointer font-medium">
            <MessageText text={block.title.text} entities={block.title.entities} />
          </summary>
          {block.blocks.map((child, index) => (
            <Block key={index} message={message} block={child} pressing={pressing} onPressButton={onPressButton} />
          ))}
        </details>
      );
    }
    case 'quote': {
      return (
        <blockquote className="mx-3 my-1 border-l-2 border-primary pl-2" data-rich-block="quote">
          <RichTextValue value={block.text} />
          <RichTextValue value={block.caption} />
        </blockquote>
      );
    }
    case 'list': {
      const Tag = block.ordered ? 'ol' : 'ul';
      return (
        <Tag className="mx-3 my-1 list-disc pl-5" data-rich-block="list">
          {block.items.map((item, index) => (
            <li key={index}>
              {item.checked === null ? null : <input type="checkbox" checked={item.checked} readOnly className="mr-1" aria-hidden="true" />}
              <MessageText text={item.text.text} entities={item.text.entities} />
            </li>
          ))}
        </Tag>
      );
    }
    case 'table': {
      return (
        <table className="my-1 w-full text-left text-sm" data-rich-block="table">
          <tbody>
            {block.rows.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {row.map((cell, cellIndex) => (
                  <td key={cellIndex} className="px-2 py-0.5">
                    <MessageText text={cell.text.text} entities={cell.text.entities} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
    }
    case 'photo': {
      const { photoId, caption: label } = block;
      return (
        <div className="my-1" data-rich-block="photo">
          {photoId === null ? null : (
            <a href={fileUrl(message.chatId, message.id, { photoId })} target="_blank" rel="noreferrer">
              <img
                className="max-h-80 w-auto max-w-full rounded-lg"
                src={fileUrl(message.chatId, message.id, { photoId, thumb: true })}
                alt={label.text}
              />
            </a>
          )}
          <RichTextValue value={label} />
        </div>
      );
    }
    case 'embed': {
      const href = block.url === null ? null : safeHref(block.url);
      return (
        <div className="mx-3 my-1" data-rich-block="embed">
          <RichTextValue value={block.caption} />
          {block.url === null ? null : href === null ? (
            <span className="break-all">{block.url}</span>
          ) : (
            <a className="text-primary hover:underline" href={href} target="_blank" rel="noreferrer">
              {block.url}
            </a>
          )}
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
    <div className="rich-message py-1" data-rich-message={rich.part ? 'part' : 'full'}>
      {rich.blocks.map((block, index) => (
        <Block key={index} message={message} block={block} pressing={pressing} onPressButton={onPressButton} />
      ))}
    </div>
  );
}
