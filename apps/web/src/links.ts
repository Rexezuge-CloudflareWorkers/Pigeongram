import type { ChatDto, MessageForwardDto } from './types';
import type { TelegramChatRef } from './links-targets';
import { safeHref } from './safe-url';
import { decodeSegment, positiveSegment } from './url-segments';

export type { TelegramChatTarget } from './links-targets';
export { APP_LAUNCH_TIMEOUT_MS, handOffTarget, launchTelegramApp } from './links-app';
export { findLinkedChat, forwardOriginTarget, linkTarget, markedChatId, targetAppLink, usernameAppLink } from './links-targets';

/**
Telegram links and the handoff to the installed app.

A `t.me/...` URL and a `tg://...` deep link describe the same things — a
chat, one of its posts, an invite, a sticker set — so both are normalized
here into one target: what the link names (if this client could already know
it), the `tg://` URL that opens it in the native app, and the canonical
https URL a browser can fall back to. Pure, so the grammar and the handoff
can be tested without a browser.

An unknown `tg://` operation passes through untouched: the app is the only
thing that can make sense of it.
*/

export interface TelegramLink {
  /**
  The chat the link names, or null for link kinds that name no peer (an
  invite, a sticker set, an unknown `tg://` operation).
  */
  chat: TelegramChatRef | null;
  /**
  The hash of a private invite link (`t.me/+hash`), or null. Telegram is the
  only side that can turn it into a chat, so the bridge resolves it.
  */
  invite: string | null;
  /**
  The short name of a `t.me/addstickers` pack, or null. Installing it is the
  one action this client can take: a sticker set names no peer.
  */
  stickerSet: string | null;
  /**
  The post (message) id the link points at, or null.
  */
  postId: number | null;
  /**
  The forum topic the post sits in, when the link names two numeric segments
  (`t.me/c/<chat>/<topic>/<post>` or `t.me/<user>/<topic>/<post>`), or null.
  */
  topicId: number | null;
  /**
  The comment id inside the linked post's discussion thread, or null.
  */
  commentId: number | null;
  /**
  The `tg://` URL that opens the link in the installed app.
  */
  deepLink: string;
  /**
  The canonical https URL, when the link has one; the no-app fallback.
  Private-channel and unknown links have no https equivalent.
  */
  webUrl: string | null;
}

const TELEGRAM_HOSTS = new Set(['t.me', 'telegram.me', 'telegram.dog']);

/**
Paths that are Telegram operations rather than usernames, so a stray
`t.me/share` never resolves to an account.
*/
const RESERVED = new Set(['c', 's', 'share', 'proxy', 'socks', 'joinchat', 'addstickers', 'addemoji', 'iv', 'bg', 'setlanguage']);

const USERNAME = /^[a-z][a-z0-9_]{2,31}$/;

/**
The part of a private invite link after the `+` or `joinchat/`. Telegram's
own regex is `[\w-]+`; the cap only keeps a pasted document from becoming a
request.
*/
const INVITE_HASH = /^[\w-]{1,128}$/;

/**
Parses a `t.me` URL or a `tg://` deep link into one target. Returns null for
anything else — the link is not Telegram's, so the browser keeps it.
*/
export function parseTelegramLink(raw: string): TelegramLink | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const scheme = /^([a-z][\d+.a-z-]*):/i.exec(trimmed)?.[1]?.toLowerCase();
  if (scheme === 'tg') return parseDeepLink(trimmed);
  if (scheme !== 'http' && scheme !== 'https') return null;

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (!TELEGRAM_HOSTS.has(url.hostname.toLowerCase().replace(/^www\./, ''))) return null;
  return parseWebPath(url);
}

/**
Whether a link leaves Telegram on the web: an HTTP(S) URL on a host that is
not one of Telegram's own. The confirmation prompt asks about exactly
these. Everything else keeps its own path — a Telegram host opens here or
hands off to the installed app, `tg:` launches the app, `mailto:`/`tel:`
go to the reader's handler, and a same-origin file link is the app's own
media. The scheme still goes through `safeHref`, so an unsafe scheme is
never external either.
*/
export function isExternalWebLink(raw: string): boolean {
  if (safeHref(raw) === null) return false;
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  return !TELEGRAM_HOSTS.has(url.hostname.toLowerCase().replace(/^www\./, ''));
}

/**
Converts a Telegram Mini App web link (`t.me/<bot>?startapp…` or
`t.me/<bot>/<short_name>…`) into the `tg://resolve` deep link the installed
app understands. Returns null for every other URL, including a plain bot
chat link without `startapp`.

Inline web-view buttons cannot work in this browser client: a Mini App needs
Telegram's signed `initData`, which only Telegram itself can inject. Handing
the link to the installed app is the one path that keeps the app functional.
*/
export function miniAppDeepLink(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (!TELEGRAM_HOSTS.has(url.hostname.toLowerCase().replace(/^www\./, ''))) return null;

  const segments = url.pathname
    .split('/')
    .filter((segment) => segment.length > 0)
    .map((segment) => decodeSegment(segment));
  const [first, second, third] = segments;
  if (first === undefined) return null;
  const username = usernameOf(first);
  if (username === null || RESERVED.has(first.toLowerCase())) return null;

  const params: string[] = [`domain=${encodeURIComponent(username)}`];
  if (second !== undefined) {
    // A direct Mini App link names the app in the path; a numeric segment is a
    // post rather than an app.
    if (third !== undefined || /^\d+$/.test(second) || !/^\w{1,64}$/i.test(second)) return null;
    params.push(`appname=${encodeURIComponent(second)}`);
  } else if (!url.searchParams.has('startapp')) {
    // Without `startapp`, `t.me/<bot>` is an ordinary chat link, not a Main
    // Mini App link.
    return null;
  }

  if (url.searchParams.has('startapp')) {
    const startapp = url.searchParams.get('startapp') ?? '';
    params.push(startapp === '' ? 'startapp' : `startapp=${encodeURIComponent(startapp)}`);
  }
  const mode = url.searchParams.get('mode');
  if (mode === 'compact' || mode === 'fullscreen') params.push(`mode=${mode}`);
  return `tg://resolve?${params.join('&')}`;
}

/**
The shareable address of one message, or null when Telegram has none: a
user chat and a basic group cannot be addressed at a message. A public
supergroup or channel links by username; a private one by its raw id, the
`t.me/c` form the official clients copy.
*/
export function messageWebLink(chat: ChatDto, messageId: number): string | null {
  if (chat.kind !== 'supergroup' && chat.kind !== 'channel') return null;
  if (chat.username !== null) return `https://t.me/${chat.username}/${String(messageId)}`;
  const internalId = -chat.id - 1_000_000_000_000;
  if (internalId <= 0) return null;
  return `https://t.me/c/${String(internalId)}/${String(messageId)}`;
}

/**
The address of one comment: the channel post it hangs under, with the
discussion-group message named in the `comment` query.
*/
export function commentWebLink(chat: ChatDto, postId: number, commentId: number): string | null {
  const post = messageWebLink(chat, postId);
  return post === null ? null : `${post}?comment=${String(commentId)}`;
}

/**
The deep link that opens a forwarded message's origin in the installed app.

A public username is the most reliable target; otherwise the marked id is
enough for a user or a private channel. A hidden forward, or a basic group
whose only identity is its marked id, has no addressable link and answers
`null`.
*/
export function forwardOriginLink(forward: MessageForwardDto): TelegramLink | null {
  if (forward.senderUsername !== null) return chatLink(forward.senderUsername, null, null, null);
  const target = forward.senderId ?? forward.fromChatId;
  if (target === null) return null;
  if (target > 0) {
    return {
      chat: null,
      invite: null,
      stickerSet: null,
      postId: null,
      topicId: null,
      commentId: null,
      deepLink: `tg://user?id=${String(target)}`,
      webUrl: null,
    };
  }
  if (target < -1_000_000_000_000) {
    const internalId = -target - 1_000_000_000_000;
    return {
      chat: null,
      invite: null,
      stickerSet: null,
      postId: null,
      topicId: null,
      commentId: null,
      deepLink: `tg://privatepost?channel=${String(internalId)}`,
      webUrl: null,
    };
  }
  return null;
}

function parseWebPath(url: URL): TelegramLink | null {
  const segments = url.pathname
    .split('/')
    .filter((segment) => segment.length > 0)
    .map((segment) => decodeSegment(segment));
  // `t.me/s/<name>[/<post>]` is the channel-preview page: the same target.
  if (segments[0] === 's') segments.shift();
  const [first, second, third, fourth] = segments;
  if (first === undefined) return null;

  if (first === 'c' && second !== undefined) {
    const internalId = positiveSegment(second);
    if (internalId === null) return null;
    // `t.me/c/<chat>/<post>` is a post; two numeric segments after the chat
    // (`<topic>/<post>`) name a forum topic's post.
    if (fourth !== undefined) {
      const topicId = positiveSegment(third);
      const postId = positiveSegment(fourth);
      if (topicId === null || postId === null) return null;
      return privatePost(internalId, postId, topicId);
    }
    const postId = third === undefined ? null : positiveSegment(third);
    if (third !== undefined && postId === null) return null;
    return privatePost(internalId, postId);
  }
  if (first === 'joinchat' && second !== undefined) return invite(second);
  if (first.startsWith('+') && first.length > 1) return invite(first.slice(1));
  if (first === 'addstickers' && second !== undefined) return stickerSet(second);

  const username = usernameOf(first);
  if (username === null) return null;
  if (second === undefined) return chatLink(username, null, null, null);
  const firstNumeric = positiveSegment(second);
  if (firstNumeric === null) return null; // /share/url, /proxy, … stay external links
  // `t.me/<user>/<topic>/<post>`: a third segment after a numeric second turns
  // the pair into topic + post; a lone numeric stays the post.
  if (third !== undefined) {
    const postId = positiveSegment(third);
    if (postId === null) return null;
    return chatLink(username, postId, positiveSegment(url.searchParams.get('comment')), firstNumeric);
  }
  return chatLink(username, firstNumeric, positiveSegment(url.searchParams.get('comment')), null);
}

function parseDeepLink(raw: string): TelegramLink {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return passthrough(raw);
  }
  const params = url.searchParams;
  switch (url.hostname.toLowerCase()) {
    case 'resolve': {
      const username = usernameOf(params.get('domain') ?? '');
      if (username === null) return passthrough(raw);
      return chatLink(
        username,
        positiveSegment(params.get('post')),
        positiveSegment(params.get('comment')),
        positiveSegment(params.get('topic')),
      );
    }
    case 'privatepost': {
      const internalId = positiveSegment(params.get('channel'));
      if (internalId === null) return passthrough(raw);
      return privatePost(internalId, positiveSegment(params.get('post')), positiveSegment(params.get('topic')));
    }
    case 'join': {
      const hash = params.get('invite');
      return hash === null || hash === '' ? passthrough(raw) : (invite(hash) ?? passthrough(raw));
    }
    case 'addstickers': {
      const name = params.get('set');
      return name === null || name === '' ? passthrough(raw) : stickerSet(name);
    }
    default: {
      return passthrough(raw);
    }
  }
}

function chatLink(username: string, postId: number | null, commentId: number | null, topicId: number | null): TelegramLink {
  const params = new URLSearchParams({ domain: username });
  const comment = postId === null || commentId === null ? null : commentId;
  const topic = postId === null ? null : topicId;
  if (postId !== null) params.set('post', String(postId));
  if (topic !== null) params.set('topic', String(topic));
  if (comment !== null) params.set('comment', String(comment));
  const topicPath = topic === null ? '' : `/${String(topic)}`;
  const path = postId === null ? '' : `${topicPath}/${String(postId)}`;
  const query = comment === null ? '' : `?comment=${String(comment)}`;
  return {
    chat: { username },
    invite: null,
    stickerSet: null,
    postId,
    topicId: topic,
    commentId: comment,
    deepLink: `tg://resolve?${params.toString()}`,
    webUrl: `https://t.me/${username}${path}${query}`,
  };
}

function privatePost(internalId: number, postId: number | null, topicId: number | null = null): TelegramLink {
  const params = new URLSearchParams({ channel: String(internalId) });
  const topic = postId === null ? null : topicId;
  if (postId !== null) params.set('post', String(postId));
  if (topic !== null) params.set('topic', String(topic));
  return {
    chat: { internalId },
    invite: null,
    stickerSet: null,
    postId,
    topicId: topic,
    commentId: null,
    deepLink: `tg://privatepost?${params.toString()}`,
    webUrl: null,
  };
}

function invite(hash: string): TelegramLink | null {
  if (!INVITE_HASH.test(hash)) return null;
  return {
    chat: null,
    invite: hash,
    stickerSet: null,
    postId: null,
    topicId: null,
    commentId: null,
    deepLink: `tg://join?invite=${encodeURIComponent(hash)}`,
    webUrl: `https://t.me/+${hash}`,
  };
}

function stickerSet(name: string): TelegramLink {
  return {
    chat: null,
    invite: null,
    stickerSet: name,
    postId: null,
    topicId: null,
    commentId: null,
    deepLink: `tg://addstickers?set=${encodeURIComponent(name)}`,
    webUrl: `https://t.me/addstickers/${name}`,
  };
}

function passthrough(raw: string): TelegramLink {
  return { chat: null, invite: null, stickerSet: null, postId: null, topicId: null, commentId: null, deepLink: raw, webUrl: null };
}

function usernameOf(value: string): string | null {
  const name = value.toLowerCase();
  if (RESERVED.has(name) || !USERNAME.test(name)) return null;
  return name;
}
