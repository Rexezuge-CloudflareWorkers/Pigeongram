import { useTranslation } from 'react-i18next';
import { Spinner } from './Spinner';

/**
The thread window's paging controls: one button shaped button per direction,
shown at the edge the reader is paging from. Extracted from `ThreadView` so
that file stays under the god-file cap; both share the busy spinner and the
disabled-while-loading rule.
*/

interface PagerButtonProps {
  loading: boolean;
  label: string;
  onLoad: () => void;
}

function PagerButton({ className, loading, label, onLoad }: PagerButtonProps & { className: string }) {
  const { t } = useTranslation();
  return (
    <button type="button" className={className} disabled={loading} aria-busy={loading} onClick={onLoad}>
      {loading ? <Spinner inline size={14} label={t('common.loading', 'Loading…')} /> : label}
    </button>
  );
}

export function LoadOlderButton(props: PagerButtonProps) {
  return <PagerButton {...props} className="load-older" />;
}

export function LoadNewerButton(props: PagerButtonProps) {
  return <PagerButton {...props} className="load-newer" />;
}
