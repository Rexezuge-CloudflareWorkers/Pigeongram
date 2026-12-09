import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { fileUrl } from '../api';
import { formatBytes } from '../format';
import { isExternalWebLink } from '../links';
import { safeHref } from '../safe-url';
import { useTelegramLinkHandler } from '../telegram-links';
import type { MessageDto, RichBlockDto, RichTextDto } from '../types';
import { MessageText } from './MessageText';

/**
The media-bearing rich blocks (photo, video, audio, document) plus the
inline-text helpers every rich block shares. Media streams from the message
itself (`documentId`/`photoId` file URLs), so a video plays with native
controls and a document downloads through the same Access-gated route as
ordinary media. Split out of `RichMessage.tsx` at the god-file gate; the
layout blocks stay there.
*/

function imageUrlOf(message: MessageDto): (documentId: string) => string {
  return (documentId) => fileUrl(message.chatId, message.id, { documentId });
}

export function RichTextValue({ value, message }: { value: RichTextDto; message: MessageDto }) {
  if (value.text.length === 0) return null;
  return (
    <div className="text">
      <MessageText text={value.text} entities={value.entities} imageUrl={imageUrlOf(message)} />
    </div>
  );
}

export function inlineText(value: RichTextDto, message: MessageDto) {
  return <MessageText text={value.text} entities={value.entities} imageUrl={imageUrlOf(message)} />;
}

/**
An outbound link through the same scheme allowlist as embed URLs: a safe
scheme becomes an anchor, anything else stays visible as inert text. A URL
that leaves the Telegram hosts asks for confirmation first, through the
same link router as a message-body link; a Telegram-hosted one (a rich
channel block, a map) keeps its new-tab default.
*/
export function ExternalLink({ url, className, children }: { url: string; className?: string; children: React.ReactNode }) {
  const handleLink = useTelegramLinkHandler();
  const href = safeHref(url);
  if (href === null) return <span className={className}>{children ?? url}</span>;
  return (
    <a
      className={className}
      href={href}
      target="_blank"
      rel="noreferrer"
      onClick={(event) => {
        if (isExternalWebLink(href) && handleLink?.(href)) event.preventDefault();
      }}
    >
      {children ?? url}
    </a>
  );
}

function SpoilerPhoto({ message, photoId }: { message: MessageDto; photoId: string }) {
  const { t } = useTranslation();
  const [revealed, setRevealed] = useState(false);
  if (!revealed) {
    return (
      <button
        type="button"
        aria-label={t('a11y.showSpoilerPhoto', 'Show spoiler photo')}
        className="block cursor-pointer"
        onClick={() => setRevealed(true)}
      >
        <img
          className="max-h-80 w-auto max-w-full rounded-lg blur-md"
          src={fileUrl(message.chatId, message.id, { photoId, thumb: true })}
          alt=""
        />
      </button>
    );
  }
  return (
    <a href={fileUrl(message.chatId, message.id, { photoId })} target="_blank" rel="noreferrer">
      <img className="max-h-80 w-auto max-w-full rounded-lg" src={fileUrl(message.chatId, message.id, { photoId, thumb: true })} alt="" />
    </a>
  );
}

export type RichMediaBlockDto = Extract<RichBlockDto, { kind: 'photo' | 'video' | 'audio' | 'document' }>;

export function RichMediaBlock({ message, block }: { message: MessageDto; block: RichMediaBlockDto }) {
  const { t } = useTranslation();
  switch (block.kind) {
    case 'photo': {
      const { photoId, caption: label } = block;
      const linked = block.url === null || safeHref(block.url) === null ? null : block.url;
      return (
        <div className="my-1" data-rich-block="photo">
          {photoId === null ? null : block.spoiler ? (
            <SpoilerPhoto message={message} photoId={photoId} />
          ) : linked === null ? (
            <a href={fileUrl(message.chatId, message.id, { photoId })} target="_blank" rel="noreferrer">
              <img
                className="max-h-80 w-auto max-w-full rounded-lg"
                src={fileUrl(message.chatId, message.id, { photoId, thumb: true })}
                alt={label.text}
                {...(block.width != null && block.height != null && { width: block.width, height: block.height })}
              />
            </a>
          ) : (
            <ExternalLink url={linked}>
              <img
                className="max-h-80 w-auto max-w-full rounded-lg"
                src={fileUrl(message.chatId, message.id, { photoId, thumb: true })}
                alt={label.text}
                {...(block.width != null && block.height != null && { width: block.width, height: block.height })}
              />
            </ExternalLink>
          )}
          <RichTextValue value={label} message={message} />
        </div>
      );
    }
    case 'video': {
      return (
        <div className="my-1" data-rich-block="video">
          {block.documentId === null ? null : (
            <video
              className="max-h-96 w-full rounded-lg"
              controls
              preload="metadata"
              loop={block.loop}
              poster={fileUrl(message.chatId, message.id, { documentId: block.documentId, thumb: true })}
              src={fileUrl(message.chatId, message.id, { documentId: block.documentId })}
            />
          )}
          <RichTextValue value={block.caption} message={message} />
        </div>
      );
    }
    case 'audio': {
      return (
        <div className="mx-3 my-1" data-rich-block="audio">
          {block.documentId === null ? null : (
            <audio
              className="w-full"
              controls
              preload="metadata"
              src={fileUrl(message.chatId, message.id, { documentId: block.documentId })}
            />
          )}
          <RichTextValue value={block.caption} message={message} />
        </div>
      );
    }
    case 'document': {
      const label = block.fileName ?? t('format.media.document', 'Document');
      const size = block.size == null ? null : formatBytes(block.size);
      return (
        <div className="mx-3 my-1" data-rich-block="document">
          {block.documentId === null ? (
            <span>{label}</span>
          ) : (
            <a
              className="text-primary hover:underline"
              href={fileUrl(message.chatId, message.id, { documentId: block.documentId, download: true })}
            >
              {label}
              {size === null ? '' : ` (${size})`}
            </a>
          )}
          <RichTextValue value={block.caption} message={message} />
        </div>
      );
    }
  }
}
