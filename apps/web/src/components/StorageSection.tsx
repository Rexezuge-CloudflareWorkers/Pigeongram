import { useCallback, useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getCacheStats, purgeAll, pruneToLimit, purgeKind, useCacheUsage } from '../cache';
import type { CacheStats } from '../cache';
import { CACHE_USAGE_MESSAGE } from '../cache/sw-bridge';
import {
  CACHE_MESSAGES_OPTIONS,
  CACHE_SIZE_OPTIONS,
  CACHE_TTL_OPTIONS,
  cacheLimitBytes,
  formatCacheSize,
  setCacheKind,
  setCachePreference,
  useCachePreferences,
} from '../cache/settings';
import type { CacheKind, CacheMessagesOption, CacheSizeOption, CacheTtlOption } from '../cache/settings';
import { Button } from './Button';
import { Icon } from './Icon';
import type { IconName } from './Icon';
import { Select } from './Select';
import { SettingsRow, SettingsSwitchRow } from './SettingsRow';

/**
The device's local-data choices, beside the other device choices in
Settings. Every switch takes effect at once: zero drops every stored
projection, a smaller cap evicts the cheapest entries, and switching a kind
off clears only that kind. Clearing this cache does not sign out, drop the
push subscription or touch the browser's media cache. The per-kind switches
are advanced configuration: they sit behind a disclosure that starts
collapsed and resets on every visit to this section.
*/

interface StorageSectionProps {
  onNotice: (text: string) => void;
}

interface KindRow {
  kind: CacheKind;
  icon: IconName;
  label: string;
}

export function StorageSection({ onNotice }: StorageSectionProps) {
  const { t } = useTranslation();
  const preferences = useCachePreferences();
  const bytes = useCacheUsage();
  const [stats, setStats] = useState<CacheStats | null>(null);
  const [quota, setQuota] = useState<number | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const advancedRegionId = useId();

  const refresh = useCallback((): void => {
    void getCacheStats()
      .then(setStats)
      .catch(() => setStats(null));
  }, []);

  useEffect(() => {
    refresh();
    const onMessage = (event: MessageEvent): void => {
      if ((event.data as { type?: unknown } | null)?.type === CACHE_USAGE_MESSAGE) refresh();
    };
    navigator.serviceWorker?.addEventListener('message', onMessage);
    void navigator.storage
      ?.estimate?.()
      .then((estimate) => setQuota(estimate.quota ?? null))
      .catch(() => setQuota(null));
    return () => navigator.serviceWorker?.removeEventListener('message', onMessage);
  }, [refresh]);

  useEffect(() => {
    refresh();
  }, [bytes, refresh]);

  const chooseSize = (next: CacheSizeOption): void => {
    setCachePreference('size', next);
    if (next === 0) void purgeAll().then(refresh);
    else void pruneToLimit().then(refresh);
  };

  const clear = (): void => {
    void purgeAll()
      .then(refresh)
      .then(() => onNotice(t('settings.cacheCleared', 'Cache Cleared')));
  };

  const toggle = (row: KindRow, enabled: boolean): void => {
    setCacheKind(row.kind, enabled);
    if (!enabled) void purgeKind(row.kind).then(refresh);
  };

  const kindRows: readonly KindRow[] = [
    { kind: 'dialogs', icon: 'person', label: t('settings.cacheKindDialogs', 'Chat List') },
    { kind: 'threads', icon: 'comment', label: t('settings.cacheKindThreads', 'Message Windows') },
    { kind: 'pages', icon: 'arrow-down', label: t('settings.cacheKindPages', 'Older Messages') },
    { kind: 'comments', icon: 'comment', label: t('settings.cacheKindComments', 'Comments') },
    { kind: 'pinned', icon: 'pin', label: t('settings.cacheKindPinned', 'Pinned Messages') },
    { kind: 'scheduled', icon: 'schedule', label: t('settings.cacheKindScheduled', 'Scheduled Messages') },
    { kind: 'profiles', icon: 'person', label: t('settings.cacheKindProfiles', 'Profiles') },
    { kind: 'stickers', icon: 'emoji', label: t('settings.cacheKindStickers', 'Stickers') },
    { kind: 'packs', icon: 'image', label: t('settings.cacheKindPacks', 'Sticker Packs') },
    { kind: 'contacts', icon: 'person', label: t('settings.cacheKindContacts', 'Contacts') },
    { kind: 'media', icon: 'image', label: t('settings.cacheKindMedia', 'Media') },
  ];

  const ttlLabels: Record<CacheTtlOption, string> = {
    1: t('settings.cacheFreshness1', '1 Day'),
    7: t('settings.cacheFreshness7', '7 Days'),
    30: t('settings.cacheFreshness30', '30 Days'),
    90: t('settings.cacheFreshness90', '90 Days'),
  };

  const itemCount = stats === null ? 0 : Object.values(stats.entries).reduce((sum, entry) => sum + entry.count, 0);

  return (
    <div className="flex flex-col">
      <SettingsRow
        icon="storage"
        label={t('settings.cacheSize', 'Cache Size')}
        hint={t('settings.cacheSizeHint', 'Keep Chats, Profiles And Stickers For Faster Loading')}
      >
        <div className="w-36 shrink-0">
          <Select
            aria-label={t('a11y.cacheSize', 'Maximum cache size')}
            value={String(preferences.size)}
            onChange={(event) => chooseSize(Number(event.target.value) as CacheSizeOption)}
          >
            {CACHE_SIZE_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {option === 0 ? t('settings.cacheOff', 'Off') : t('settings.cacheSizeMegabytes', '{{count}} MB', { count: option })}
              </option>
            ))}
          </Select>
        </div>
      </SettingsRow>

      <SettingsRow
        icon="schedule"
        label={t('settings.cacheFreshness', 'Cache Freshness')}
        hint={t('settings.cacheFreshnessHint', 'How Long A Cached Entry Stays Fresh')}
      >
        <div className="w-36 shrink-0">
          <Select
            aria-label={t('a11y.cacheFreshness', 'Maximum cache age')}
            value={String(preferences.ttl)}
            onChange={(event) => setCachePreference('ttl', Number(event.target.value) as CacheTtlOption)}
          >
            {CACHE_TTL_OPTIONS.map((days) => (
              <option key={days} value={days}>
                {ttlLabels[days]}
              </option>
            ))}
          </Select>
        </div>
      </SettingsRow>

      <SettingsRow
        icon="comment"
        label={t('settings.cacheMessages', 'Messages Per Chat')}
        hint={t('settings.cacheMessagesHint', 'How Many Messages Of Each Chat Are Kept')}
      >
        <div className="w-36 shrink-0">
          <Select
            aria-label={t('a11y.cacheMessages', 'Messages per chat')}
            value={String(preferences.messages)}
            onChange={(event) => setCachePreference('messages', Number(event.target.value) as CacheMessagesOption)}
          >
            {CACHE_MESSAGES_OPTIONS.map((count) => (
              <option key={count} value={count}>
                {count}
              </option>
            ))}
          </Select>
        </div>
      </SettingsRow>

      <button
        type="button"
        aria-expanded={advancedOpen}
        aria-controls={advancedRegionId}
        onClick={() => setAdvancedOpen((open) => !open)}
        className="mt-4 flex min-h-14 w-full items-center justify-between gap-4 rounded-lg px-2 py-2 text-left transition-colors hover:bg-panel-2 focus-visible:bg-panel-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <span className="flex min-w-0 flex-col">
          <span className="text-sm font-medium text-fg">{t('settings.cacheContent', 'Advanced Cache Settings')}</span>
          <span className="text-xs text-muted">{t('settings.cacheContentHint', 'Choose What The Browser May Keep')}</span>
        </span>
        <Icon name="chevron-down" size={20} className={`shrink-0 text-muted transition-transform${advancedOpen ? ' rotate-180' : ''}`} />
      </button>
      {advancedOpen ? (
        <div id={advancedRegionId} className="flex flex-col">
          {kindRows.map((row) => (
            <SettingsSwitchRow
              key={row.kind}
              icon={row.icon}
              label={row.label}
              checked={preferences.kinds[row.kind]}
              onChange={(enabled) => toggle(row, enabled)}
            />
          ))}
        </div>
      ) : null}

      <div className="mt-3 flex min-h-14 flex-col justify-center gap-1 border-t border-outline-variant py-2">
        <span className="text-xs text-muted">
          {t('settings.cacheUsage', 'Using {{used}} Of {{limit}}', {
            used: formatCacheSize(bytes),
            limit: preferences.size === 0 ? t('settings.cacheOff', 'Off') : formatCacheSize(cacheLimitBytes()),
          })}
        </span>
        <span className="text-xs text-muted">
          {t('settings.cacheItems', '{{count}} Items Cached', { count: itemCount })}
          {quota === null ? '' : ` · ${t('settings.cacheBrowserLimit', 'Browser Limit: {{quota}}', { quota: formatCacheSize(quota) })}`}
        </span>
      </div>
      <div className="flex justify-end py-2">
        <Button variant="text" onClick={clear}>
          {t('settings.clearCache', 'Clear Cache')}
        </Button>
      </div>
    </div>
  );
}
