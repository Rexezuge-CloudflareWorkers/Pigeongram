import { useTranslation } from 'react-i18next';
import { ConfirmDialog } from './ConfirmDialog';

/**
The confirmation an external link asks for before it opens: a modal beside
the thread, not a history layer (the invite card's shape), so Back still
leaves the thread. It shows the full URL the reader is about to open —
the link text in a message is the sender's, the destination is not — and
only the confirm press runs `window.open`.
*/
export function ExternalLinkDialog({ url, onConfirm, onCancel }: { url: string | null; onConfirm: () => void; onCancel: () => void }) {
  const { t } = useTranslation();
  if (url === null) return null;
  return (
    <ConfirmDialog
      title={t('links.openExternalTitle', 'Open This Link?')}
      message={t('links.openExternalMessage', 'Open {{url}} In A New Tab?', { url })}
      confirmLabel={t('links.openExternalConfirm', 'Open Link')}
      tone="accent"
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
