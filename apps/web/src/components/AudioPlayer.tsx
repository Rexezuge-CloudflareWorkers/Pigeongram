import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { fileUrl } from '../api';
import { formatDuration, mediaPreview } from '../format';
import { downloadFileName } from '../media-download';
import type { MessageDto, MessageMediaDto } from '../types';
import { Icon } from './Icon';

/**
An audio or voice message's player.

The browser's own control bar is deliberately not used inline: its width came
from `min(320px, 100%)`, and that percentage is cyclic inside a shrink-to-fit
bubble, so the control bar collapsed to nothing and the message showed only its
timestamp. This player owns a definite width and a definite height, while a
hidden `<audio>` element still streams the bytes from `/user/file` (or a local
blob for an optimistic send) and does the decoding.

A file the browser cannot decode falls back to a labelled download row instead
of a dead player: a voice note the reader cannot hear should still be
identifiable and reachable.
*/
interface AudioPlayerProps {
  src: string;
  media: MessageMediaDto;
  /**
  The settled message the bytes came from. Null for an optimistic send, whose
  `src` is a local object URL rather than a `/user/file` address.
  */
  message: MessageDto | null;
}

export function AudioPlayer({ src, media, message }: AudioPlayerProps) {
  const { t } = useTranslation();
  const element = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const [position, setPosition] = useState(0);
  // The DTO's measured duration paints before metadata arrives; Telegram
  // always sends one for a voice note and usually for an audio file.
  const [total, setTotal] = useState(media.duration ?? 0);
  const label = mediaPreview(media.kind);

  if (failed) {
    return <AudioFallback src={src} media={media} message={message} label={label} />;
  }

  const progress = total > 0 ? Math.min(1, position / total) : 0;
  const toggle = (): void => {
    const audio = element.current;
    if (audio === null) return;
    // The rendered state, not the element's `paused`: a test environment can
    // report `paused` while the play/pause events have already moved on.
    if (playing) {
      audio.pause();
      return;
    }
    void Promise.resolve(audio.play()).catch(() => {
      setFailed(true);
    });
  };

  const onLoadedMetadata = (): void => {
    const audio = element.current;
    if (audio !== null && Number.isFinite(audio.duration) && audio.duration > 0) setTotal(audio.duration);
  };

  return (
    <div className="audio-player" data-audio-player>
      <button
        type="button"
        className="audio-toggle"
        onClick={toggle}
        aria-pressed={playing}
        aria-label={t('a11y.playMedia', 'Play {{name}}', { name: label })}
      >
        <Icon name="pause" size={18} className={`audio-icon${playing ? '' : ' audio-icon-off'}`} />
        <Icon name="play" size={18} className={`audio-icon${playing ? ' audio-icon-off' : ''}`} />
      </button>
      <span className="audio-body">
        <span className="audio-label">{label}</span>
        <span
          className="audio-progress"
          role="progressbar"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={position}
        >
          <span className="audio-progress-fill" style={{ width: `${String(progress * 100)}%` }} />
        </span>
      </span>
      <span className="audio-time">{formatDuration(position > 0 ? position : total)}</span>
      <audio
        ref={element}
        className="audio"
        src={src}
        preload="metadata"
        onLoadedMetadata={onLoadedMetadata}
        onPlay={() => {
          setPlaying(true);
        }}
        onPause={() => {
          setPlaying(false);
        }}
        onTimeUpdate={() => {
          const audio = element.current;
          if (audio !== null) setPosition(audio.currentTime);
        }}
        onEnded={() => {
          setPlaying(false);
          setPosition(0);
        }}
        onError={() => {
          setFailed(true);
        }}
      />
    </div>
  );
}

/**
The label-and-download row a failed player becomes. A settled message links to
the bridge's download route; an optimistic send links to its local blob and
saves it under the file name the recorder chose.
*/
function AudioFallback({ src, media, message, label }: { src: string; media: MessageMediaDto; message: MessageDto | null; label: string }) {
  const href = message === null ? src : fileUrl(message.chatId, message.id, { quality: 'max', download: true });
  const name = message === null ? (media.fileName ?? label) : downloadFileName(message);
  return (
    <a className="document audio-failed" href={href} download={name} target="_blank" rel="noreferrer">
      <Icon name="download" size={16} />
      <span className="doc-name">{label}</span>
      {media.duration === null ? null : <span className="doc-size">{formatDuration(media.duration)}</span>}
    </a>
  );
}
