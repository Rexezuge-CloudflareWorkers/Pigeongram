import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { deleteMyProfilePhoto, fetchProfile, setMyUsername, updateMyProfile, uploadProfilePhoto } from '../api';
import { failureText } from '../failure';
import { meDisplayName } from '../state/chat-profile';
import { PROFILE_BIO_MAX_LENGTH, PROFILE_NAME_MAX_LENGTH } from '../types';
import type { MeDto } from '../types';
import { Button } from './Button';
import { ProfilePhotoPicker, type ProfilePhotoRejection, type ProfilePhotoSelection } from './ProfilePhotoPicker';
import { Spinner } from './Spinner';

/**
The account section: the signed-in user's own profile, edited in place.
Name and bio ride `updateMyProfile`, the public username its own call
(Telegram refuses a taken handle on its own terms), and the photo the
raw-body upload route — saved in that order, each step folding the fresh
profile into the shell as it lands, so a late refusal never un-saves what
already succeeded.

The bio is seeded from the profile read the section opens with: `MeDto`
does not carry it, and reading the full profile once here is cheaper than
carrying it on every boot read. Until that read lands the bio field is
disabled, and if it fails the field stays disabled-seeded: an untouched
save must never clear a bio it never read.
*/

const USERNAME_PATTERN = /^[A-Z]\w{4,31}$/i;

interface AccountSectionProps {
  me: MeDto;
  onMeChange: (me: MeDto) => void;
  onError: (message: string) => void;
  onNotice: (message: string) => void;
}

export function AccountSection({ me, onMeChange, onError, onNotice }: AccountSectionProps) {
  const { t } = useTranslation();
  const [firstName, setFirstName] = useState(me.firstName);
  const [lastName, setLastName] = useState(me.lastName ?? '');
  const [bio, setBio] = useState('');
  const [bioSeed, setBioSeed] = useState<string | null>(null);
  const [bioFailed, setBioFailed] = useState(false);
  const [username, setUsername] = useState(me.username ?? '');
  const [photo, setPhoto] = useState<ProfilePhotoSelection>({ kind: 'keep' });
  const [saving, setSaving] = useState(false);

  // The seeds the dirty checks compare against. They start from the
  // profile the shell booted with and advance step by step as saves land,
  // so a refusal midway leaves the form agreeing with Telegram about what
  // already changed.
  const [seed, setSeed] = useState({
    firstName: me.firstName,
    lastName: me.lastName ?? '',
    username: me.username ?? '',
  });

  useEffect(() => {
    let cancelled = false;
    void fetchProfile(me.id)
      .then((result) => {
        if (cancelled) return;
        const about = result.profile.about ?? '';
        setBio(about);
        setBioSeed(about);
      })
      .catch(() => {
        // The bio stays unread (bioSeed null): the field remains disabled
        // and no save can clear a bio this section never saw.
        if (!cancelled) setBioFailed(true);
      });
    return () => {
      cancelled = true;
    };
    // One read per opening, for the account the section opened on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const rejectPhoto = (reason: ProfilePhotoRejection): void => {
    onError(
      reason === 'size' ? t('profile.photoTooLarge', 'That Photo Is Too Large') : t('profile.photoNotImage', 'That File Is Not An Image'),
    );
  };

  const normalizedUsername = username.trim().replace(/^@/, '');
  const usernameValid = normalizedUsername === '' || USERNAME_PATTERN.test(normalizedUsername);
  const nameValid = firstName.trim().length > 0;
  const textDirty = firstName.trim() !== seed.firstName || lastName.trim() !== seed.lastName || (bioSeed !== null && bio !== bioSeed);
  const usernameDirty = normalizedUsername !== seed.username;
  const dirty = textDirty || usernameDirty || photo.kind !== 'keep';
  const canSave = dirty && nameValid && usernameValid && !saving;

  const save = async (): Promise<void> => {
    setSaving(true);
    try {
      let savedAny = false;
      if (textDirty) {
        const fields: { firstName?: string; lastName?: string; about?: string } = {};
        if (firstName.trim() !== seed.firstName) fields.firstName = firstName.trim();
        if (lastName.trim() !== seed.lastName) fields.lastName = lastName.trim();
        if (bioSeed !== null && bio !== bioSeed) fields.about = bio;
        const result = await updateMyProfile(fields);
        onMeChange(result.me);
        setSeed((current) => ({
          ...current,
          firstName: fields.firstName ?? current.firstName,
          lastName: fields.lastName ?? current.lastName,
        }));
        if (fields.about !== undefined) setBioSeed(fields.about);
        savedAny = true;
      }
      if (usernameDirty) {
        const result = await setMyUsername({ username: normalizedUsername === '' ? null : normalizedUsername });
        onMeChange(result.me);
        setSeed((current) => ({ ...current, username: normalizedUsername }));
        savedAny = true;
      }
      if (photo.kind === 'file') {
        const result = await uploadProfilePhoto(me.id, photo.file);
        if ('me' in result) onMeChange(result.me);
        setPhoto({ kind: 'keep' });
        savedAny = true;
      } else if (photo.kind === 'remove') {
        const result = await deleteMyProfilePhoto();
        onMeChange(result.me);
        setPhoto({ kind: 'keep' });
        savedAny = true;
      }
      if (savedAny) onNotice(t('settings.accountSaved', 'Profile Saved'));
    } catch (error) {
      onError(failureText(error));
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    'w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-fg outline-none focus-visible:border-accent disabled:opacity-50';

  return (
    <div className="flex flex-col gap-4 py-3">
      <div className="flex items-center gap-4 px-1">
        <ProfilePhotoPicker
          chatId={me.id}
          photo={me.photo}
          title={meDisplayName(me)}
          selection={photo}
          onChange={setPhoto}
          onReject={rejectPhoto}
          disabled={saving}
        />
      </div>
      <div className="flex flex-col gap-1 px-1">
        <label htmlFor="account-first-name" className="text-sm font-medium text-fg">
          {t('settings.accountFirstName', 'First Name')}
        </label>
        <input
          id="account-first-name"
          className={inputClass}
          value={firstName}
          maxLength={PROFILE_NAME_MAX_LENGTH}
          disabled={saving}
          onChange={(event) => setFirstName(event.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1 px-1">
        <label htmlFor="account-last-name" className="text-sm font-medium text-fg">
          {t('settings.accountLastName', 'Last Name')}
        </label>
        <input
          id="account-last-name"
          className={inputClass}
          value={lastName}
          maxLength={PROFILE_NAME_MAX_LENGTH}
          disabled={saving}
          onChange={(event) => setLastName(event.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1 px-1">
        <label htmlFor="account-bio" className="flex items-baseline justify-between text-sm font-medium text-fg">
          <span>{t('settings.accountBio', 'Bio')}</span>
          <span className="text-xs font-normal text-muted">
            {t('settings.accountBioCount', '{{count}} Of {{max}}', { count: bio.length, max: PROFILE_BIO_MAX_LENGTH })}
          </span>
        </label>
        {bioSeed === null && !bioFailed ? (
          <Spinner inline size={16} label={t('settings.accountBioLoading', 'Loading Your Bio…')} />
        ) : (
          <textarea
            id="account-bio"
            className={`${inputClass} min-h-16 resize-y`}
            value={bio}
            maxLength={PROFILE_BIO_MAX_LENGTH}
            disabled={saving || bioFailed}
            onChange={(event) => setBio(event.target.value)}
          />
        )}
        <p className="text-xs text-muted">
          {bioFailed
            ? t('settings.accountBioUnavailable', 'Your Bio Could Not Be Read')
            : t('settings.accountBioHint', 'A Short Line About You, Shown On Your Profile')}
        </p>
      </div>
      <div className="flex flex-col gap-1 px-1">
        <label htmlFor="account-username" className="text-sm font-medium text-fg">
          {t('settings.accountUsername', 'Username')}
        </label>
        <input
          id="account-username"
          className={inputClass}
          value={username}
          maxLength={32}
          disabled={saving}
          aria-invalid={!usernameValid}
          onChange={(event) => setUsername(event.target.value)}
        />
        <p className="text-xs text-muted">
          {t('settings.accountUsernameHint', '5 To 32 Characters: Letters, Digits And Underscores. Leave Blank To Remove Your Username')}
        </p>
      </div>
      <div className="flex justify-end px-1">
        <Button onClick={() => void save()} disabled={!canSave}>
          {saving ? t('settings.accountSaving', 'Saving…') : t('settings.accountSave', 'Save Profile')}
        </Button>
      </div>
    </div>
  );
}
