import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsScreen } from '../../apps/web/src/components/SettingsScreen';
import { DEFAULT_PREFERENCES } from '../../apps/web/src/cache/preferences';
import { setCachePreferences } from '../../apps/web/src/cache/settings';
import { DataSaverProvider } from '../../apps/web/src/data-saver';
import type { DataSaverControls, DataSaverSettings } from '../../apps/web/src/data-saver';
import type { SettingsSection } from '../../apps/web/src/routes';

/**
The settings screen: one route and two navigations. Under 900px the index is
the screen and a section is pushed; at 900px and up a rail lists the sections
and the chosen one fills the pane. jsdom has no `matchMedia`, so the suite
stubs the wide query where it needs the rail.
*/

const ALL_ON: DataSaverSettings = {
  loadAvatars: true,
  loadPreviews: true,
  loadMedia: true,
  animateMedia: true,
  loadPinnedMessages: true,
};

afterEach(cleanup);

/**
Puts the narrow layout (the default when `matchMedia` is absent) back.
*/
beforeEach(() => {
  Reflect.deleteProperty(globalThis, 'matchMedia');
  setCachePreferences(DEFAULT_PREFERENCES);
});

function stubWide(): void {
  Object.defineProperty(globalThis, 'matchMedia', {
    configurable: true,
    value: (query: string) => ({
      media: query,
      matches: query.includes('min-width'),
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

function renderSettings(
  overrides: Partial<Parameters<typeof SettingsScreen>[0]> = {},
  dataSaver?: DataSaverControls,
): ReturnType<typeof render> {
  const screenBody = (
    <SettingsScreen
      section={null}
      me={null}
      onMeChange={() => {}}
      theme="dark"
      onSetTheme={() => {}}
      seed="telegram"
      onSetSeed={() => {}}
      contrast="standard"
      onSetContrast={() => {}}
      onOpenSection={() => {}}
      onClose={() => {}}
      onError={() => {}}
      onNotice={() => {}}
      {...overrides}
    />
  );
  return render(dataSaver ? <DataSaverProvider value={dataSaver}>{screenBody}</DataSaverProvider> : screenBody);
}

function settingsElement(section: SettingsSection | null) {
  return (
    <SettingsScreen
      section={section}
      me={null}
      onMeChange={() => {}}
      theme="dark"
      onSetTheme={() => {}}
      seed="telegram"
      onSetSeed={() => {}}
      contrast="standard"
      onSetContrast={() => {}}
      onOpenSection={() => {}}
      onClose={() => {}}
      onError={() => {}}
      onNotice={() => {}}
    />
  );
}

function dataSaverControls(settings: Partial<DataSaverSettings> = {}): DataSaverControls {
  return { settings: { ...ALL_ON, ...settings }, setSetting: vi.fn() };
}

describe('SettingsScreen', () => {
  it('takes focus into the screen on entry', () => {
    renderSettings();

    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Settings' }));
  });

  it('lists the sections on the narrow index', () => {
    renderSettings();

    expect(screen.getByRole('heading', { name: 'Settings' })).toBeDefined();
    // Only the rows are links into a section: no value summaries ride along.
    expect(screen.getByRole('button', { name: 'Appearance' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Notifications' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Data Saver' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Storage' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Active Sessions' })).toBeDefined();
  });

  it('pushes the sessions section from the index', () => {
    const onOpenSection = vi.fn();
    renderSettings({ onOpenSection });

    fireEvent.click(screen.getByRole('button', { name: 'Active Sessions' }));

    expect(onOpenSection).toHaveBeenCalledWith('sessions');
  });

  it('marks travel direction for the entrance choreography', () => {
    const { container, rerender } = render(settingsElement(null));
    const root = screen.getByTestId('settings-screen');
    expect(root.dataset.direction).toBe('forward');
    expect(container.querySelector('.settings-nav-forward')).not.toBeNull();

    // Narrow layout: index -> section pushes forward, back returns.
    rerender(settingsElement('appearance'));
    expect(container.querySelector('.settings-nav-forward')).not.toBeNull();
    rerender(settingsElement(null));
    expect(container.querySelector('.settings-nav-back')).not.toBeNull();
    expect(root.dataset.direction).toBe('back');
  });

  it('reads rail switches as tab travel on the wide layout', () => {
    stubWide();
    const { container, rerender } = render(settingsElement('appearance'));
    rerender(settingsElement('notifications'));

    expect(screen.getByTestId('settings-screen').dataset.direction).toBe('tab');
    expect(container.querySelector('.settings-nav-tab')).not.toBeNull();
  });

  it('shows the local-data budget in the storage section', () => {
    renderSettings({ section: 'storage' });

    expect(screen.getByRole('combobox', { name: 'Maximum cache size' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Clear Cache' })).toBeDefined();
  });

  it('changes the local-data size and reports usage', () => {
    renderSettings({ section: 'storage' });
    const select = screen.getByRole('combobox', { name: 'Maximum cache size' }) as unknown as HTMLSelectElement;

    fireEvent.change(select, { target: { value: '0' } });
    expect(select.value).toBe('0');
    expect(screen.getByText(/Using/)).toBeDefined();

    fireEvent.change(select, { target: { value: '100' } });
    expect(select.value).toBe('100');
  });

  it('exposes freshness and the per-chat message limit, with the content switches behind Advanced Cache Settings', () => {
    renderSettings({ section: 'storage' });

    expect(screen.getByRole('combobox', { name: 'Maximum cache age' })).toBeDefined();
    expect(screen.getByRole('combobox', { name: 'Messages per chat' })).toBeDefined();
    expect(screen.getByText(/Items Cached/)).toBeDefined();
    expect(screen.getByRole('button', { name: 'Clear Cache' })).toBeDefined();

    const expander = screen.getByRole('button', { name: /Advanced Cache Settings/ });
    expect(expander.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('switch', { name: 'Chat List' })).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Older Messages' })).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Media' })).toBeNull();

    fireEvent.click(expander);
    expect(expander.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('switch', { name: 'Chat List' })).toBeDefined();
    expect(screen.getByRole('switch', { name: 'Older Messages' })).toBeDefined();
    expect(screen.getByRole('switch', { name: 'Media' })).toBeDefined();

    fireEvent.click(expander);
    expect(expander.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('switch', { name: 'Media' })).toBeNull();
  });

  it('changes freshness and the message limit', () => {
    renderSettings({ section: 'storage' });
    const freshness = screen.getByRole('combobox', { name: 'Maximum cache age' }) as unknown as HTMLSelectElement;
    const messages = screen.getByRole('combobox', { name: 'Messages per chat' }) as unknown as HTMLSelectElement;

    fireEvent.change(freshness, { target: { value: '30' } });
    expect(freshness.value).toBe('30');
    fireEvent.change(messages, { target: { value: '500' } });
    expect(messages.value).toBe('500');
  });

  it('turns a cached content kind off and back on', () => {
    renderSettings({ section: 'storage' });

    fireEvent.click(screen.getByRole('button', { name: /Advanced Cache Settings/ }));
    const media = screen.getByRole('switch', { name: 'Media' });

    expect(media.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(media);
    expect(media.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(media);
    expect(media.getAttribute('aria-checked')).toBe('true');
  });

  it('announces a cleared cache', async () => {
    const onNotice = vi.fn();
    renderSettings({ section: 'storage', onNotice });

    fireEvent.click(screen.getByRole('button', { name: 'Clear Cache' }));
    await vi.waitFor(() => expect(onNotice).toHaveBeenCalledWith('Cache Cleared'));
  });

  it('pushes a section from the index rather than replacing the entry', () => {
    const onOpenSection = vi.fn();
    renderSettings({ onOpenSection });

    fireEvent.click(screen.getByRole('button', { name: 'Data Saver' }));

    expect(onOpenSection).toHaveBeenCalledWith('data');
  });

  it('shows a section and focuses its heading', () => {
    renderSettings({ section: 'appearance' });

    const heading = screen.getByRole('heading', { name: 'Appearance' });
    expect(screen.queryByRole('button', { name: 'Notifications' })).toBeNull();
    expect(document.activeElement).toBe(heading);
  });

  it('steps out of settings from the header', () => {
    const onClose = vi.fn();
    renderSettings({ section: 'appearance', onClose });

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('steps out of settings with Escape', () => {
    const onClose = vi.fn();
    renderSettings({ onClose });

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows the appearance controls', () => {
    renderSettings({ section: 'appearance' });

    expect(screen.getByRole('radiogroup', { name: 'Theme' })).toBeDefined();
    expect(screen.getByRole('radio', { name: 'Dark Mode' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('radio', { name: 'Telegram Blue' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('radio', { name: 'Medium' })).toBeDefined();
  });

  it('reports a new theme from the segmented control', () => {
    const onSetTheme = vi.fn();
    renderSettings({ section: 'appearance', onSetTheme });

    fireEvent.click(screen.getByRole('radio', { name: 'Light Mode' }));

    expect(onSetTheme).toHaveBeenCalledWith('light');
  });

  it('reports a new accent from the swatches', () => {
    const onSetSeed = vi.fn();
    renderSettings({ section: 'appearance', onSetSeed });

    fireEvent.click(screen.getByRole('radio', { name: 'Mint' }));

    expect(onSetSeed).toHaveBeenCalledWith('mint');
  });

  it('turns every data-saver choice on at once from the master switch', () => {
    const controls = dataSaverControls({ loadAvatars: false, loadMedia: false });
    renderSettings({ section: 'data' }, controls);

    const master = screen.getByRole('switch', { name: 'Data Saver' });
    // Some choices are off, so the master is neither on nor off.
    expect(master.getAttribute('aria-checked')).toBe('mixed');

    fireEvent.click(master);

    expect(controls.setSetting).toHaveBeenCalledTimes(5);
    for (const key of ['loadAvatars', 'loadPreviews', 'loadMedia', 'animateMedia', 'loadPinnedMessages']) {
      expect(controls.setSetting).toHaveBeenCalledWith(key, true);
    }
  });

  it('turns every data-saver choice off when all are on', () => {
    const controls = dataSaverControls();
    renderSettings({ section: 'data' }, controls);

    const master = screen.getByRole('switch', { name: 'Data Saver' });
    expect(master.getAttribute('aria-checked')).toBe('true');

    fireEvent.click(master);

    expect(controls.setSetting).toHaveBeenCalledTimes(5);
    for (const key of ['loadAvatars', 'loadPreviews', 'loadMedia', 'animateMedia', 'loadPinnedMessages']) {
      expect(controls.setSetting).toHaveBeenCalledWith(key, false);
    }
  });

  it('keeps the individual data-saver switches', () => {
    const controls = dataSaverControls({ loadMedia: false });
    renderSettings({ section: 'data' }, controls);

    expect(screen.getByRole('switch', { name: 'Photos & Videos' }).getAttribute('aria-checked')).toBe('false');

    fireEvent.click(screen.getByRole('switch', { name: 'Photos & Videos' }));

    expect(controls.setSetting).toHaveBeenCalledWith('loadMedia', true);
  });

  it('shows a rail and the chosen section on a wide window', () => {
    stubWide();
    const onOpenSection = vi.fn();
    renderSettings({ onOpenSection });

    // The index is not a desktop screen: the rail's default is the first section.
    expect(screen.getByRole('button', { name: 'Appearance' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('radiogroup', { name: 'Theme' })).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }));

    expect(onOpenSection).toHaveBeenCalledWith('notifications', { replace: true });
  });

  it('leaves the settings index with the header on a wide window', () => {
    stubWide();
    const onClose = vi.fn();
    renderSettings({ section: 'appearance', onClose });

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
