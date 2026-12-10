import { useTranslation } from 'react-i18next';
import { Button } from './Button';
import { Icon } from './Icon';

/**
The thread of a chat whose first read failed before anything painted.

A transient refusal — the engine asleep, the network down — is not the
unavailable card: retrying can bring the chat back. So the pane names
Telegram's own refusal, takes the composer's place (a send would only fail
the same way), and offers the retry beside the way back to the list. A
failure over a painted window never lands here; the shell's toast carries
it and the messages stay.
*/
interface ThreadLoadFailedProps {
  /**
  The refusal, already in its readable form.
  */
  message: string;
  /**
  Re-runs the open that failed.
  */
  onRetry: () => void;
  onBack: () => void;
}

export function ThreadLoadFailed({ message, onRetry, onBack }: ThreadLoadFailedProps) {
  const { t } = useTranslation();
  return (
    <section className="thread empty anim-fade-in" aria-labelledby="thread-load-failed-title">
      <span className="thread-empty-mark thread-empty-mark--error" aria-hidden="true">
        <Icon name="warning" size={44} />
      </span>
      <h2 className="thread-empty-title" id="thread-load-failed-title">
        {t('thread.loadFailedTitle', 'Messages Could Not Be Loaded')}
      </h2>
      <p className="muted thread-empty-hint max-w-[46ch] text-center" role="alert">
        {message}
      </p>
      <div className="mt-1 flex flex-wrap justify-center gap-2">
        <Button onClick={onRetry}>{t('thread.tryAgain', 'Try Again')}</Button>
        <button type="button" className="ghost" onClick={onBack}>
          {t('thread.backToChats', 'Back To Chats')}
        </button>
      </div>
    </section>
  );
}
