import { useTranslation } from 'react-i18next';
import { Button } from './Button';
import { Icon } from './Icon';

/**
The failure surface inside a bounded pane: a tinted strip with the warning
mark, the failure in the surface's own ink, and whatever action the reader
has — retry, dismiss, or none. It replaces the bare red paragraph the lists
and dialogs used to paint under their content: the strip reads as chrome,
not as a message, and its action is the way out of the state it names.
*/

export interface InlineErrorProps {
  /**
  The failure to name, already in its readable form.
  */
  message: string;
  /**
  Re-runs the read that failed, when retrying is the way out.
  */
  onRetry?: () => void;
  /**
  Clears the failure by hand, when dismissing is enough.
  */
  onDismiss?: () => void;
  /**
  The live role: `alert` for a refusal the reader must act on, `status` for
  an advisory that asks for nothing. Defaults to `alert`.
  */
  role?: 'alert' | 'status';
  /**
  The retry action's label. Defaults to the catalogue's Try Again; a pane
  whose recovery is a re-read keeps its own word for it.
  */
  retryLabel?: string;
  className?: string;
}

export function InlineError({ message, onRetry, onDismiss, role = 'alert', retryLabel, className = '' }: InlineErrorProps) {
  const { t } = useTranslation();
  return (
    <div
      role={role}
      className={`anim-banner-in flex items-center gap-3 border border-error/35 bg-error-container px-3.5 py-2.5 text-on-error-container${className ? ` ${className}` : ''}`}
    >
      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-error/20 text-on-error-container" aria-hidden="true">
        <Icon name="warning" size={16} />
      </span>
      <p className="m-0 min-w-0 flex-1 text-sm">{message}</p>
      {onRetry ? (
        <Button variant="text" tone="danger" className="min-h-8 shrink-0 px-3" onClick={onRetry}>
          {retryLabel ?? t('thread.tryAgain', 'Try Again')}
        </Button>
      ) : null}
      {onDismiss ? (
        <button
          type="button"
          className="inline-flex size-8 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-error/15 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-error"
          onClick={onDismiss}
          aria-label={t('common.dismiss', 'Dismiss')}
        >
          <Icon name="close" size={18} />
        </button>
      ) : null}
    </div>
  );
}
