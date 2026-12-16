import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import type { ChatDto, PeerId, PrivacyChoice, PrivacyKey, PrivacySettingsDto } from '../types';
import { Avatar } from './Avatar';
import { Button } from './Button';
import { Dialog } from './Dialog';
import { Icon } from './Icon';
import { PrivacyExceptionPicker } from './PrivacyExceptionPicker';
import { ChoiceGroup } from './SettingsRow';

/**
One privacy key's editor: the preset choice and the users excepted from
it in either direction. An overlay beside the settings screen, not a
history layer, like the topic and member dialogs.

The dialog holds a local draft seeded from the setting it opened with
and writes nothing until Save: the presets, both exception lists and
the picker all fold into the draft, Cancel discards it, and Save hands
the three pieces to `onSave` exactly once. The write itself is the
caller's — answer-first, through the privacy hook, whose refusal
rethrows through `onSave` for the section to toast while this dialog
stays open with the draft intact. The answered setting replaces the
section's row, and the section closes the dialog.

The preset labels are literal keys per choice (and per key) so the
catalogue scanner can see every one; the colour-swatch labels in the
appearance section follow the same rule.
*/

export function privacyKeyLabel(t: TFunction, key: PrivacyKey): string {
  switch (key) {
    case 'lastSeen': {
      return t('privacy.lastSeen', 'Last Seen And Online');
    }
    case 'profilePhoto': {
      return t('privacy.profilePhoto', 'Profile Photos');
    }
    case 'phoneNumber': {
      return t('privacy.phoneNumber', 'Phone Number');
    }
    case 'bio': {
      return t('privacy.bio', 'Bio');
    }
    case 'forwardedMessages': {
      return t('privacy.forwardedMessages', 'Forwarded Messages');
    }
    case 'voiceCalls': {
      return t('privacy.voiceCalls', 'Voice Calls');
    }
    case 'p2pCalls': {
      return t('privacy.p2pCalls', 'Peer-To-Peer Calls');
    }
    case 'groupInvites': {
      return t('privacy.groupInvites', 'Group Invites');
    }
  }
}

export function privacyChoiceLabel(t: TFunction, choice: PrivacyChoice): string {
  switch (choice) {
    case 'everyone': {
      return t('privacy.everyone', 'Everyone');
    }
    case 'contacts': {
      return t('privacy.contacts', 'My Contacts');
    }
    case 'nobody': {
      return t('privacy.nobody', 'Nobody');
    }
    case 'premium': {
      return t('privacy.premium', 'Premium Users');
    }
    case 'closeFriends': {
      return t('privacy.closeFriends', 'Close Friends');
    }
  }
}

const BASE_CHOICES: readonly PrivacyChoice[] = ['everyone', 'contacts', 'nobody', 'closeFriends'];

interface PrivacyKeyDialogProps {
  settings: PrivacySettingsDto;
  /**
  The hook is writing this key; Save disables while it runs.
  */
  saving: boolean;
  onSave: (choice: PrivacyChoice, allowUserIds: PeerId[], disallowUserIds: PeerId[]) => Promise<void>;
  onClose: () => void;
  returnFocus?: () => void;
}

export function PrivacyKeyDialog({ settings, saving, onSave, onClose, returnFocus }: PrivacyKeyDialogProps) {
  const { t } = useTranslation();
  const [choice, setChoice] = useState<PrivacyChoice>(settings.choice);
  const [allowUsers, setAllowUsers] = useState<ChatDto[]>(settings.allowUsers);
  const [disallowUsers, setDisallowUsers] = useState<ChatDto[]>(settings.disallowUsers);
  const [pickingFor, setPickingFor] = useState<'allow' | 'disallow' | null>(null);
  const [writing, setWriting] = useState(false);
  const writingRef = useRef(false);

  const busy = saving || writing;
  const choices: readonly PrivacyChoice[] = settings.key === 'groupInvites' ? [...BASE_CHOICES, 'premium'] : BASE_CHOICES;
  const unchanged =
    choice === settings.choice && sameUsers(allowUsers, settings.allowUsers) && sameUsers(disallowUsers, settings.disallowUsers);
  const takenIds = useMemo(() => {
    const taken = new Set<PeerId>();
    for (const user of allowUsers) taken.add(user.id);
    for (const user of disallowUsers) taken.add(user.id);
    return taken;
  }, [allowUsers, disallowUsers]);

  const save = (): void => {
    // Exactly once: the ref refuses a second press before the busy state
    // has re-rendered, and the hook refuses to fold a second answer in.
    if (writingRef.current || busy || unchanged) return;
    writingRef.current = true;
    setWriting(true);
    void onSave(
      choice,
      allowUsers.map((user) => user.id),
      disallowUsers.map((user) => user.id),
    )
      .catch(() => {
        // The section has toasted the refusal; the dialog stays open with
        // the draft exactly as the reader left it.
      })
      .finally(() => {
        writingRef.current = false;
        setWriting(false);
      });
  };

  const togglePicker = (list: 'allow' | 'disallow'): void => {
    setPickingFor((current) => (current === list ? null : list));
  };

  return (
    <Dialog
      title={privacyKeyLabel(t, settings.key)}
      className="max-w-[520px]"
      busy={busy}
      initialFocus="cancel"
      onClose={onClose}
      returnFocus={returnFocus}
      actions={
        <>
          <span data-dialog-cancel className="contents">
            <Button variant="text" className="min-w-[88px]" disabled={busy} onClick={onClose}>
              {t('common.cancel', 'Cancel')}
            </Button>
          </span>
          <Button className="min-w-[88px]" disabled={busy || unchanged} onClick={save}>
            {busy ? t('common.working', 'Working…') : t('common.save', 'Save')}
          </Button>
        </>
      }
    >
      <div className="flex max-h-[55dvh] flex-col gap-4 overflow-y-auto pr-1">
        <ChoiceGroup
          label={privacyKeyLabel(t, settings.key)}
          value={choice}
          options={choices.map((value) => ({ value, label: privacyChoiceLabel(t, value) }))}
          disabled={busy}
          onChange={setChoice}
        />
        <ExceptionList
          heading={t('privacy.alwaysAllow', 'Always Allow')}
          emptyHint={t('privacy.emptyAllowHint', 'No Exceptions Yet. Add People Who May Still See This.')}
          users={allowUsers}
          busy={busy}
          pickerOpen={pickingFor === 'allow'}
          onTogglePicker={() => togglePicker('allow')}
          onRemove={(user) => setAllowUsers((current) => current.filter((entry) => entry.id !== user.id))}
        />
        {pickingFor === 'allow' ? (
          <PrivacyExceptionPicker
            takenIds={takenIds}
            onPick={(person) => setAllowUsers((current) => (takenIds.has(person.id) ? current : [...current, person]))}
            onClose={() => setPickingFor(null)}
          />
        ) : null}
        <ExceptionList
          heading={t('privacy.neverAllow', 'Never Allow')}
          emptyHint={t('privacy.emptyDisallowHint', 'No Exceptions Yet. Add People Who Must Never See This.')}
          users={disallowUsers}
          busy={busy}
          pickerOpen={pickingFor === 'disallow'}
          onTogglePicker={() => togglePicker('disallow')}
          onRemove={(user) => setDisallowUsers((current) => current.filter((entry) => entry.id !== user.id))}
        />
        {pickingFor === 'disallow' ? (
          <PrivacyExceptionPicker
            takenIds={takenIds}
            onPick={(person) => setDisallowUsers((current) => (takenIds.has(person.id) ? current : [...current, person]))}
            onClose={() => setPickingFor(null)}
          />
        ) : null}
      </div>
    </Dialog>
  );
}

function sameUsers(left: readonly ChatDto[], right: readonly ChatDto[]): boolean {
  return left.length === right.length && left.every((user) => right.some((entry) => entry.id === user.id));
}

interface ExceptionListProps {
  heading: string;
  emptyHint: string;
  users: ChatDto[];
  busy: boolean;
  pickerOpen: boolean;
  onTogglePicker: () => void;
  onRemove: (user: ChatDto) => void;
}

/**
One exception direction: its heading and Add affordance, then the
excepted people as avatar rows with a remove button each, or the muted
hint when nobody is excepted yet.
*/
function ExceptionList({ heading, emptyHint, users, busy, pickerOpen, onTogglePicker, onRemove }: ExceptionListProps) {
  const { t } = useTranslation();
  return (
    <section className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium text-fg">{heading}</h3>
        <Button variant="text" className="min-h-8 shrink-0 px-3" disabled={busy} aria-expanded={pickerOpen} onClick={onTogglePicker}>
          <Icon name="plus" size={16} />
          {t('privacy.addException', 'Add Exception')}
        </Button>
      </div>
      {users.length === 0 ? (
        <p className="text-sm text-muted">{emptyHint}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {users.map((user) => (
            <li key={user.id} className="flex items-center gap-3 rounded-lg bg-panel-2 px-2 py-1.5">
              <Avatar chatId={user.id} photo={user.photo} title={user.title} kind={user.kind} small />
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-fg">{user.title}</span>
              <button
                type="button"
                className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-panel hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:opacity-40"
                aria-label={t('a11y.removeExceptionPerson', 'Remove {{name}}', { name: user.title })}
                disabled={busy}
                onClick={() => onRemove(user)}
              >
                <Icon name="close" size={18} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
