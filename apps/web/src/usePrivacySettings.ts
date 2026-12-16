import { useCallback, useEffect, useRef, useState } from 'react';
import { PRIVACY_KEYS, fetchPrivacySettings, getPrivacy, setPrivacy } from './api';
import { failureText } from './failure';
import type { PeerId, PrivacyChoice, PrivacyKey, PrivacySettingsDto } from './types';

/**
The privacy section's controller: every key's setting, read once in one
batch, and rewritten one key at a time.

The state is memory-only, with no IndexedDB kind: a privacy setting is
security state, and a stale exception list served from disk would
misstate who can reach this account — the same reasoning that keeps
the authorizations list (and the member and topic lists) out of the
cache. Nothing here paints before the bridge answers.

`loading` is derived from having no answer yet, per key: a key whose
entry is still empty (no settings, no error) is loading, a key with an
error and no settings is not, and the section's overall `loading` is
true only while the first batch has not landed at all — the
authorizations controller's rule, adapted to eight independent keys.
A reload that fails over a setting already on screen keeps that
setting and reports the error beside it, so a row never blanks over a
retry.
*/

export interface PrivacyKeyState {
  settings: PrivacySettingsDto | null;
  error: string | null;
}

type PrivacySettingsByKey = Record<PrivacyKey, PrivacyKeyState>;

export interface PrivacySettingsController {
  /**
  Every key's latest answer, keyed by the key itself. A key that has not
  been answered yet carries neither a setting nor an error.
  */
  byKey: PrivacySettingsByKey;
  /**
  The first batch has not landed yet.
  */
  loading: boolean;
  /**
  The key whose write is in flight, or null. The dialog disables Save
  while its own key is the one being written.
  */
  savingKey: PrivacyKey | null;
  /**
  Re-reads one key — the failed row's retry.
  */
  reloadKey: (key: PrivacyKey) => Promise<void>;
  /**
  Rewrites one key and folds the answered setting over its row. A refusal
  rethrows with the previous state intact, for the section to toast.
  */
  save: (key: PrivacyKey, choice: PrivacyChoice, allowUserIds: PeerId[], disallowUserIds: PeerId[]) => Promise<PrivacySettingsDto>;
}

const emptyEntry = (): PrivacyKeyState => ({ settings: null, error: null });

const emptyByKey = (): PrivacySettingsByKey => {
  const byKey = {} as PrivacySettingsByKey;
  for (const key of PRIVACY_KEYS) byKey[key] = emptyEntry();
  return byKey;
};

export function usePrivacySettings(): PrivacySettingsController {
  const [byKey, setByKey] = useState<PrivacySettingsByKey | null>(null);
  const [savingKey, setSavingKey] = useState<PrivacyKey | null>(null);
  // One ticket per key: a reload overtaken by a newer reload (or a save)
  // must not put its slower answer over the fresher one.
  const sequences = useRef<Partial<Record<PrivacyKey, number>>>({});

  const nextTicket = useCallback((key: PrivacyKey): number => {
    const ticket = (sequences.current[key] ?? 0) + 1;
    sequences.current[key] = ticket;
    return ticket;
  }, []);

  useEffect(() => {
    // The batch's answer lands per key only if no reload or save for that
    // key has moved past the ticket taken here.
    const tickets = new Map<PrivacyKey, number>(PRIVACY_KEYS.map((key) => [key, nextTicket(key)]));
    void fetchPrivacySettings()
      .then((entries) => {
        setByKey((previous) => {
          const next: PrivacySettingsByKey = { ...(previous ?? emptyByKey()) };
          for (const entry of entries) {
            if (sequences.current[entry.key] !== tickets.get(entry.key)) continue;
            next[entry.key] = { settings: entry.settings, error: entry.error };
          }
          return next;
        });
      })
      .catch((failure: unknown) => {
        // `fetchPrivacySettings` captures its failures per key and does
        // not reject; this only guards a reader that stopped honouring
        // that, so the section still lands on per-key errors.
        setByKey((previous) => {
          const next: PrivacySettingsByKey = { ...(previous ?? emptyByKey()) };
          for (const key of PRIVACY_KEYS) {
            if (sequences.current[key] !== tickets.get(key)) continue;
            next[key] = { settings: next[key].settings, error: failureText(failure) };
          }
          return { ...next };
        });
      });
  }, [nextTicket]);

  const reloadKey = useCallback(
    async (key: PrivacyKey): Promise<void> => {
      const ticket = nextTicket(key);
      try {
        const settings = await getPrivacy(key);
        if (sequences.current[key] !== ticket) return;
        setByKey((previous) => ({ ...(previous ?? emptyByKey()), [key]: { settings, error: null } }));
      } catch (failure: unknown) {
        if (sequences.current[key] !== ticket) return;
        // A failed reload keeps whatever setting was already on screen.
        setByKey((previous) => {
          const current = previous ?? emptyByKey();
          return { ...current, [key]: { settings: current[key].settings, error: failureText(failure) } };
        });
      }
    },
    [nextTicket],
  );

  const save = useCallback(
    async (key: PrivacyKey, choice: PrivacyChoice, allowUserIds: PeerId[], disallowUserIds: PeerId[]): Promise<PrivacySettingsDto> => {
      const ticket = nextTicket(key);
      setSavingKey(key);
      try {
        const settings = await setPrivacy({ key, choice, allowUserIds, disallowUserIds });
        if (sequences.current[key] === ticket) {
          setByKey((previous) => ({ ...(previous ?? emptyByKey()), [key]: { settings, error: null } }));
        }
        return settings;
      } finally {
        setSavingKey(null);
      }
    },
    [nextTicket],
  );

  return {
    byKey: byKey ?? emptyByKey(),
    loading: byKey === null,
    savingKey,
    reloadKey,
    save,
  };
}
