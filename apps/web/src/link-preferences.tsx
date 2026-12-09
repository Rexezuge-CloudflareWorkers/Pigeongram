import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';

/**
The reader's choice about external links: whether opening an HTTP(S) link
that leaves Telegram asks first.

It is a device choice, like the theme and the data-saver switches, so it
lives in `localStorage` under one key and never reaches the engine. The
default is to ask: a link in a message is somebody else's navigation
instruction, and the dialog is where the reader sees where it actually
goes. The choices are read through a context because the prompt hook that
consumes them sits in the signed-in shell while the switch sits in
Settings, and threading a prop through every screen would couple them all
to a preference only a few use.
*/

export interface LinkPreferenceControls {
  /**
  Ask before opening an HTTP(S) link outside the Telegram hosts.
  */
  confirmExternalLinks: boolean;
  setConfirmExternalLinks: (enabled: boolean) => void;
}

const DEFAULT_LINK_PREFERENCES: LinkPreferenceControls = {
  confirmExternalLinks: true,
  setConfirmExternalLinks: () => {
    /*
    The default provider-less state: controls report, nothing persists.
    */
  },
};

const STORAGE_KEY = 'pigeongram-link-preferences';

function parsePreferences(raw: string): boolean {
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return DEFAULT_LINK_PREFERENCES.confirmExternalLinks;
    const stored = (value as Record<string, unknown>).confirmExternalLinks;
    return typeof stored === 'boolean' ? stored : DEFAULT_LINK_PREFERENCES.confirmExternalLinks;
  } catch {
    return DEFAULT_LINK_PREFERENCES.confirmExternalLinks;
  }
}

/**
The link preferences and their setter, read once from `localStorage`
(falling back to asking) and written back on every change.
*/
export function useLinkPreferences(): LinkPreferenceControls {
  const [confirmExternalLinks, setConfirmExternalLinksState] = useState<boolean>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored !== null) return parsePreferences(stored);
    } catch {
      /*
      non-blocking
      */
    }
    return DEFAULT_LINK_PREFERENCES.confirmExternalLinks;
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ confirmExternalLinks }));
    } catch {
      /*
      non-blocking
      */
    }
  }, [confirmExternalLinks]);

  const setConfirmExternalLinks = useCallback((enabled: boolean): void => {
    setConfirmExternalLinksState(enabled);
  }, []);

  return { confirmExternalLinks, setConfirmExternalLinks };
}

const LinkPreferencesContext = createContext<LinkPreferenceControls>(DEFAULT_LINK_PREFERENCES);

/**
Hands the current choices and their setter to the app. The default value is
"ask first", so a component rendered on its own (a test, a screen outside
the signed-in shell) still confirms an external link rather than opening
it silently.
*/
export function LinkPreferencesProvider({ value, children }: { value: LinkPreferenceControls; children: ReactNode }) {
  return <LinkPreferencesContext.Provider value={value}>{children}</LinkPreferencesContext.Provider>;
}

/**
Whether an external link asks first, for the prompt hook that owns the
dialog.
*/
export function useConfirmExternalLinks(): boolean {
  return useContext(LinkPreferencesContext).confirmExternalLinks;
}

/**
The choices and the setter, for the settings screen.
*/
export function useLinkPreferenceControls(): LinkPreferenceControls {
  return useContext(LinkPreferencesContext);
}
