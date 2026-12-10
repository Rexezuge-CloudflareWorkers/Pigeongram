import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { deleteChatProfilePhoto, fetchProfile, setChatUsername, updateChatProfile, uploadProfilePhoto } from '../api';
import { failureText } from '../failure';
import type { ChatProfileChange } from '../state/chat-profile';
import { CHAT_DESCRIPTION_MAX_LENGTH, CHAT_TITLE_MAX_LENGTH } from '../types';
import type { ChatDto } from '../types';
import { Button } from './Button';
import { Dialog } from './Dialog';
import { ProfilePhotoPicker, type ProfilePhotoRejection, type ProfilePhotoSelection } from './ProfilePhotoPicker';
import { Spinner } from './Spinner';

/**
The group or channel profile editor: photo, title, description and — where
the chat can carry one — its public username, opened from the profile
popup's Edit Profile row and gated by the chat's `canEditProfile`
capability before it is ever offered.

Mounted only while open, so every opening starts from the chat as it
stands: the title and username from the header's chat, the description
from a fresh profile read (the chat summary does not carry one). Saving
sends only what changed — text first, then the username on its own call
(Telegram refuses a taken handle on its own terms), then the staged
photo — folding each applied step back through `onSaved` as it lands. A
refusal keeps the dialog open and re-seeds it from a fresh read, because
an earlier step may already have landed: what the form then shows is
Telegram's truth, not the reader's ask.
*/

/**
Telegram's username grammar, the same one the account form checks: 5–32
letters, digits and underscores, starting with a letter. The engine
validates again before the call; this only keeps Save honest.
*/
const USERNAME_PATTERN = /^[A-Z]\w{4,31}$/i;

interface EditChatProfileDialogProps {
  chat: ChatDto;
  onClose: () => void;
  onSaved: (change: ChatProfileChange) => void;
  onError: (message: string) => void;
  returnFocus: () => void;
  exiting?: boolean;
}

export function EditChatProfileDialog({ chat, onClose, onSaved, onError, returnFocus, exiting = false }: EditChatProfileDialogProps) {
  const { t } = useTranslation();
  const [title, setTitle] = useState(chat.title);
  const [titleSeed, setTitleSeed] = useState(chat.title);
  const [about, setAbout] = useState('');
  const [aboutSeed, setAboutSeed] = useState<string | null>(null);
  const [username, setUsername] = useState(chat.username ?? '');
  const [usernameSeed, setUsernameSeed] = useState(chat.username ?? '');
  const [photo, setPhoto] = useState<ProfilePhotoSelection>({ kind: 'keep' });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void fetchProfile(chat.id)
      .then((result) => {
        if (cancelled) return;
        const description = result.profile.about ?? '';
        setAbout(description);
        setAboutSeed(description);
      })
      .catch(() => {
        // The description stays unread: the field shows its loading state
        // no longer, and an untouched value is never sent as a clear.
        if (!cancelled) setAboutSeed('');
      });
    return () => {
      cancelled = true;
    };
    // One read per opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const rejectPhoto = (reason: ProfilePhotoRejection): void => {
    onError(
      reason === 'size' ? t('profile.photoTooLarge', 'That Photo Is Too Large') : t('profile.photoNotImage', 'That File Is Not An Image'),
    );
  };

  const titleDirty = title.trim() !== titleSeed;
  const aboutDirty = aboutSeed !== null && about !== aboutSeed;
  // The username field exists only where the chat can carry a public link;
  // elsewhere there is no handle to dirty and nothing to save.
  const showUsername = chat.canEditUsername === true;
  const normalizedUsername = username.trim().replace(/^@/, '');
  const usernameValid = normalizedUsername === '' || USERNAME_PATTERN.test(normalizedUsername);
  const usernameDirty = showUsername && normalizedUsername !== usernameSeed;
  const dirty = titleDirty || aboutDirty || usernameDirty || photo.kind !== 'keep';
  const canSave = dirty && title.trim().length > 0 && aboutSeed !== null && usernameValid && !saving;

  const reseed = async (): Promise<void> => {
    try {
      const result = await fetchProfile(chat.id);
      setTitle(result.profile.title);
      setTitleSeed(result.profile.title);
      const description = result.profile.about ?? '';
      setAbout(description);
      setAboutSeed(description);
      const currentUsername = result.profile.username ?? '';
      setUsername(currentUsername);
      setUsernameSeed(currentUsername);
    } catch {
      // The refusal toast already told the reader; the form keeps its
      // values rather than blanking over a failed re-read.
    }
  };

  const save = async (): Promise<void> => {
    setSaving(true);
    try {
      if (titleDirty || aboutDirty) {
        const fields: { title?: string; about?: string } = {};
        if (titleDirty) fields.title = title.trim();
        if (aboutDirty) fields.about = about;
        const result = await updateChatProfile({ chatId: chat.id, ...fields });
        onSaved({
          ...(result.title !== undefined && { title: result.title }),
          ...(fields.about !== undefined && { about: result.about ?? null }),
        });
        if (result.title !== undefined) setTitleSeed(result.title);
        if (fields.about !== undefined) setAboutSeed(fields.about);
      }
      if (usernameDirty) {
        const result = await setChatUsername({
          chatId: chat.id,
          username: normalizedUsername === '' ? null : normalizedUsername,
        });
        onSaved({ username: result.username });
        setUsernameSeed(result.username ?? '');
      }
      if (photo.kind === 'file') {
        const result = await uploadProfilePhoto(chat.id, photo.file);
        if ('chatProfile' in result) onSaved({ title: result.title, photo: result.photo });
        setPhoto({ kind: 'keep' });
      } else if (photo.kind === 'remove') {
        const result = await deleteChatProfilePhoto({ chatId: chat.id });
        onSaved({ photo: result.photo });
        setPhoto({ kind: 'keep' });
      }
      onClose();
    } catch (error) {
      onError(failureText(error));
      await reseed();
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    'w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-fg outline-none focus-visible:border-accent disabled:opacity-50';

  return (
    <Dialog
      title={t('profile.editProfile', 'Edit Profile')}
      className="max-w-[420px]"
      busy={saving}
      onClose={onClose}
      returnFocus={returnFocus}
      exiting={exiting}
      actions={
        <>
          <Button variant="text" onClick={onClose} data-dialog-cancel>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button onClick={() => void save()} disabled={!canSave}>
            {saving ? t('settings.accountSaving', 'Saving…') : t('common.save', 'Save')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <ProfilePhotoPicker
          chatId={chat.id}
          photo={chat.photo}
          title={titleSeed}
          selection={photo}
          onChange={setPhoto}
          onReject={rejectPhoto}
          disabled={saving}
        />
        <div className="flex flex-col gap-1">
          <label htmlFor="chat-profile-title" className="flex items-baseline justify-between text-sm font-medium text-fg">
            <span>{t('profile.chatTitle', 'Title')}</span>
            <span className="text-xs font-normal text-muted">
              {t('profile.chatTitleCount', '{{count}} Of {{max}}', { count: title.length, max: CHAT_TITLE_MAX_LENGTH })}
            </span>
          </label>
          <input
            id="chat-profile-title"
            className={inputClass}
            value={title}
            maxLength={CHAT_TITLE_MAX_LENGTH}
            disabled={saving}
            onChange={(event) => setTitle(event.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="chat-profile-about" className="flex items-baseline justify-between text-sm font-medium text-fg">
            <span>{t('profile.chatDescription', 'Description')}</span>
            <span className="text-xs font-normal text-muted">
              {t('profile.chatDescriptionCount', '{{count}} Of {{max}}', {
                count: about.length,
                max: CHAT_DESCRIPTION_MAX_LENGTH,
              })}
            </span>
          </label>
          {aboutSeed === null ? (
            <Spinner inline size={16} label={t('profile.descriptionLoading', 'Loading The Description…')} />
          ) : (
            <textarea
              id="chat-profile-about"
              className={`${inputClass} min-h-16 resize-y`}
              value={about}
              maxLength={CHAT_DESCRIPTION_MAX_LENGTH}
              disabled={saving}
              onChange={(event) => setAbout(event.target.value)}
            />
          )}
        </div>
        {showUsername ? (
          <div className="flex flex-col gap-1">
            <label htmlFor="chat-profile-username" className="flex items-baseline justify-between text-sm font-medium text-fg">
              <span>{t('profile.chatUsername', 'Username')}</span>
            </label>
            <input
              id="chat-profile-username"
              className={inputClass}
              value={username}
              maxLength={32}
              disabled={saving}
              aria-invalid={!usernameValid}
              onChange={(event) => setUsername(event.target.value)}
            />
            <p className="text-xs text-muted">
              {t('profile.chatUsernameHint', '5 To 32 Characters: Letters, Digits And Underscores. Leave Blank To Remove The Username')}
            </p>
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}
