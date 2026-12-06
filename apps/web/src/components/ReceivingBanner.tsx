import { useTranslation } from 'react-i18next';
import { Spinner } from './Spinner';

/**
The sidebar's status strip while a cached chat list is being refreshed.

The list itself is already usable — the rows came from IndexedDB — so this is
not a loading state for the screen. It only says that the session engine's
fresh copy is still on its way.
*/
export function ReceivingBanner() {
  const { t } = useTranslation();
  return (
    <div
      role="status"
      className="flex shrink-0 items-center gap-2 border-b border-outline-variant bg-surface-container px-4 py-2 text-xs font-semibold text-primary"
    >
      <Spinner inline size={12} color="currentColor" />
      <span>{t('chats.receiving', 'Receiving')}</span>
    </div>
  );
}
