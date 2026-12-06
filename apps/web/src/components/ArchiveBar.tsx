import { useTranslation } from 'react-i18next';
import { Icon } from './Icon';

interface ArchiveBarProps {
  /**
  How many chats the archive holds.
  */
  count: number;
  /**
  Leaves the archive list for the chat list. The app decides what that means:
  on the archive screen it is a step back in history, while an archived chat
  open beside the list only changes the sidebar, so the thread stays.
  */
  onBack: () => void;
}

/**
The archive's header: the screen's name and the way back to the chat list.

The archive is a screen of its own (`/archived`), so the sidebar says what it
is showing — otherwise the list below would look like the chat list with fewer
chats in it.
*/
export function ArchiveBar({ count, onBack }: ArchiveBarProps) {
  const { t } = useTranslation();
  return (
    <div className="archive-bar flex items-center gap-2 px-3 py-2">
      <button
        type="button"
        onClick={onBack}
        aria-label={t('a11y.backToChats', 'Back To Chats')}
        className="inline-flex size-10 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-on-surface/8 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <Icon name="arrow-left" />
      </button>
      <strong className="min-w-0 truncate text-title-md font-semibold">{t('chats.archived', 'Archived Chats')}</strong>
      <span className="ml-auto shrink-0 rounded-full bg-surface-container-high px-2 py-0.5 text-label-md text-muted tabular-nums">
        {count}
      </span>
    </div>
  );
}
