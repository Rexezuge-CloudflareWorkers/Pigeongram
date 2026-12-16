import type { PeerId } from './types';
import { decodeSegment, positiveSegment } from './url-segments';

/**
The SPA's client routes and their URL grammar.

Kept pure, like the sibling apps' `lib/routes`, so the pathname ↔ route
mapping can be tested without a DOM. The one read of `location` and every
`history` write live in `useRouter`.

Chat ids are the bridge's marked ids: users and small groups are positive,
channels and supergroups negative, so both signs are valid. A post id is a
positive Telegram message id. A forum topic rides as `/topic/:topicId`
between the chat and post segments; anything that does not match the grammar
falls back to the chat list, which keeps a stray or truncated URL from
stranding the app on an empty screen.

The archive is a screen of its own (`/archived`): the chats the account
archived, in the place Telegram keeps them.

Settings is a screen too (`/settings`), and each group has its own path
(`/settings/account`, `/settings/privacy`, `/settings/appearance`, `/settings/notifications`, `/settings/data`,
`/settings/storage`, `/settings/sessions`), so the browser's and the Android shell's back gesture step out one
level at a time.
*/

const SETTINGS_SECTIONS = ['account', 'privacy', 'appearance', 'notifications', 'data', 'storage', 'sessions'] as const;

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

export type Route =
  | { view: 'list' }
  | { view: 'archived' }
  | { view: 'settings'; section: SettingsSection | null }
  | {
      view: 'chat';
      chatId: PeerId;
      postId: number | null;
      /**
      The forum topic the thread shows: `1` for General, the topic's opening
      message id above that, and null outside a topic (a plain chat, or a
      forum chat whose topics list is the screen).
      */
      topicId: number | null;
    }
  | { view: 'comments'; chatId: PeerId; postId: number };

/**
What `useRouter` hands to its route handler: whether the caller asked to
re-read the target even when the route is unchanged (a Telegram link), and
the helper with which a handler can replace the current entry after finding
that the route cannot be opened (a deleted post, for example).
*/
export interface RouteApplyOptions {
  force: boolean;
  replaceTo: (route: Route) => void;
}

export function routeForPath(pathname: string): Route {
  const segments = pathname
    .split('/')
    .filter((segment) => segment.length > 0)
    .map(decodeSegment);
  // The archive is its own screen: the chats the account archived, in the
  // place Telegram keeps them.
  if (segments.length === 1 && segments[0] === 'archived') return { view: 'archived' };
  if (segments[0] === 'settings') {
    // An unknown section falls back to the settings index rather than the
    // chat list: the screen is still reachable, and a mistyped path must not
    // drop the reader out of settings.
    if (segments.length === 1) return { view: 'settings', section: null };
    if (segments.length === 2) return { view: 'settings', section: settingsSection(segments[1]) };
    return { view: 'list' };
  }
  if (segments[0] !== 'chat' || segments.length < 2) return { view: 'list' };
  const chatId = peerId(segments[1]);
  if (chatId === null) return { view: 'list' };
  if (segments.length === 2) return { view: 'chat', chatId, postId: null, topicId: null };
  // `/chat/:id/topic/:topicId[/post/:postId[/comments]]`: the topic segment
  // rides before the post segment, and the comments view drops it (the
  // discussion group is resolved engine-side by post).
  let index = 2;
  let topicId: number | null = null;
  if (segments[index] === 'topic') {
    topicId = positiveSegment(segments[index + 1]);
    if (topicId === null) return { view: 'list' };
    index += 2;
    if (segments.length === index) return { view: 'chat', chatId, postId: null, topicId };
  }
  if (segments[index] !== 'post' || segments.length < index + 2) return { view: 'list' };
  const postId = positiveSegment(segments[index + 1]);
  if (postId === null) return { view: 'list' };
  if (segments.length === index + 2) return { view: 'chat', chatId, postId, topicId };
  if (segments.length === index + 3 && segments[index + 2] === 'comments') return { view: 'comments', chatId, postId };
  return { view: 'list' };
}

export function pathForRoute(route: Route): string {
  if (route.view === 'list') return '/';
  if (route.view === 'archived') return '/archived';
  if (route.view === 'settings') return route.section === null ? '/settings' : `/settings/${route.section}`;
  if (route.view === 'chat') {
    const topic = route.topicId === null ? '' : `/topic/${String(route.topicId)}`;
    return route.postId === null
      ? `/chat/${String(route.chatId)}${topic}`
      : `/chat/${String(route.chatId)}${topic}/post/${String(route.postId)}`;
  }
  return `/chat/${String(route.chatId)}/post/${String(route.postId)}/comments`;
}

export function sameRoute(left: Route, right: Route): boolean {
  if (left.view !== right.view) return false;
  if (left.view === 'list' || left.view === 'archived') return true;
  if (left.view === 'settings') return right.view === 'settings' && left.section === right.section;
  if (right.view === 'list' || right.view === 'archived' || right.view === 'settings') return false;
  if (left.view === 'chat' && right.view === 'chat') {
    return left.chatId === right.chatId && left.postId === right.postId && left.topicId === right.topicId;
  }
  return left.chatId === right.chatId && left.postId === right.postId;
}

/**
The route of a chat, of a linked post, or of a comments thread.

A chat without a post is the plain chat screen; a post without a comments
thread is the post's chat; a comment id names the thread itself. `topicId`
names the forum topic beside the chat (null outside one) and is dropped on
the comments view, whose discussion group the engine resolves by post.
*/
export function routeForChat(chatId: PeerId, postId: number | null, commentId?: number, topicId: number | null = null): Route {
  if (postId === null) return { view: 'chat', chatId, postId: null, topicId };
  if (commentId === undefined) return { view: 'chat', chatId, postId, topicId };
  return { view: 'comments', chatId, postId };
}

/**
The view one step up: a comment thread returns to its post's chat, a settings
section returns to the settings index, the archive returns to the chat list,
a topic thread returns to its forum's topics list (the same chat without a
topic), and a plain chat returns to the list. Used as the fallback when a
history entry has no in-app parent.
*/
export function parentRoute(route: Route): Route {
  if (route.view === 'comments') return { view: 'chat', chatId: route.chatId, postId: route.postId, topicId: null };
  if (route.view === 'chat' && route.topicId !== null) return { view: 'chat', chatId: route.chatId, postId: null, topicId: null };
  if (route.view === 'settings' && route.section !== null) return { view: 'settings', section: null };
  return { view: 'list' };
}

function settingsSection(value: string | undefined): SettingsSection | null {
  return SETTINGS_SECTIONS.find((section) => section === value) ?? null;
}

function peerId(value: string | undefined): PeerId | null {
  if (value === undefined || !/^-?\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed !== 0 ? parsed : null;
}
