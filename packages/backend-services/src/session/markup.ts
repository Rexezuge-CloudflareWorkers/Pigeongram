import type { Message } from '@mtcute/core';
import type { tl } from '@mtcute/core';
import type {
  MessageButtonDto,
  MessageButtonStyle,
  MessageMarkupDto,
  MessageReplyKeyboardButtonDto,
  MessageReplyKeyboardDto,
} from '../types';

/**
Inline keyboard mapping, split from `dto.ts` to keep the message mapper under
the god-file cap.
*/

export function toMessageMarkupDto(message: Message): MessageMarkupDto | null {
  const markup = message.markup;
  if (markup === null || markup.type !== 'inline') return null;
  const rows = markup.buttons
    .map((row) => row.map(toMessageButtonDto).filter((button): button is MessageButtonDto => button !== null))
    .filter((row) => row.length > 0);
  return rows.length > 0 ? { rows } : null;
}

/**
Reply keyboard mapping: the chat-level keyboard above the composer, its
removal, or a force-reply request. Inline keyboards stay in `markup`; the
two render in different places, so they travel as different fields.
*/
export function toMessageReplyKeyboardDto(message: Message): MessageReplyKeyboardDto | null {
  const markup = message.markup;
  if (markup === null) return null;
  switch (markup.type) {
    case 'reply': {
      const rows = markup.buttons
        .map((row) => row.map(toReplyKeyboardButtonDto).filter((button): button is MessageReplyKeyboardButtonDto => button !== null))
        .filter((row) => row.length > 0);
      return rows.length > 0
        ? { kind: 'keyboard', rows, oneTime: markup.singleUse === true, placeholder: markup.placeholder ?? null }
        : null;
    }
    case 'reply_hide': {
      return { kind: 'hide' };
    }
    case 'force_reply': {
      return { kind: 'force_reply', placeholder: markup.placeholder ?? null };
    }
    default: {
      return null;
    }
  }
}

function toReplyKeyboardButtonDto(button: tl.TypeKeyboardButton): MessageReplyKeyboardButtonDto | null {
  if (button._ !== 'keyboardButton') return null;
  const base = { text: button.text, style: toMessageButtonStyle(button.style) };
  switch (button.type._) {
    case 'buttonTypeDefault': {
      return { ...base, kind: 'text' };
    }
    case 'buttonTypeSimpleWebView': {
      return { ...base, kind: 'webview', url: button.type.url };
    }
    case 'buttonTypeRequestPhone': {
      return { ...base, kind: 'request_phone' };
    }
    case 'buttonTypeRequestGeoLocation': {
      return { ...base, kind: 'request_geo' };
    }
    case 'buttonTypeRequestPoll': {
      return { ...base, kind: 'request_poll' };
    }
    case 'buttonTypeRequestPeer':
    case 'inputButtonTypeRequestPeer': {
      return { ...base, kind: 'request_peer' };
    }
    default: {
      return { ...base, kind: 'unsupported' };
    }
  }
}

function toMessageButtonDto(button: tl.TypeKeyboardInlineButton): MessageButtonDto | null {
  if (button._ !== 'keyboardInlineButton') return null;
  return inlineButtonToDto(button.text, button.style, button.type);
}

/**
The button body shared by an inline keyboard and a rich post's button row.

Telegram's `pageButton` carries the same `TypeInlineButtonType` union as
`keyboardInlineButton`, so one switch maps both; only the wrapper differs. The
`style` is a `keyboardButtonStyle` under a keyboard and a `richButtonStyle`
inside a rich post — the same background flags, plus the rich one's `link`
presentation flag. `link` changes nothing about the press, only how the button
is drawn, so it rides beside the kind rather than inside it.
*/
export function inlineButtonToDto(
  text: string,
  style: ButtonStyleFlags | undefined,
  type: tl.TypeInlineButtonType,
): MessageButtonDto | null {
  const base = {
    text,
    style: toMessageButtonStyle(style),
    ...(style?.link === true && { link: true }),
  };
  switch (type._) {
    case 'inlineButtonTypeCallback': {
      return {
        ...base,
        kind: 'callback',
        data: toBase64(type.data),
        requiresPassword: type.requiresPassword === true,
      };
    }
    case 'inlineButtonTypeUrl': {
      return { ...base, kind: 'url', url: type.url };
    }
    case 'inlineButtonTypeWebView': {
      return { ...base, kind: 'webview', url: type.url };
    }
    case 'inlineButtonTypeCopy': {
      return { ...base, kind: 'copy', copyText: type.copyText.length > 0 ? type.copyText : text };
    }
    case 'inlineButtonTypeSwitchInline': {
      return { ...base, kind: 'switch_inline', query: type.query, samePeer: type.samePeer === true };
    }
    case 'inlineButtonTypeUrlAuth': {
      return { ...base, kind: 'url_auth', url: type.url };
    }
    case 'inlineButtonTypeUserProfile': {
      return { ...base, kind: 'user_profile', userId: type.userId };
    }
    case 'inlineButtonTypeGame': {
      return { ...base, kind: 'game' };
    }
    case 'inlineButtonTypeBuy': {
      return { ...base, kind: 'pay' };
    }
    case 'inlineButtonTypeDisabled': {
      return { ...base, kind: 'disabled' };
    }
    default: {
      return null;
    }
  }
}

/**
The background flags both Telegram button styles carry (`keyboardButtonStyle`
and `richButtonStyle`); the rich one adds `link`.
*/
interface ButtonStyleFlags {
  bgPrimary?: boolean;
  bgDanger?: boolean;
  bgSuccess?: boolean;
  link?: boolean;
}

function toMessageButtonStyle(style: ButtonStyleFlags | undefined): MessageButtonStyle | null {
  if (style?.bgDanger === true) return 'danger';
  if (style?.bgSuccess === true) return 'success';
  if (style?.bgPrimary === true) return 'primary';
  return null;
}

/**
Callback payloads are opaque bytes; base64 is the JSON-safe carrier the SPA
sends back untouched.
*/
function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
