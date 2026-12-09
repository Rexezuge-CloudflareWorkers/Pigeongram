import { useCallback, useState } from 'react';
import { isExternalWebLink } from './links';
import { useConfirmExternalLinks } from './link-preferences';

/**
Asks the reader to confirm an external link before it opens.

One pending URL at a time, owned by the signed-in shell: the link router,
the buttons and the widget host all ask through `prompt`, and the shell
paints the single dialog. `prompt` returns whether the click was claimed —
`true` means the dialog is up and the anchor's default (or the caller's own
`window.open`) must not happen; `false` leaves the link to its default new
tab, which is what happens when the reader turned confirmation off, and
for every exempt scheme (Telegram hosts, `tg:`, `mailto:`, `tel:`) and
same-origin file link.
*/

/**
Claims an external link for the confirmation dialog. Returns `true` when
the dialog now holds the URL and the caller must not open it itself.
*/
export type ExternalLinkPrompter = (url: string) => boolean;

export interface ExternalLinkPrompt {
  /**
  The URL the dialog is asking about, or null when no dialog is up.
  */
  pendingUrl: string | null;
  prompt: ExternalLinkPrompter;
  /**
  Opens the pending URL in a new tab and closes the dialog. Runs from the
  dialog's own button, so popup blockers treat it as a reader gesture.
  */
  confirm: () => void;
  /**
  Closes the dialog without opening anything.
  */
  dismiss: () => void;
}

export function useExternalLinkPrompt(): ExternalLinkPrompt {
  const confirmEnabled = useConfirmExternalLinks();
  const [pendingUrl, setPendingUrl] = useState<string | null>(null);

  const prompt = useCallback(
    (url: string): boolean => {
      if (!confirmEnabled || !isExternalWebLink(url)) return false;
      setPendingUrl(url);
      return true;
    },
    [confirmEnabled],
  );

  const confirm = useCallback((): void => {
    if (pendingUrl !== null) window.open(pendingUrl, '_blank', 'noopener,noreferrer');
    setPendingUrl(null);
  }, [pendingUrl]);

  const dismiss = useCallback((): void => {
    setPendingUrl(null);
  }, []);

  return { pendingUrl, prompt, confirm, dismiss };
}
