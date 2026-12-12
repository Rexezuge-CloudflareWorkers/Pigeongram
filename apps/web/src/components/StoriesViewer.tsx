import { useTranslation } from 'react-i18next';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { markStoriesRead, storyMediaUrl } from '../api';
import { formatDateTime } from '../format';
import type { PeerId, PeerStoriesDto, StoryDto } from '../types';
import { Avatar } from './Avatar';
import { Icon } from './Icon';
import { MessageText } from './MessageText';

/**
One peer's stories, full screen, in DTO order.

A portal modal like the profile popup — Escape, a press on the scrim and
the close button dismiss it, focus moves into the panel and back to the
opener on the way out — but deliberately not a history layer: only the
media viewer is one, so Back leaves the thread rather than the stories.

Playback is a small state machine over the current story: a photo dwells
for `PHOTO_DWELL_MS`, a video plays through (its ending, or the DTO's
duration when the element reports none, advances), and the progress
segments are driven from JS on a 50 ms tick so no stylesheet timing
carries them. Holding the pointer pauses, Space toggles the pause, and
going back clears it.

Mark-read is answer-first and flushed on close (which advancing past the last story also is): the furthest
active, not-own story actually reached — counted when the reader leaves it by advancing, jumping, or closing
early — is marked once per furthest value, the answer folds through `onRead`, and a refusal is swallowed for
the tray's next refresh to reconcile. Pinned-but-expired stories never count.
*/

interface StoriesViewerProps {
  peerStories: PeerStoriesDto;
  /**
  The story to open on, when a carried story named one; absent (a tray
  press) opens on the first.
  */
  startStoryId?: number;
  onClose: () => void;
  /**
  Folds a mark-read answer into the tray's watermark for this peer.
  */
  onRead: (chatId: PeerId, maxId: number, ids: readonly number[]) => void;
  /**
  Whether the viewer is animating out; the parent keeps it mounted for the
  exit beat.
  */
  exiting?: boolean;
}

const PHOTO_DWELL_MS = 5000;
const TICK_MS = 50;

export function StoriesViewer({ peerStories, startStoryId, onClose, onRead, exiting = false }: StoriesViewerProps) {
  const { t } = useTranslation();
  const titleId = useId();
  const peer = peerStories.peer;
  const peerId = peer.id;
  const stories = peerStories.stories;
  const [index, setIndex] = useState<number>(() => {
    const found = startStoryId === undefined ? -1 : stories.findIndex((story) => story.id === startStoryId);
    return Math.max(found, 0);
  });
  const [progress, setProgress] = useState(0);
  const [pausedToggle, setPausedToggle] = useState(false);
  const [holdPaused, setHoldPaused] = useState(false);
  const [mediaError, setMediaError] = useState(false);
  const paused = pausedToggle || holdPaused;
  const dialogRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const elapsedRef = useRef(0);
  const furthestRef = useRef(0);
  const markedRef = useRef<number | null>(null);
  const maxReadAtOpenRef = useRef(peerStories.maxReadId);
  const indexRef = useRef(index);

  useEffect(() => {
    indexRef.current = index;
  }, [index]);

  /**
  Focus into the panel on open, and back to the opener on the way out —
  the profile popup's arrangement, with the panel itself (tabbable,
  `-1`) taking focus so Space can mean pause rather than activating the
  close button it first lands on.
  */
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.focus();
    return () => {
      previous?.focus();
    };
  }, []);

  const considerViewed = useCallback((story: StoryDto | undefined): void => {
    if (story === undefined || story.isMine) return;
    if (story.expireAt !== null && story.expireAt <= Date.now()) return;
    if (story.id > furthestRef.current) furthestRef.current = story.id;
  }, []);

  const flushRead = useCallback((): void => {
    considerViewed(stories[indexRef.current]);
    const furthest = furthestRef.current;
    if (furthest <= maxReadAtOpenRef.current || markedRef.current === furthest) return;
    markedRef.current = furthest;
    void markStoriesRead(peerId, furthest)
      .then((result) => onRead(peerId, furthest, result.ids))
      .catch(() => {});
  }, [considerViewed, onRead, peerId, stories]);

  const handleClose = useCallback((): void => {
    flushRead();
    onClose();
  }, [flushRead, onClose]);

  /**
  Shows another story with its playback state wound back: progress,
  failure and both pauses reset here, so going back (or jumping either
  way) always starts the new story unpaused from its beginning.
  */
  const showStory = useCallback((next: number): void => {
    indexRef.current = next;
    setIndex(next);
    setProgress(0);
    setMediaError(false);
    setPausedToggle(false);
    setHoldPaused(false);
    elapsedRef.current = 0;
  }, []);

  const goNext = useCallback((): void => {
    const at = indexRef.current;
    considerViewed(stories[at]);
    if (at >= stories.length - 1) {
      flushRead();
      onClose();
      return;
    }
    showStory(at + 1);
  }, [considerViewed, flushRead, onClose, showStory, stories]);

  const goPrev = useCallback((): void => {
    const at = indexRef.current;
    if (at <= 0) return;
    showStory(at - 1);
  }, [showStory]);

  const goToSegment = useCallback(
    (target: number): void => {
      const at = indexRef.current;
      if (target === at) return;
      if (target > at) considerViewed(stories[at]);
      showStory(target);
    },
    [considerViewed, showStory, stories],
  );

  const current: StoryDto | undefined = stories[index];

  /**
  The dwell clock: a photo's fixed hold, and a video's fallback for when
  the element reports no duration to play through. A video with a real
  duration drives its own progress and ending instead.
  */
  useEffect(() => {
    if (current === undefined || mediaError || paused) return;
    if (current.media.kind === 'photo') {
      const dwell = PHOTO_DWELL_MS;
      const timer = setInterval(() => {
        elapsedRef.current += TICK_MS;
        setProgress(Math.min(1, elapsedRef.current / dwell));
        if (elapsedRef.current < dwell) return;
        clearInterval(timer);
        goNext();
      }, TICK_MS);
      return () => clearInterval(timer);
    }
    const dwell = current.media.durationMs;
    if (dwell === null) return;
    const timer = setInterval(() => {
      const player = videoRef.current;
      if (player !== null && Number.isFinite(player.duration) && player.duration > 0) return;
      elapsedRef.current += TICK_MS;
      setProgress(Math.min(1, elapsedRef.current / dwell));
      if (elapsedRef.current < dwell) return;
      clearInterval(timer);
      goNext();
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [current, goNext, mediaError, paused]);

  /**
  A video follows the pause state: held or toggled pauses the element
  itself, releasing plays it again.
  */
  useEffect(() => {
    const player = videoRef.current;
    if (player === null) return;
    if (paused) {
      player.pause();
    } else {
      void Promise.resolve(player.play()).catch(() => {});
    }
  }, [index, paused]);

  /**
  The next photo is fetched ahead so advancing does not flash on it; a
  video preloads through its own `preload` instead.
  */
  useEffect(() => {
    const next: StoryDto | undefined = stories[index + 1];
    if (next === undefined || next.media.kind !== 'photo') return;
    const image = new Image();
    image.src = storyMediaUrl(next.media.mediaId);
  }, [index, stories]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        handleClose();
        event.preventDefault();
        return;
      }
      if (event.key === 'Tab') {
        const buttons = [...(dialogRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
        if (buttons.length === 0) return;
        const first = buttons[0];
        const last = buttons.at(-1)!;
        const active = document.activeElement;
        const inside = dialogRef.current?.contains(active) ?? false;
        if (event.shiftKey && (!inside || active === first || active === dialogRef.current)) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && (!inside || active === last)) {
          event.preventDefault();
          first.focus();
        }
        return;
      }
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (
        target !== null &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)
      ) {
        return;
      }
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        goNext();
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        goPrev();
      } else if (event.key === ' ' && target?.tagName !== 'BUTTON') {
        event.preventDefault();
        setPausedToggle((value) => !value);
      }
    };
    // Capture, so Escape lands before the menu that opened the viewer (or
    // any other shortcut) sees the key.
    addEventListener('keydown', onKeyDown, { capture: true });
    return () => removeEventListener('keydown', onKeyDown, { capture: true });
  }, [goNext, goPrev, handleClose]);

  return createPortal(
    <div
      className={`dialog-scrim fixed inset-0 z-[70] grid place-items-center bg-black/70 p-4${exiting ? ' is-exiting' : ''}`}
      onClick={(event) => {
        if (event.target === event.currentTarget) handleClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className={`dialog-panel relative w-full max-w-[440px] overflow-hidden rounded-xl-increased border border-outline-variant bg-surface-container-high shadow-2xl${exiting ? ' is-exiting' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="flex items-center gap-3 px-4 pt-4">
          <Avatar chatId={peer.id} photo={peer.photo} title={peer.title} kind={peer.kind} small />
          <div className="min-w-0">
            <h2 id={titleId} className="truncate text-[15px] font-semibold text-on-surface">
              {peer.title}
            </h2>
            {current === undefined ? null : <p className="truncate text-sm text-muted">{formatDateTime(current.date)}</p>}
          </div>
          <button
            type="button"
            className="ml-auto inline-flex size-9 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-panel-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            onClick={handleClose}
            aria-label={t('a11y.closeStories', 'Close stories')}
          >
            <Icon name="close" />
          </button>
        </div>

        <div className="flex gap-1 px-4 pt-3 pb-4">
          {stories.map((story, segment) => {
            const fraction = segment < index ? 1 : segment === index ? progress : 0;
            return (
              <button
                key={story.id}
                type="button"
                data-story-segment={segment < index ? 'past' : segment === index ? 'current' : 'future'}
                className="h-6 min-w-0 flex-1 rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                onClick={() => goToSegment(segment)}
                aria-label={t('a11y.storySegment', 'Go to story {{index}}', { index: segment + 1 })}
                aria-current={segment === index ? 'true' : undefined}
              >
                <span className="relative block h-1 overflow-hidden rounded-full bg-white/30">
                  <span className="absolute inset-y-0 left-0 bg-white" style={{ width: `${fraction * 100}%` }} />
                </span>
              </button>
            );
          })}
        </div>

        <div
          data-story-media="true"
          className="relative mx-4 mb-4 aspect-[4/5] overflow-hidden rounded-lg bg-black"
          onPointerDown={() => setHoldPaused(true)}
          onPointerUp={() => setHoldPaused(false)}
          onPointerLeave={() => setHoldPaused(false)}
          onPointerCancel={() => setHoldPaused(false)}
        >
          {current === undefined || mediaError ? (
            <div className="grid h-full place-items-center p-6 text-center" role="alert">
              <p className="text-[15px] font-medium text-white">{t('stories.unavailable', 'Story Unavailable')}</p>
            </div>
          ) : current.media.kind === 'photo' ? (
            <img
              key={current.id}
              src={storyMediaUrl(current.media.mediaId)}
              alt=""
              draggable={false}
              className="h-full w-full object-contain"
              onError={() => setMediaError(true)}
            />
          ) : (
            <video
              key={current.id}
              ref={videoRef}
              src={storyMediaUrl(current.media.mediaId)}
              autoPlay
              playsInline
              preload="auto"
              className="h-full w-full object-contain"
              onError={() => setMediaError(true)}
              onEnded={() => goNext()}
              onTimeUpdate={(event) => {
                const player = event.currentTarget;
                if (Number.isFinite(player.duration) && player.duration > 0) {
                  setProgress(Math.min(1, player.currentTime / player.duration));
                }
              }}
            />
          )}
          {current === undefined || current.caption === null || current.caption === '' ? null : (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-black/55 p-4 text-sm text-white">
              <MessageText text={current.caption} entities={current.entities} />
            </div>
          )}
          <button
            type="button"
            className="absolute inset-y-0 left-0 w-1/3 cursor-pointer focus-visible:outline-2 focus-visible:outline-accent"
            onClick={goPrev}
            aria-label={t('a11y.previousStory', 'Previous story')}
          />
          <button
            type="button"
            className="absolute inset-y-0 right-0 w-1/3 cursor-pointer focus-visible:outline-2 focus-visible:outline-accent"
            onClick={goNext}
            aria-label={t('a11y.nextStory', 'Next story')}
          />
        </div>
      </div>
    </div>,
    document.body,
  );
}
