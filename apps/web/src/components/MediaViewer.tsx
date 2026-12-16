import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { fileUrl } from '../api';
import { useDataSaver } from '../data-saver';
import { formatBytes, mediaPreview } from '../format';
import { viewerCaption } from '../groups';
import { downloadFileName } from '../media-download';
import type { MessageDto } from '../types';
import { useGallerySwipe } from '../useGallerySwipe';
import { useMediaViewerCaptionIdle } from '../useMediaViewerCaptionIdle';
import { usePhotoZoom } from '../usePhotoZoom';
import { useVideoPlayback } from '../useVideoPlayback';
import { autoQualityIndex, qualityDimensionLabel, targetVideoHeight } from '../video-quality';
import { Icon } from './Icon';
import { isPhotoLike, isViewableMedia } from './Media';
import { MessageText } from './MessageText';
import { Select } from './Select';

/**
The full-page media viewer: one photo or video over the whole viewport, with
its album's other visual items a click, arrow key or swipe away. The overlay
is a portal so the thread's scroll container cannot clip it, and stops pointer
events at its root because React bubbles portal events through the bubble that
opened it (a right-click here must not open its menu).

The viewer closes on Escape, the close button or a stage click around the
media; focus moves to the close button and returns to the opener on unmount.
The caption overlays the stage's bottom — scrolling inside its cap and
auto-hiding when the mouse rests — instead of shrinking the media.

Photos zoom (wheel, double click/tap, pinch; drag pans once zoomed) with the
header's zoom buttons as the keyboard surface; videos keep native controls.
A swipe at 1x (or on an animation) commits to the neighbour on release. A
video with alternative qualities exposes a selector; playback uses the chosen
variant, downloads always fetch the maximum-quality variant.
*/

interface MediaViewerProps {
  /**
  The clicked message's display group: a single message, or an album. Only the
  visual members are navigable.
  */
  messages: readonly MessageDto[];
  initialMessageId: number;
  exiting?: boolean;
  onClose: () => void;
}

export function MediaViewer({ messages, initialMessageId, exiting = false, onClose }: MediaViewerProps) {
  const { t } = useTranslation();
  const items = messages.filter((message) => isViewableMedia(message.media));
  const itemCount = items.length;
  const initialIndex = Math.max(
    0,
    items.findIndex((message) => message.id === initialMessageId),
  );
  const [index, setIndex] = useState(initialIndex);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [streamQuality, setStreamQuality] = useState<number | 'auto'>('auto');
  const { playerRef, attempt, remember, restore, retry } = useVideoPlayback();
  const closeRef = useRef<HTMLButtonElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const settings = useDataSaver();
  const current = items[index];
  const media = current?.media ?? null;
  const caption = current ? viewerCaption(messages, current.id) : null;
  const captionIdle = useMediaViewerCaptionIdle(caption !== null, `${index}:${caption?.id ?? 0}`);
  const animated = media?.kind === 'animation';
  const qualities = !animated && media?.kind === 'video' ? (media.qualities ?? []) : [];
  const showQuality = qualities.length >= 2;
  const selectedQuality =
    showQuality && streamQuality !== 'auto' && qualities.some((quality) => quality.index === streamQuality) ? streamQuality : 'auto';
  const automaticQuality =
    showQuality && media !== null
      ? autoQualityIndex(
          qualities,
          targetVideoHeight(media, { width: window.innerWidth, height: window.innerHeight }, window.devicePixelRatio),
          !settings.loadMedia,
        )
      : null;
  const effectiveQuality = selectedQuality === 'auto' ? automaticQuality : selectedQuality;
  const streamSrc = current
    ? fileUrl(current.chatId, current.id, effectiveQuality !== null && effectiveQuality > 0 ? { quality: effectiveQuality } : {})
    : '';
  const downloadSrc = current ? fileUrl(current.chatId, current.id, { quality: 'max', download: true }) : '';
  const failed = failedSrc === streamSrc;
  const photo = isPhotoLike(media) && !failed;
  const {
    attachImage,
    style: photoStyle,
    zoomed,
    panning,
    canZoomIn,
    canZoomOut,
    percent,
    zoomIn,
    zoomOut,
    reset: resetZoom,
    consumeDrag,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    onDoubleClick,
    onLoad,
  } = usePhotoZoom({ enabled: photo, mediaId: current?.id ?? null, stageRef });

  const navigate = useCallback(
    (direction: 1 | -1): void => {
      setIndex((value) => Math.min(itemCount - 1, Math.max(0, value + direction)));
    },
    [itemCount],
  );

  /**
  Remembers where the player was before the source changes: a quality switch
  remounts `<video>`, and without this it would restart at 0:00.
  */
  const changeQuality = (value: string): void => {
    if (current) remember(current.id);
    if (value === 'auto') {
      setStreamQuality('auto');
      return;
    }
    const quality = Number(value);
    if (Number.isSafeInteger(quality)) setStreamQuality(quality);
  };

  /**
  A media element fires `error` for a refused connection exactly as it does
  for a codec it cannot decode. One retry tells them apart; the fallback link
  is for the file this browser cannot play.
  */
  const onPlayerError = (): void => {
    if (retry(streamSrc)) setFailedSrc(streamSrc);
  };

  // Photos and animations swipe; a video keeps its native player gestures, so
  // its timeline can still be scrubbed. A zoomed photo pans instead.
  const swipeable = media !== null && (isPhotoLike(media) || media.kind === 'animation');
  const swipe = useGallerySwipe({
    enabled: swipeable && itemCount > 1 && !zoomed,
    mediaId: current?.id ?? null,
    canPrev: index > 0,
    canNext: index < itemCount - 1,
    onSwipe: navigate,
  });

  useEffect(() => {
    const previous = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      // Seeking in a focused player keeps the arrow keys; the gallery owns
      // them everywhere else.
      if (event.target instanceof HTMLMediaElement) return;
      if (photo && !event.metaKey && !event.ctrlKey && !event.altKey) {
        if (event.key === '+' || event.key === '=') {
          event.preventDefault();
          zoomIn();
          return;
        }
        if (event.key === '-' || event.key === '_') {
          event.preventDefault();
          zoomOut();
          return;
        }
        if (event.key === '0') {
          event.preventDefault();
          resetZoom();
          return;
        }
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        navigate(-1);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        navigate(1);
      }
    };
    addEventListener('keydown', onKeyDown, { capture: true });
    return () => removeEventListener('keydown', onKeyDown, { capture: true });
  }, [navigate, onClose, photo, resetZoom, zoomIn, zoomOut]);

  if (!current || !media) return null;

  const title = media.fileName ?? mediaPreview(media.kind);
  const downloadName = downloadFileName(current);

  return createPortal(
    <div
      className={`media-viewer${exiting ? ' is-exiting' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={t('a11y.mediaViewer', 'Media viewer')}
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.stopPropagation()}
    >
      <header className="media-viewer-head">
        <div className="media-viewer-title">
          <span key={current.id} className="media-viewer-name anim-fade">
            {title}
          </span>
          {itemCount > 1 ? (
            <span key={index} className="media-viewer-count anim-fade">
              {index + 1} / {itemCount}
            </span>
          ) : null}
        </div>
        <div className="media-viewer-tools">
          <a
            className="media-viewer-tool media-viewer-download"
            href={downloadSrc}
            download={downloadName}
            aria-label={t('media.downloadOriginal', 'Download Original')}
            title={t('media.downloadOriginal', 'Download Original')}
          >
            <Icon name="download" size={18} />
          </a>
          {showQuality ? (
            <label className="media-viewer-quality">
              <span className="sr-only">{t('a11y.videoQuality', 'Video quality')}</span>
              <Select
                aria-label={t('a11y.videoQuality', 'Video quality')}
                value={selectedQuality === 'auto' ? 'auto' : String(selectedQuality)}
                onChange={(event) => changeQuality(event.currentTarget.value)}
              >
                <option value="auto">{t('media.qualityAuto', 'Auto')}</option>
                {qualities.map((quality) => (
                  <option key={quality.index} value={String(quality.index)}>
                    {qualityDimensionLabel(quality) ?? t('media.qualityNumber', 'Quality {{number}}', { number: quality.index + 1 })}
                  </option>
                ))}
              </Select>
            </label>
          ) : null}
          {photo ? (
            <div className="media-viewer-zoom" role="group" aria-label={t('a11y.zoom', 'Zoom')}>
              <button
                type="button"
                className="media-viewer-tool"
                aria-label={t('a11y.zoomOut', 'Zoom Out')}
                disabled={!canZoomOut}
                onClick={zoomOut}
              >
                <Icon name="minus" size={18} />
              </button>
              <button
                type="button"
                className="media-viewer-tool percent"
                aria-label={t('a11y.resetZoom', 'Reset Zoom')}
                disabled={!zoomed}
                onClick={resetZoom}
              >
                {percent}%
              </button>
              <button
                type="button"
                className="media-viewer-tool"
                aria-label={t('a11y.zoomIn', 'Zoom In')}
                disabled={!canZoomIn}
                onClick={zoomIn}
              >
                <Icon name="plus" size={18} />
              </button>
            </div>
          ) : null}
        </div>
        <button
          ref={closeRef}
          type="button"
          className="media-viewer-close"
          aria-label={t('a11y.closeMediaViewer', 'Close Media Viewer')}
          onClick={onClose}
        >
          <Icon name="close" size={24} />
        </button>
      </header>
      <div
        ref={stageRef}
        className={`media-viewer-stage${photo ? ' is-photo' : ''}${swipeable ? ' is-swipeable' : ''}${media?.kind === 'video' ? ' is-controlled-video' : ''}`}
        onPointerDown={(event) => {
          onPointerDown(event);
          swipe.onPointerDown(event);
        }}
        onPointerMove={(event) => {
          onPointerMove(event);
          swipe.onPointerMove(event);
        }}
        onPointerUp={(event) => {
          onPointerUp(event);
          swipe.onPointerUp(event);
        }}
        onPointerCancel={(event) => {
          onPointerCancel(event);
          swipe.onPointerCancel(event);
        }}
        onDoubleClick={onDoubleClick}
        onClick={(event) => {
          const dragged = consumeDrag();
          const swiped = swipe.consumeDrag();
          if (event.target === event.currentTarget && !dragged && !swiped) onClose();
        }}
      >
        <div className={`media-viewer-track${swipe.settling ? ' is-settling' : ''} is-entering`} style={swipe.style}>
          {failed ? (
            <a className="media-viewer-fallback" href={downloadSrc} download={downloadName} target="_blank" rel="noreferrer">
              <span>{title}</span>
              {media.size === null ? null : <span className="media-viewer-fallback-size">{formatBytes(media.size)}</span>}
            </a>
          ) : photo ? (
            <img
              key={current.id}
              ref={attachImage}
              className={`media-viewer-media media-viewer-photo${zoomed ? ' is-zoomed' : ''}${panning ? ' is-panning' : ''}`}
              style={photoStyle}
              src={streamSrc}
              alt={title}
              width={media.width ?? undefined}
              height={media.height ?? undefined}
              draggable={false}
              onLoad={onLoad}
              onError={() => setFailedSrc(streamSrc)}
            />
          ) : (
            <video
              key={`${current.id}:${effectiveQuality ?? 'auto'}:${attempt}`}
              ref={playerRef}
              className="media-viewer-media"
              src={streamSrc}
              poster={fileUrl(current.chatId, current.id, { thumb: true })}
              width={media.width ?? undefined}
              height={media.height ?? undefined}
              controls={!animated}
              autoPlay
              loop={animated}
              muted={animated}
              playsInline
              preload="metadata"
              onLoadedMetadata={() => restore(current.id)}
              onError={onPlayerError}
            />
          )}
        </div>
        {caption === null ? null : (
          <div
            key={caption.id}
            className={`media-viewer-caption anim-fade${captionIdle.hidden ? ' is-hidden' : ''}`}
            {...captionIdle.handlers}
          >
            <MessageText text={caption.text} entities={caption.entities} />
          </div>
        )}
        {itemCount > 1 ? (
          <>
            <button
              type="button"
              className="media-viewer-nav prev"
              aria-label={t('a11y.previousMedia', 'Previous Media')}
              disabled={index === 0}
              onClick={() => navigate(-1)}
            >
              <Icon name="arrow-left" size={24} />
            </button>
            <button
              type="button"
              className="media-viewer-nav next"
              aria-label={t('a11y.nextMedia', 'Next Media')}
              disabled={index === itemCount - 1}
              onClick={() => navigate(1)}
            >
              <Icon name="arrow-right" size={24} />
            </button>
          </>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
