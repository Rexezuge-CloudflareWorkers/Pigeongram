import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { isExternalWebLink, launchTelegramApp, miniAppDeepLink } from '../links';
import { safeHref } from '../safe-url';
import { useTelegramLinkHandler } from '../telegram-links';
import type { ActiveReplyKeyboard } from '../reply-keyboard';
import type { MessageReplyKeyboardButtonDto } from '../types';

/**
The chat's reply keyboard: the custom keyboard a bot shows above the composer.

Text buttons send their text as a message, exactly as typing it would. A web
view button is a Mini App: a Telegram-hosted link is handed to the installed
app (a browser tab cannot inject the signed `initData` a Mini App needs), and
anything else opens as a normal link. A poll request opens the composer's
poll dialog where poll creation is offered. The remaining kinds — a
contact, a location or a peer request — need Telegram's own UI and are
shown disabled instead of silently dropped.
*/

interface ReplyKeyboardProps {
  keyboard: ActiveReplyKeyboard;
  onPress: (button: MessageReplyKeyboardButtonDto) => void;
  /**
  Opens the poll dialog for a `request_poll` button. Absent where poll
  creation is not offered (a private chat), and the button stays disabled
  with the needs-the-app reason it has always carried.
  */
  onRequestPoll?: () => void;
}

export function ReplyKeyboard({ keyboard, onPress, onRequestPoll }: ReplyKeyboardProps) {
  const { t } = useTranslation();
  return (
    <div
      className="reply-keyboard anim-banner-in flex flex-col gap-1.5 border-t border-line bg-panel px-3 py-2"
      role="group"
      aria-label={t('a11y.botKeyboard', 'Bot keyboard')}
    >
      {keyboard.keyboard.rows.map((row, rowIndex) => (
        <div className="flex gap-1.5" key={rowIndex}>
          {row.map((button, buttonIndex) => (
            <ReplyKeyboardButton
              key={`${String(rowIndex)}:${String(buttonIndex)}`}
              button={button}
              onPress={onPress}
              {...(onRequestPoll !== undefined && { onRequestPoll })}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

function ReplyKeyboardButton({
  button,
  onPress,
  onRequestPoll,
}: {
  button: MessageReplyKeyboardButtonDto;
  onPress: (button: MessageReplyKeyboardButtonDto) => void;
  onRequestPoll?: () => void;
}) {
  const { t } = useTranslation();
  const handleLink = useTelegramLinkHandler();
  const className = replyButtonClass(button.style);

  if (button.kind === 'webview') {
    // A bot chooses this URL; an unsafe scheme is inert, not a live link.
    const href = safeHref(button.url);
    if (href === null) return <span className={className}>{button.text}</span>;
    const deepLink = miniAppDeepLink(href);
    return (
      <a
        className={className}
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(event) => {
          if (deepLink === null) {
            // Not a Mini App link: an external URL asks first like any
            // other outbound link; anything else keeps its new-tab default.
            if (isExternalWebLink(href) && handleLink?.(href)) event.preventDefault();
            return;
          }
          event.preventDefault();
          launchTelegramApp(deepLink, href);
        }}
      >
        {button.text}
      </a>
    );
  }

  if (button.kind === 'text') {
    return (
      <button type="button" className={className} onClick={() => onPress(button)}>
        {button.text}
      </button>
    );
  }

  if (button.kind === 'request_poll' && onRequestPoll !== undefined) {
    return (
      <button type="button" className={className} onClick={onRequestPoll}>
        {button.text}
      </button>
    );
  }

  return (
    <button type="button" className={className} disabled title={unsupportedReason(t, button.kind)}>
      {button.text}
    </button>
  );
}

/**
The button's class list, with the requested emphasis folded in. The variant
classes are exclusive rather than layered, so no two background utilities
compete.
*/
function replyButtonClass(style: MessageReplyKeyboardButtonDto['style']): string {
  const base =
    'inline-flex min-w-0 flex-1 items-center justify-center break-words rounded-lg border px-3 py-2 text-center text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-default disabled:opacity-40';
  switch (style) {
    case 'primary': {
      return `${base} border-accent bg-accent font-semibold text-on-primary hover:brightness-110`;
    }
    case 'danger': {
      return `${base} border-error/45 bg-error-container text-on-error-container hover:brightness-110`;
    }
    case 'success': {
      return `${base} border-success/45 bg-success-container text-on-success-container hover:brightness-110`;
    }
    default: {
      return `${base} border-line bg-panel-2 text-fg hover:bg-line`;
    }
  }
}

function unsupportedReason(t: TFunction, kind: MessageReplyKeyboardButtonDto['kind']): string {
  switch (kind) {
    case 'request_phone': {
      return t('a11y.phoneNeedsApp', 'Sharing a phone number needs the native app.');
    }
    case 'request_geo': {
      return t('a11y.locationNeedsApp', 'Sharing a location needs the native app.');
    }
    case 'request_poll': {
      return t('a11y.pollNeedsApp', 'Creating a poll needs the native app.');
    }
    case 'request_peer': {
      return t('a11y.chatPickerNeedsApp', 'Choosing a chat needs the native app.');
    }
    default: {
      return t('a11y.buttonUnsupported', 'This button is not supported in this client.');
    }
  }
}
