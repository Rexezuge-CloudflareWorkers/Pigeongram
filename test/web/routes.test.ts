import { describe, expect, it } from 'vitest';
import { parentRoute, pathForRoute, routeForChat, routeForPath, sameRoute } from '../../apps/web/src/routes';
import type { Route, SettingsSection } from '../../apps/web/src/routes';

const chat = (chatId: number, postId: number | null = null, topicId: number | null = null): Route => ({
  view: 'chat',
  chatId,
  postId,
  topicId,
});
const comments = (postId: number): Route => ({ view: 'comments', chatId: 2, postId });
const archived: Route = { view: 'archived' };
const settings = (section: SettingsSection | null = null): Route => ({ view: 'settings', section });

describe('routeForPath', () => {
  it('reads the chat list from the root and from unknown paths', () => {
    expect(routeForPath('/')).toEqual({ view: 'list' });
    expect(routeForPath('')).toEqual({ view: 'list' });
    expect(routeForPath('/nope')).toEqual({ view: 'list' });
    expect(routeForPath('/chat')).toEqual({ view: 'list' });
    expect(routeForPath('/chat/abc')).toEqual({ view: 'list' });
    expect(routeForPath('/chat/0')).toEqual({ view: 'list' });
    expect(routeForPath('/chat/2/extra')).toEqual({ view: 'list' });
    expect(routeForPath('/chat/2/post')).toEqual({ view: 'list' });
    expect(routeForPath('/chat/2/post/0')).toEqual({ view: 'list' });
    expect(routeForPath('/chat/2/post/5/nope')).toEqual({ view: 'list' });
    expect(routeForPath('/chat/2/topic')).toEqual({ view: 'list' });
    expect(routeForPath('/chat/2/topic/0')).toEqual({ view: 'list' });
    expect(routeForPath('/chat/2/topic/-1')).toEqual({ view: 'list' });
    expect(routeForPath('/chat/2/topic/abc')).toEqual({ view: 'list' });
    expect(routeForPath('/chat/2/topic/7/extra')).toEqual({ view: 'list' });
    expect(routeForPath('/chat/2/topic/7/post')).toEqual({ view: 'list' });
  });

  it('reads a chat, a linked post and a comments thread', () => {
    expect(routeForPath('/chat/2')).toEqual(chat(2));
    expect(routeForPath('/chat/-1000000000030')).toEqual(chat(-1_000_000_000_030));
    expect(routeForPath('/chat/2/')).toEqual(chat(2));
    expect(routeForPath('/chat/2/post/42')).toEqual(chat(2, 42));
    expect(routeForPath('/chat/2/post/42/')).toEqual(chat(2, 42));
    expect(routeForPath('/chat/2/post/42/comments')).toEqual(comments(42));
  });

  it('reads a forum topic, its post, and drops the topic on comments', () => {
    expect(routeForPath('/chat/2/topic/7')).toEqual(chat(2, null, 7));
    expect(routeForPath('/chat/2/topic/1')).toEqual(chat(2, null, 1));
    expect(routeForPath('/chat/2/topic/7/post/42')).toEqual(chat(2, 42, 7));
    expect(routeForPath('/chat/2/topic/7/post/42/comments')).toEqual(comments(42));
    expect(routeForPath('/chat/-100/topic/7/post/42/')).toEqual(chat(-100, 42, 7));
  });

  it('decodes segments before parsing ids', () => {
    expect(routeForPath('/chat/%32')).toEqual(chat(2));
    expect(routeForPath('/chat/2/%70ost/42')).toEqual(chat(2, 42));
  });

  it('reads the archive from its own path', () => {
    expect(routeForPath('/archived')).toEqual(archived);
    expect(routeForPath('/archived/')).toEqual(archived);
    // Anything deeper is not a screen the app knows, so it falls back to the
    // chat list rather than stranding the reader on an empty archive.
    expect(routeForPath('/archived/2')).toEqual({ view: 'list' });
  });

  it('reads settings and its sections', () => {
    expect(routeForPath('/settings')).toEqual(settings());
    expect(routeForPath('/settings/')).toEqual(settings());
    expect(routeForPath('/settings/privacy')).toEqual(settings('privacy'));
    expect(routeForPath('/settings/appearance')).toEqual(settings('appearance'));
    expect(routeForPath('/settings/notifications')).toEqual(settings('notifications'));
    expect(routeForPath('/settings/data')).toEqual(settings('data'));
    expect(routeForPath('/settings/storage')).toEqual(settings('storage'));
    expect(routeForPath('/settings/sessions')).toEqual(settings('sessions'));
  });

  it('falls back to the settings index for an unknown section', () => {
    // A mistyped section is still settings: the screen must not drop the
    // reader out to the chat list.
    expect(routeForPath('/settings/nope')).toEqual(settings());
    // A path deeper than a section is not a screen, so it is the list again.
    expect(routeForPath('/settings/data/extra')).toEqual({ view: 'list' });
  });
});

describe('pathForRoute', () => {
  it('is the inverse of routeForPath for every route', () => {
    const routes = [
      { view: 'list' } as const,
      archived,
      settings(),
      settings('privacy'),
      settings('appearance'),
      settings('notifications'),
      settings('data'),
      settings('storage'),
      settings('sessions'),
      chat(2),
      chat(2, 42),
      chat(2, null, 7),
      chat(2, 42, 7),
      chat(-1_000_000_000_030, 7),
      comments(42),
    ];
    for (const route of routes) {
      expect(routeForPath(pathForRoute(route))).toEqual(route);
    }
  });

  it('writes canonical paths', () => {
    expect(pathForRoute({ view: 'list' })).toBe('/');
    expect(pathForRoute(archived)).toBe('/archived');
    expect(pathForRoute(settings())).toBe('/settings');
    expect(pathForRoute(settings('data'))).toBe('/settings/data');
    expect(pathForRoute(settings('privacy'))).toBe('/settings/privacy');
    expect(pathForRoute(chat(2))).toBe('/chat/2');
    expect(pathForRoute(chat(2, null, 7))).toBe('/chat/2/topic/7');
    expect(pathForRoute(chat(2, 42, 7))).toBe('/chat/2/topic/7/post/42');
    expect(pathForRoute(chat(-1_000_000_000_030, 42))).toBe('/chat/-1000000000030/post/42');
    expect(pathForRoute(comments(42))).toBe('/chat/2/post/42/comments');
  });
});

describe('sameRoute', () => {
  it('compares the view and every id', () => {
    expect(sameRoute({ view: 'list' }, { view: 'list' })).toBe(true);
    expect(sameRoute(archived, archived)).toBe(true);
    expect(sameRoute(archived, { view: 'list' })).toBe(false);
    expect(sameRoute(chat(2), chat(2))).toBe(true);
    expect(sameRoute(chat(2), chat(2, 5))).toBe(false);
    expect(sameRoute(chat(2, 5), chat(2, 6))).toBe(false);
    expect(sameRoute(chat(2, null, 7), chat(2, null, 7))).toBe(true);
    expect(sameRoute(chat(2, null, 7), chat(2, null, 8))).toBe(false);
    expect(sameRoute(chat(2, null, 7), chat(2))).toBe(false);
    expect(sameRoute(chat(2, 42, 7), chat(2, 42))).toBe(false);
    expect(sameRoute(chat(2), chat(3))).toBe(false);
    expect(sameRoute(chat(2, 5), comments(5))).toBe(false);
    expect(sameRoute(comments(5), comments(5))).toBe(true);
    expect(sameRoute({ view: 'list' }, chat(2))).toBe(false);
    expect(sameRoute(settings(), settings())).toBe(true);
    expect(sameRoute(settings('data'), settings('data'))).toBe(true);
    expect(sameRoute(settings(), settings('data'))).toBe(false);
    expect(sameRoute(settings('data'), settings('appearance'))).toBe(false);
    expect(sameRoute(settings('data'), { view: 'list' })).toBe(false);
    expect(sameRoute({ view: 'list' }, settings('data'))).toBe(false);
    expect(sameRoute(settings('data'), chat(2))).toBe(false);
  });
});

describe('parentRoute', () => {
  it('steps comments back to their post and chats back to the list', () => {
    expect(parentRoute(comments(42))).toEqual(chat(2, 42));
    expect(parentRoute(chat(2, 42))).toEqual({ view: 'list' });
    expect(parentRoute(chat(2))).toEqual({ view: 'list' });
    expect(parentRoute({ view: 'list' })).toEqual({ view: 'list' });
    expect(parentRoute(archived)).toEqual({ view: 'list' });
    expect(parentRoute(settings())).toEqual({ view: 'list' });
    expect(parentRoute(settings('data'))).toEqual(settings());
    expect(parentRoute(settings('privacy'))).toEqual(settings());
    expect(parentRoute(settings('appearance'))).toEqual(settings());
  });

  it('steps a topic thread back to the topics list, and a plain chat to the list', () => {
    expect(parentRoute(chat(2, null, 7))).toEqual(chat(2));
    expect(parentRoute(chat(2, 42, 7))).toEqual(chat(2));
    expect(parentRoute(chat(2, null, 1))).toEqual(chat(2));
  });
});

describe('routeForChat', () => {
  it('carries a topic beside the chat and its post, and drops it on comments', () => {
    expect(routeForChat(2, null)).toEqual(chat(2));
    expect(routeForChat(2, null, undefined, 7)).toEqual(chat(2, null, 7));
    expect(routeForChat(2, 42, undefined, 7)).toEqual(chat(2, 42, 7));
    expect(routeForChat(2, 42, 9, 7)).toEqual(comments(42));
    expect(routeForChat(2, 42, 9)).toEqual(comments(42));
  });
});
