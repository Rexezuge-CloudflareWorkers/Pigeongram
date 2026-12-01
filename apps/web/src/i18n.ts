import { bundlesByTag, createSpaI18n } from '@rexezuge/web/i18n';
import { LOCALE_DISPLAY_NAMES } from '@rexezuge/shared';

/**
The SPA's string catalogue, on the kit's `createSpaI18n`.

`en` is the base; the other eleven bundles are the tags `@rexezuge/shared`
supports. `validate:locales` cross-checks the list against the shipped bundle
directories in both directions, so a language can never be offered without a
catalogue.

`apps/web/src/locales/en/translation.json` is the source copy. A visible string
is Title Case there (`AGENTS.md`), and accessible-only copy lives under
`a11y.*` where the guard expects sentence case instead. The other bundles use
their own language's casing, not English Title Case.

Bundles are loaded eagerly rather than on demand: the `t` seam outside React
(`format.ts`, the login copy, the recorder) is synchronous, and twelve small
JSON files are a reasonable price for that. `import.meta.glob` keeps the
TypeScript program from inferring a literal type for every string in every
catalogue. The kit initializes i18next asynchronously, so `main.tsx` awaits
`spaI18n.ready` before the first paint and the test setup awaits it too.
*/
export const SUPPORTED_LANGUAGES = ['en', 'de', 'fr', 'es', 'it', 'nl', 'pt', 'pl', 'ja', 'zh-CN', 'zh-TW', 'ko'] as const;

export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

export const LANGUAGE_STORAGE_KEY = 'pigeongram-language';

export const spaI18n = createSpaI18n({
  supported: SUPPORTED_LANGUAGES,
  fallback: 'en',
  resources: bundlesByTag(import.meta.glob<{ default: Record<string, unknown> }>('./locales/*/translation.json', { eager: true })),
  storageKey: LANGUAGE_STORAGE_KEY,
});

/**
The language names in the selector, from the kit so a new tag arrives with a
name rather than with its raw code.
*/
export const LOCALE_NAMES: Record<SupportedLanguage, string> = LOCALE_DISPLAY_NAMES;

/**
Resolves a tag onto a language this app ships: the kit's normalization (a
regional variant onto its base, `zh` onto the first shipped Chinese bundle,
`zh-Hant-TW` onto `zh-TW`), falling back to English.
*/
export const normalizeLanguage = (tag: string | null | undefined): SupportedLanguage => spaI18n.normalize(tag);

/**
Translates outside a component.

Importing this instance rather than a standalone `t` keeps one language for the
whole app: `useTranslation` and these calls read the same store, so a language
change reaches the format helpers on the next render too.
*/
export const { t, i18n } = spaI18n;
