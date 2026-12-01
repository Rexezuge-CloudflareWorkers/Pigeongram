import { t } from './i18n';

/**
Turns the browser's capture refusal into the sentence the reader sees.

Calls and voice notes open the microphone through different browser APIs, but
a denied permission, a missing device and a browser without capture are the
same three answers to the reader. Both call sites map them here so the two
paths cannot drift.
*/
export function microphoneMessage(error: unknown): string | null {
  const name = typeof error === 'object' && error !== null && 'name' in error ? String(error.name) : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return t('errors.micDenied', 'Microphone Access Was Denied.');
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
    return t('errors.micNotFound', 'No Microphone Was Found.');
  }
  return null;
}
