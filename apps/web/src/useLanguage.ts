import { useSpaLanguage } from '@rexezuge/web/useSpaLanguage';
import { spaI18n } from './i18n';

/**
The reader's language, and the one function that changes it.

The choice belongs to the device (`localStorage` under `LANGUAGE_STORAGE_KEY`,
never the engine: the account's `MeDto` carries no language), so this is the
kit's `useSpaLanguage` over the app's `createSpaI18n` runtime with no `persist`
port. The kit reads the language i18next actually has, stores the choice,
syncs `<html lang>` and loads the bundle before switching.
*/
export function useLanguage(): { language: string; setLanguage: (language: string) => void } {
  const { language, setLanguage } = useSpaLanguage({
    supported: spaI18n.supported,
    storageKey: spaI18n.storageKey,
    fallbackLanguage: spaI18n.fallback,
    runtime: spaI18n,
  });
  return { language, setLanguage };
}
