import { useEffect, useId, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { PROFILE_PHOTO_MAX_BYTES } from '../types';
import { Avatar } from './Avatar';
import { Button } from './Button';

/**
What the picker has staged, committed only when the form around it saves:
the photo as it was, a picked replacement, or a removal. Staging both
changes keeps the form's Save the one commit point — a photo picked and
then abandoned by cancelling the form never reaches Telegram.
*/
export type ProfilePhotoSelection = { kind: 'keep' } | { kind: 'file'; file: File } | { kind: 'remove' };

/**
Why a picked file was refused before any network: not a raster image
Telegram accepts as a profile photo (SVG included), or past the photo
ceiling the shared parser enforces at the edge.
*/
export type ProfilePhotoRejection = 'type' | 'size';

interface ProfilePhotoPickerProps {
  chatId: number;
  /**
  The peer's current photo version token, or null when it has none.
  */
  photo: string | null;
  title: string;
  selection: ProfilePhotoSelection;
  onChange: (selection: ProfilePhotoSelection) => void;
  onReject?: (reason: ProfilePhotoRejection) => void;
  disabled?: boolean;
}

/**
The profile photo row of an edit form: the current photo (or the picked
replacement's preview), Change Photo behind a file input, and Remove
Photo when there is a photo to remove. A staged removal shows the
initials placeholder the peer will actually wear.
*/
export function ProfilePhotoPicker({ chatId, photo, title, selection, onChange, onReject, disabled = false }: ProfilePhotoPickerProps) {
  const { t } = useTranslation();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  // The preview URL is derived from the staged file, never synchronized
  // into state: committing it during render is what lets the cleanup
  // below revoke exactly the URL it replaced.
  const preview = useMemo(() => (selection.kind === 'file' ? URL.createObjectURL(selection.file) : null), [selection]);
  useEffect(() => {
    return () => {
      if (preview !== null) URL.revokeObjectURL(preview);
    };
  }, [preview]);

  const pick = (file: File | undefined): void => {
    if (file === undefined) return;
    if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') {
      onReject?.('type');
      return;
    }
    if (file.size > PROFILE_PHOTO_MAX_BYTES) {
      onReject?.('size');
      return;
    }
    onChange({ kind: 'file', file });
  };

  const staged = selection.kind !== 'keep';
  return (
    <div className="flex items-center gap-4">
      {selection.kind === 'file' && preview !== null ? (
        <span className="avatar big size-28 shrink-0 overflow-hidden rounded-full">
          <img src={preview} alt={title} className="size-full object-cover" />
        </span>
      ) : (
        <Avatar chatId={chatId} photo={selection.kind === 'remove' ? null : photo} title={title} big />
      )}
      <div className="flex flex-col items-start gap-1">
        <Button variant="text" disabled={disabled} onClick={() => inputRef.current?.click()}>
          {t('profile.changePhoto', 'Change Photo')}
        </Button>
        {staged ? (
          <Button variant="text" disabled={disabled} onClick={() => onChange({ kind: 'keep' })}>
            {t('profile.cancelPhoto', 'Cancel Photo Change')}
          </Button>
        ) : photo === null ? null : (
          <Button variant="text" tone="danger" disabled={disabled} onClick={() => onChange({ kind: 'remove' })}>
            {t('profile.removePhoto', 'Remove Photo')}
          </Button>
        )}
      </div>
      <input
        id={inputId}
        ref={inputRef}
        type="file"
        accept="image/*"
        className="sr-only"
        disabled={disabled}
        aria-label={t('profile.changePhoto', 'Change Photo')}
        onChange={(event) => {
          pick(event.target.files?.[0]);
          event.target.value = '';
        }}
      />
    </div>
  );
}
