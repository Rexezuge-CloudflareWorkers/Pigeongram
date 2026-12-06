import { useTranslation } from 'react-i18next';
import { Spinner } from './Spinner';
import { useExitAnimation } from './useExitAnimation';

interface ReceivingBannerProps {
  /**
  Whether the cached chat list is still waiting on the session engine's fresh
  copy. The pill holds its mount for the exit beat after this flips off.
  */
  visible: boolean;
}

/**
The sidebar's floating status pill while a cached chat list is being refreshed.

The list itself is already usable — the rows came from IndexedDB — so this is
not a loading state for the screen. It only says that the session engine's
fresh copy is still on its way. A pill floats over the list instead of a strip
that pushes every row down for the length of the read.
*/
export function ReceivingBanner({ visible }: ReceivingBannerProps) {
  const { t } = useTranslation();
  const { mounted, exiting } = useExitAnimation(visible, 160);
  if (!mounted) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-2 z-20 flex justify-center">
      <div
        role="status"
        className={`receiving-pill inline-flex items-center gap-2 rounded-full border border-outline-variant/80 bg-surface-container-highest/95 px-3.5 py-1.5 text-label-md font-semibold text-on-surface shadow-elevation-2 backdrop-blur-sm${
          exiting ? ' is-exiting' : ''
        }`}
      >
        <Spinner inline size={14} color="var(--md-sys-color-primary)" />
        <span>{t('chats.receiving', 'Receiving')}</span>
      </div>
    </div>
  );
}
