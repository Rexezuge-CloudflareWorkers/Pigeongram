import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import type { SettingsSection } from '../routes';
import { Icon } from './Icon';
import { AppearanceSection, DataSaverSection, NotificationsSection, SETTINGS_SECTION_ROWS, SettingsIndex } from './SettingsSections';
import { AccountSection } from './AccountSection';
import { PrivacySection } from './PrivacySection';
import { SessionsSection } from './SessionsSection';
import { StorageSection } from './StorageSection';
import type { MeDto } from '../types';
import { useMediaQuery } from './useMediaQuery';
import type { Contrast, Seed } from './useDynamicColor';

/**
The settings screen.

It is an overlay, not a modal: it covers the shell but the thread and the
sidebar stay mounted underneath, so stepping back returns to the same scroll
position and the same loaded window. The route names the screen
(`/settings`, `/settings/<section>`), so the back gesture, a reload and the
Android shell all step through it the same way.

Two navigations, one screen. At 900px and up a rail lists the sections and
the chosen one fills the pane — a tab switch, so the rail replaces the entry
and leaving settings stays one press. Narrower than that the index is the
screen: a section is pushed, and back returns to the list of sections, which
is what a phone reader expects.
*/

const DESKTOP_QUERY = '(min-width: 900px)';

interface SettingsScreenProps {
  /**
  The route's section, or null on the index.
  */
  section: SettingsSection | null;
  /**
  The signed-in account, for the account section's profile form.
  */
  me: MeDto | null;
  onMeChange: (me: MeDto) => void;
  theme: 'dark' | 'light';
  onSetTheme: (theme: 'dark' | 'light') => void;
  seed: Seed;
  onSetSeed: (seed: Seed) => void;
  contrast: Contrast;
  onSetContrast: (contrast: Contrast) => void;
  onOpenSection: (section: SettingsSection, options?: { replace?: boolean }) => void;
  onClose: () => void;
  /**
  Shows a setting failure in the app's failure toast.
  */
  onError: (message: string) => void;
  /**
  Shows an outcome (a cleared cache) in the app's notice toast.
  */
  onNotice: (text: string) => void;
  /**
  Whether the screen is animating out; the shell keeps it mounted (through
  `Presence`) for the exit beat, which mirrors the last travel direction.
  */
  exiting?: boolean;
}

type SettingsDirection = 'forward' | 'back' | 'tab';

export function SettingsScreen({
  section,
  me,
  onMeChange,
  theme,
  onSetTheme,
  seed,
  onSetSeed,
  contrast,
  onSetContrast,
  onOpenSection,
  onClose,
  onError,
  onNotice,
  exiting = false,
}: SettingsScreenProps) {
  const { t } = useTranslation();
  const desktop = useMediaQuery(DESKTOP_QUERY);
  // The desktop rail never sits on the index: its default is the first section.
  const active: SettingsSection | null = desktop ? (section ?? 'appearance') : section;
  // Travel direction for the entrance/exit choreography (motion-overlay.css):
  // the narrow layout pushes a section in (`forward`) and pops back to the
  // index (`back`); the wide rail only ever switches tabs. A breakpoint
  // crossing changes `active` without the reader travelling anywhere, so it
  // reads as a tab switch. Tracked during render, like `Presence`, so the
  // class is right on the first paint of the new level.
  const [tracked, setTracked] = useState<{ active: SettingsSection | null; desktop: boolean; direction: SettingsDirection }>({
    active,
    desktop,
    direction: 'forward',
  });
  if (tracked.active !== active || tracked.desktop !== desktop) {
    const direction: SettingsDirection =
      tracked.desktop !== desktop || desktop ? 'tab' : tracked.active === null ? 'forward' : active === null ? 'back' : 'tab';
    setTracked({ active, desktop, direction });
  }
  const direction = tracked.direction;

  const headingRef = useRef<HTMLHeadingElement>(null);
  const rowRefs = useRef(new Map<SettingsSection, HTMLButtonElement>());
  const railRefs = useRef(new Map<SettingsSection, HTMLButtonElement>());
  const previousRef = useRef<SettingsSection | null>(null);
  const enteredRef = useRef(false);

  // Focus follows the level: opening a section moves focus to its heading (so
  // a screen reader announces it), and coming back to the index returns focus
  // to the row that was pressed. On the wide layout the rail is a tab switch,
  // so focus stays on the rail item. Entry is the same rule: the screen takes
  // focus rather than leaving it on the menu control that opened it.
  useEffect(() => {
    const first = !enteredRef.current;
    enteredRef.current = true;
    const previous = previousRef.current;
    previousRef.current = active;

    if (desktop) {
      if (first || active !== previous) railRefs.current.get(active ?? 'appearance')?.focus();
      return;
    }
    if (active !== null) {
      headingRef.current?.focus();
      return;
    }
    if (first) {
      headingRef.current?.focus();
      return;
    }
    if (previous !== null) rowRefs.current.get(previous)?.focus();
  }, [active, desktop]);

  // Escape is the back button, the same as the header's arrow.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      onClose();
    };
    addEventListener('keydown', onKeyDown);
    return () => removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      role="region"
      aria-label={t('settings.title', 'Settings')}
      data-testid="settings-screen"
      data-direction={direction}
      className={`settings-screen fixed inset-x-0 top-0 z-30 flex h-[100dvh] max-h-[var(--app-height,100dvh)] flex-col bg-surface text-on-surface${exiting ? ' is-exiting' : ''}`}
    >
      <div className={`flex min-h-0 flex-1 ${desktop ? 'flex-row' : 'flex-col'}`}>
        {desktop ? (
          <SettingsRail
            active={active}
            onOpenSection={onOpenSection}
            onClose={onClose}
            buttonRef={(id, element) => {
              if (element === null) railRefs.current.delete(id);
              else railRefs.current.set(id, element);
            }}
          />
        ) : null}
        {/* Keyed by level so each navigation replays its directional entrance;
            remounting the column also resettles its scroll at the new level's top. */}
        <div
          key={`${desktop ? 'desktop' : 'mobile'}:${active ?? 'index'}`}
          className={`settings-nav-${direction} flex min-h-0 min-w-0 flex-1 flex-col`}
        >
          {desktop ? null : <MobileHeader title={settingsLabel(t, active)} onClose={onClose} headingRef={headingRef} />}
          <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <div className="mx-auto flex w-full max-w-[640px] flex-col gap-4 p-4">
              {desktop && active !== null ? <h2 className="px-1 text-title-lg font-semibold">{settingsLabel(t, active)}</h2> : null}
              {/* One grouped card per screen: the rows sit on a container tone, not the page. */}
              <div className="rounded-xl bg-surface-container px-3 py-1 shadow-elevation-1">
                {active === null ? (
                  <SettingsIndex
                    onOpen={(next) => onOpenSection(next)}
                    rowRef={(id, element) => {
                      if (element === null) rowRefs.current.delete(id);
                      else rowRefs.current.set(id, element);
                    }}
                  />
                ) : (
                  <SettingsSectionBody
                    section={active}
                    me={me}
                    onMeChange={onMeChange}
                    theme={theme}
                    onSetTheme={onSetTheme}
                    seed={seed}
                    onSetSeed={onSetSeed}
                    contrast={contrast}
                    onSetContrast={onSetContrast}
                    onError={onError}
                    onNotice={onNotice}
                  />
                )}
              </div>
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}

interface SettingsRailProps {
  active: SettingsSection | null;
  onOpenSection: (section: SettingsSection, options?: { replace?: boolean }) => void;
  onClose: () => void;
  /**
  Hands back each section's button, so entry can put focus on the rail item
  rather than leaving it on the menu control that opened the screen.
  */
  buttonRef?: (section: SettingsSection, element: HTMLButtonElement | null) => void;
}

/**
The wide window's navigation: a persistent rail beside the section, in the
shape of Telegram's own settings. Choosing a section replaces the history
entry, so leaving settings is one back press however many sections were read.
*/
function SettingsRail({ active, onOpenSection, onClose, buttonRef }: SettingsRailProps) {
  const { t } = useTranslation();
  return (
    <nav aria-label={t('settings.title', 'Settings')} className="flex w-[260px] shrink-0 flex-col border-r border-line p-3">
      <header className="flex min-h-12 items-center gap-2 px-1">
        <button
          type="button"
          onClick={onClose}
          aria-label={t('common.back', 'Back')}
          className="inline-flex size-10 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-panel-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <Icon name="arrow-left" />
        </button>
        <h1 className="truncate text-lg font-semibold">{t('settings.title', 'Settings')}</h1>
      </header>
      <ul className="mt-2 flex flex-col gap-0.5">
        {SETTINGS_SECTION_ROWS.map((row) => (
          <li key={row.id}>
            <button
              type="button"
              ref={buttonRef === undefined ? undefined : (element) => buttonRef(row.id, element)}
              aria-current={active === row.id ? 'page' : undefined}
              onClick={() => onOpenSection(row.id, { replace: true })}
              className={`flex min-h-12 w-full items-center gap-3 rounded-full px-3 text-left font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                active === row.id ? 'bg-secondary-container text-on-secondary-container' : 'text-muted hover:bg-panel-2 hover:text-fg'
              }`}
            >
              <Icon name={row.icon} size={20} className="shrink-0" />
              <span className="truncate">{row.label(t)}</span>
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

interface MobileHeaderProps {
  title: string;
  onClose: () => void;
  /**
  The screen's heading, focused when the screen opens and when a section is
  entered. Every level of the narrow layout has one, so focus always has the
  same target.
  */
  headingRef: React.RefObject<HTMLHeadingElement | null>;
}

/**
The narrow window's header: back, then the level's title. The title is the
screen's heading, and the level focus moves to.
*/
function MobileHeader({ title, onClose, headingRef }: MobileHeaderProps) {
  const { t } = useTranslation();
  return (
    <header className="flex min-h-14 shrink-0 items-center gap-2 border-b border-line px-2">
      <button
        type="button"
        onClick={onClose}
        aria-label={t('common.back', 'Back')}
        className="inline-flex size-10 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-panel-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <Icon name="arrow-left" />
      </button>
      <h1 ref={headingRef} tabIndex={-1} className="truncate text-lg font-semibold outline-none">
        {title}
      </h1>
    </header>
  );
}

interface SettingsSectionBodyProps {
  section: SettingsSection;
  me: MeDto | null;
  onMeChange: (me: MeDto) => void;
  theme: 'dark' | 'light';
  onSetTheme: (theme: 'dark' | 'light') => void;
  seed: Seed;
  onSetSeed: (seed: Seed) => void;
  contrast: Contrast;
  onSetContrast: (contrast: Contrast) => void;
  onError: (message: string) => void;
  onNotice: (text: string) => void;
}

function SettingsSectionBody({
  section,
  me,
  onMeChange,
  theme,
  onSetTheme,
  seed,
  onSetSeed,
  contrast,
  onSetContrast,
  onError,
  onNotice,
}: SettingsSectionBodyProps) {
  switch (section) {
    case 'account': {
      // No account, no form: the shell only mounts settings signed in, so
      // a null here is the boot paint before the identity read lands.
      return me === null ? null : <AccountSection me={me} onMeChange={onMeChange} onError={onError} onNotice={onNotice} />;
    }
    case 'privacy': {
      return <PrivacySection onError={onError} onNotice={onNotice} />;
    }
    case 'appearance': {
      return (
        <AppearanceSection
          theme={theme}
          onSetTheme={onSetTheme}
          seed={seed}
          onSetSeed={onSetSeed}
          contrast={contrast}
          onSetContrast={onSetContrast}
        />
      );
    }
    case 'notifications': {
      return <NotificationsSection onError={onError} />;
    }
    case 'data': {
      return <DataSaverSection />;
    }
    case 'storage': {
      return <StorageSection onNotice={onNotice} />;
    }
    case 'sessions': {
      return <SessionsSection onError={onError} onNotice={onNotice} />;
    }
  }
}

function settingsLabel(t: TFunction, section: SettingsSection | null): string {
  switch (section) {
    case 'account': {
      return t('settings.account', 'Account');
    }
    case 'privacy': {
      return t('settings.privacy', 'Privacy');
    }
    case 'appearance': {
      return t('settings.appearance', 'Appearance');
    }
    case 'notifications': {
      return t('settings.notifications', 'Notifications');
    }
    case 'data': {
      return t('settings.dataSaver', 'Data Saver');
    }
    case 'storage': {
      return t('settings.storage', 'Storage');
    }
    case 'sessions': {
      return t('settings.sessions', 'Active Sessions');
    }
    case null: {
      return t('settings.title', 'Settings');
    }
  }
}
