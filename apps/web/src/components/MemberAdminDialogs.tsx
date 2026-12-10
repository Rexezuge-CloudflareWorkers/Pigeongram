import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { setChatMemberRestricted, setChatMemberRole } from '../api';
import { failureText } from '../failure';
import type { ChatAdminRightsDto, ChatMemberDto, ChatMemberPermissionsDto, PeerId } from '../types';
import { Button } from './Button';
import { Checkbox } from './Checkbox';
import { Dialog } from './Dialog';
import { Icon } from './Icon';

/**
The member-management dialogs behind the member list's row actions.

Each dialog owns its write: it mounts from one member row, settles against
the bridge itself, and reports through `onSaved` (the list refolds from
the engine's echo) or `onError` (the shell's toast). None of them is
optimistic — a promotion that Telegram refuses must not repaint as done,
the same answer-first rule as leaving a chat.
*/

interface MemberDialogProps {
  chatId: PeerId;
  member: ChatMemberDto;
  onClose: () => void;
  onSaved: () => void;
  onError: (message: string) => void;
  returnFocus: () => void;
}

const RIGHTS_FIELDS: readonly (keyof ChatAdminRightsDto)[] = [
  'changeInfo',
  'deleteMessages',
  'pinMessages',
  'banUsers',
  'addAdmins',
  'anonymous',
];

const PERMISSION_FIELDS: readonly (keyof ChatMemberPermissionsDto)[] = [
  'sendMessages',
  'sendMedia',
  'sendStickers',
  'sendPolls',
  'embedLinks',
  'changeInfo',
  'inviteUsers',
  'pinMessages',
  'sendReactions',
];

/**
The rights a fresh promotion starts from when the member carries none.
*/
const DEFAULT_PROMOTE_RIGHTS: ChatAdminRightsDto = {
  changeInfo: false,
  deleteMessages: true,
  pinMessages: true,
  banUsers: false,
  addAdmins: false,
  anonymous: false,
};

/**
The restriction a fresh restrict starts from: text muted, the rest kept.
*/
const DEFAULT_PERMISSIONS: ChatMemberPermissionsDto = {
  sendMessages: false,
  sendMedia: true,
  sendStickers: true,
  sendPolls: true,
  embedLinks: true,
  changeInfo: true,
  inviteUsers: true,
  pinMessages: true,
  sendReactions: true,
};

/**
Telegram's cap on a custom title (rank), in characters.
*/
const RANK_MAX_LENGTH = 16;

function rightsLabel(t: TFunction, field: keyof ChatAdminRightsDto): string {
  switch (field) {
    case 'changeInfo': {
      return t('members.rightsChangeInfo', 'Change Group Info');
    }
    case 'deleteMessages': {
      return t('members.rightsDeleteMessages', 'Delete Messages');
    }
    case 'pinMessages': {
      return t('members.rightsPinMessages', 'Pin Messages');
    }
    case 'banUsers': {
      return t('members.rightsBanUsers', 'Ban Users');
    }
    case 'addAdmins': {
      return t('members.rightsAddAdmins', 'Add New Admins');
    }
    case 'anonymous': {
      return t('members.rightsAnonymous', 'Send Anonymously');
    }
  }
}

function permissionLabel(t: TFunction, field: keyof ChatMemberPermissionsDto): string {
  switch (field) {
    case 'sendMessages': {
      return t('members.permSendMessages', 'Send Messages');
    }
    case 'sendMedia': {
      return t('members.permSendMedia', 'Send Media');
    }
    case 'sendStickers': {
      return t('members.permSendStickers', 'Send Stickers');
    }
    case 'sendPolls': {
      return t('members.permSendPolls', 'Send Polls');
    }
    case 'embedLinks': {
      return t('members.permEmbedLinks', 'Embed Links');
    }
    case 'changeInfo': {
      return t('members.permChangeInfo', 'Change Group Info');
    }
    case 'inviteUsers': {
      return t('members.permInviteUsers', 'Invite Users');
    }
    case 'pinMessages': {
      return t('members.permPinMessages', 'Pin Messages');
    }
    case 'sendReactions': {
      return t('members.permReactions', 'Send Reactions');
    }
  }
}

const inputClass =
  'w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-fg outline-none focus-visible:border-accent disabled:opacity-50';

/**
Promotes a member to administrator with the chosen rights and custom
title, or edits a sitting administrator's rights in place. Both are the
one role write; the dialog only differs in its starting point.
*/
export function PromoteMemberDialog({ chatId, member, onClose, onSaved, onError, returnFocus }: MemberDialogProps) {
  const { t } = useTranslation();
  const [rights, setRights] = useState<ChatAdminRightsDto>(member.adminRights ?? DEFAULT_PROMOTE_RIGHTS);
  const [rank, setRank] = useState(member.rank ?? '');
  const [saving, setSaving] = useState(false);

  const save = (): void => {
    setSaving(true);
    void setChatMemberRole({ chatId, userId: member.peer.id, admin: true, rights, rank: rank.trim() })
      .then(() => {
        onSaved();
        onClose();
      })
      .catch((failure: unknown) => {
        setSaving(false);
        onError(failureText(failure));
      });
  };

  return (
    <Dialog
      title={t('members.promoteTitle', 'Promote {{name}} To Admin?', { name: member.peer.title })}
      className="max-w-[420px]"
      busy={saving}
      onClose={onClose}
      returnFocus={returnFocus}
      actions={
        <>
          <Button variant="text" onClick={onClose} data-dialog-cancel>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button onClick={save} disabled={saving}>
            {t('common.save', 'Save')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-1">
        {RIGHTS_FIELDS.map((field) => (
          <label
            key={field}
            className="flex min-h-11 items-center gap-3 rounded-lg px-3 text-left font-medium text-on-surface transition-colors hover:bg-panel"
          >
            <Checkbox
              checked={rights[field]}
              disabled={saving}
              onChange={(event) => setRights((current) => ({ ...current, [field]: event.target.checked }))}
            />
            <span>{rightsLabel(t, field)}</span>
          </label>
        ))}
      </div>
      <div className="mt-4 flex flex-col gap-1">
        <label htmlFor="member-rank" className="flex items-baseline justify-between text-sm font-medium text-fg">
          <span>{t('members.rank', 'Custom Title')}</span>
          <span className="text-xs font-normal text-muted">
            {t('profile.chatTitleCount', '{{count}} Of {{max}}', { count: rank.length, max: RANK_MAX_LENGTH })}
          </span>
        </label>
        <input
          id="member-rank"
          className={inputClass}
          value={rank}
          maxLength={RANK_MAX_LENGTH}
          disabled={saving}
          onChange={(event) => setRank(event.target.value)}
        />
      </div>
    </Dialog>
  );
}

/**
Restricts a member to the chosen permissions: every unchecked box is a
capability the member loses, saved as one restriction record.
*/
export function RestrictMemberDialog({ chatId, member, onClose, onSaved, onError, returnFocus }: MemberDialogProps) {
  const { t } = useTranslation();
  const [permissions, setPermissions] = useState<ChatMemberPermissionsDto>(member.permissions ?? DEFAULT_PERMISSIONS);
  const [saving, setSaving] = useState(false);

  const save = (): void => {
    setSaving(true);
    void setChatMemberRestricted({ chatId, userId: member.peer.id, restricted: true, permissions })
      .then(() => {
        onSaved();
        onClose();
      })
      .catch((failure: unknown) => {
        setSaving(false);
        onError(failureText(failure));
      });
  };

  return (
    <Dialog
      title={t('members.restrictTitle', 'Restrict {{name}}?', { name: member.peer.title })}
      className="max-w-[420px]"
      busy={saving}
      onClose={onClose}
      returnFocus={returnFocus}
      actions={
        <>
          <Button variant="text" onClick={onClose} data-dialog-cancel>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button onClick={save} disabled={saving}>
            {t('common.save', 'Save')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-1">
        {PERMISSION_FIELDS.map((field) => (
          <label
            key={field}
            className="flex min-h-11 items-center gap-3 rounded-lg px-3 text-left font-medium text-on-surface transition-colors hover:bg-panel"
          >
            <Checkbox
              checked={permissions[field]}
              disabled={saving}
              onChange={(event) => setPermissions((current) => ({ ...current, [field]: event.target.checked }))}
            />
            <span>{permissionLabel(t, field)}</span>
          </label>
        ))}
      </div>
    </Dialog>
  );
}

/**
What the actions list can ask its parent to open next.
*/
export type MemberActionIntent = 'promote' | 'demote' | 'restrict' | 'unrestrict' | 'ban' | 'unban' | 'kick';

interface MemberActionsDialogProps {
  member: ChatMemberDto;
  onClose: () => void;
  onIntent: (intent: MemberActionIntent) => void;
  returnFocus: () => void;
}

interface ActionRow {
  intent: MemberActionIntent;
  label: string;
  icon: 'person' | 'block' | 'delete';
  danger?: boolean;
}

/**
The row's action list: the member writes this row may be offered, one
button each. Which rows appear is the parent's call (it knows the
account's standing); this dialog only lays them out and names them.
*/
export function MemberActionsDialog({ member, onClose, onIntent, returnFocus }: MemberActionsDialogProps) {
  const { t } = useTranslation();
  const roleRows: ActionRow[] =
    member.role === 'admin'
      ? [
          { intent: 'promote', label: t('members.editAdmin', 'Edit Admin Rights'), icon: 'person' },
          { intent: 'demote', label: t('members.demote', 'Demote To Member'), icon: 'person' },
        ]
      : [{ intent: 'promote', label: t('members.promote', 'Promote To Admin'), icon: 'person' }];
  const restrictRows: ActionRow[] =
    member.role === 'restricted'
      ? [
          { intent: 'restrict', label: t('members.editRestrictions', 'Edit Restrictions'), icon: 'person' },
          { intent: 'unrestrict', label: t('members.unrestrict', 'Remove Restrictions'), icon: 'person' },
        ]
      : member.role === 'admin'
        ? []
        : [{ intent: 'restrict', label: t('members.restrict', 'Restrict Member'), icon: 'person' }];
  const rows: ActionRow[] =
    member.role === 'banned'
      ? [{ intent: 'unban', label: t('members.unban', 'Unban Member'), icon: 'person' }]
      : [
          ...roleRows,
          ...restrictRows,
          { intent: 'ban', label: t('members.ban', 'Ban Member'), icon: 'block', danger: true },
          { intent: 'kick', label: t('members.kick', 'Remove From Group'), icon: 'delete', danger: true },
        ];
  return (
    <Dialog
      title={member.peer.title}
      className="max-w-[380px]"
      onClose={onClose}
      returnFocus={returnFocus}
      actions={
        <Button variant="text" onClick={onClose} data-dialog-cancel>
          {t('common.cancel', 'Cancel')}
        </Button>
      }
    >
      <div className="flex flex-col gap-1">
        {rows.map((row) => (
          <button
            key={row.intent}
            type="button"
            onClick={() => onIntent(row.intent)}
            className={`flex min-h-11 items-center gap-3 rounded-lg px-3 text-left font-medium transition-colors hover:bg-panel focus-visible:bg-panel focus-visible:outline-none ${
              row.danger ? 'text-danger' : 'text-on-surface'
            }`}
          >
            <Icon name={row.icon} />
            <span>{row.label}</span>
          </button>
        ))}
      </div>
    </Dialog>
  );
}
