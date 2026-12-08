import { describe, expect, it } from 'vitest';
import { SHELL_URL, isCacheableMediaUrl, isPassthroughPath, isUsablePrecacheResponse } from '../../apps/web/sw/routes';

/**
The service worker's routing rules.

These are the rules that keep the Cloudflare Access gate intact, so they
are asserted here rather than trusted to a comment.
*/
describe('the service worker routes', () => {
  it('keeps the account plane out of the shell', () => {
    expect(isPassthroughPath('/user')).toBe(true);
    expect(isPassthroughPath('/user/state')).toBe(true);
    expect(isPassthroughPath('/user/login')).toBe(true);
    expect(isPassthroughPath('/user/file')).toBe(true);
    expect(isPassthroughPath('/api')).toBe(true);
    expect(isPassthroughPath('/api/health')).toBe(true);
  });

  it('serves the shell for the app own paths', () => {
    expect(isPassthroughPath('/')).toBe(false);
    expect(isPassthroughPath('/archived')).toBe(false);
    expect(isPassthroughPath('/chat/123')).toBe(false);
    expect(isPassthroughPath('/chat/123/post/9/comments')).toBe(false);
  });

  it('matches the prefixes on a path boundary', () => {
    // `/usersettings` is the app's own path, not the account plane.
    expect(isPassthroughPath('/usersettings')).toBe(false);
    expect(isPassthroughPath('/apiary')).toBe(false);
  });

  it('caches only the three media byte routes', () => {
    expect(isCacheableMediaUrl(new URL('https://example.test/user/file?chatId=2&messageId=3'))).toBe(true);
    expect(isCacheableMediaUrl(new URL('https://example.test/user/avatar?chatId=2&size=small&v=1'))).toBe(true);
    expect(isCacheableMediaUrl(new URL('https://example.test/user/sticker?documentId=42&v=1&thumb=1'))).toBe(true);
    expect(isCacheableMediaUrl(new URL('https://example.test/user/file?chatId=2&messageId=3&download=1'))).toBe(false);
    expect(isCacheableMediaUrl(new URL('https://example.test/user/state'))).toBe(false);
    expect(isCacheableMediaUrl(new URL('https://example.test/user/rpc'))).toBe(false);
    expect(isCacheableMediaUrl(new URL('https://example.test/user/updates'))).toBe(false);
    expect(isCacheableMediaUrl(new URL('https://example.test/user/login'))).toBe(false);
    expect(isCacheableMediaUrl(new URL('https://example.test/user/upload'))).toBe(false);
    expect(isCacheableMediaUrl(new URL('https://example.test/user/push/subscribe'))).toBe(false);
    expect(isCacheableMediaUrl(new URL('https://example.test/api/health'))).toBe(false);
  });

  it('falls back to the document Pages serves', () => {
    expect(SHELL_URL).toBe('/index.html');
  });

  it('accepts a precached response whose type matches its URL', () => {
    expect(isUsablePrecacheResponse('https://example.test/assets/index-abc123.js', 'application/javascript')).toBe(true);
    expect(isUsablePrecacheResponse('https://example.test/assets/index-abc123.js', 'text/javascript; charset=utf-8')).toBe(true);
    expect(isUsablePrecacheResponse('https://example.test/assets/index-abc123.css', 'text/css; charset=utf-8')).toBe(true);
    expect(isUsablePrecacheResponse('https://example.test/index.html', 'text/html; charset=utf-8')).toBe(true);
    expect(isUsablePrecacheResponse('https://example.test/icon-192.png', 'image/png')).toBe(true);
    expect(isUsablePrecacheResponse('https://example.test/manifest.webmanifest', 'application/manifest+json')).toBe(true);
  });

  it('rejects the SPA fallback HTML stored under an asset URL', () => {
    // The blank-page failure: Pages answers a missing hashed asset with the
    // shell document, and serving that body as a module script is refused.
    expect(isUsablePrecacheResponse('https://example.test/assets/index-abc123.js', 'text/html; charset=utf-8')).toBe(false);
    expect(isUsablePrecacheResponse('https://example.test/assets/index-abc123.js', null)).toBe(false);
    expect(isUsablePrecacheResponse('https://example.test/assets/index-abc123.css', 'text/html; charset=utf-8')).toBe(false);
    expect(isUsablePrecacheResponse('https://example.test/icon-192.png', 'text/html; charset=utf-8')).toBe(false);
    expect(isUsablePrecacheResponse('https://example.test/manifest.webmanifest', 'text/html; charset=utf-8')).toBe(false);
  });

  it('classifies by pathname, so revision parameters and navigations are safe', () => {
    expect(isUsablePrecacheResponse('https://example.test/assets/index-abc123.js?__WB_REVISION__=1', 'text/html')).toBe(false);
    expect(isUsablePrecacheResponse('https://example.test/index.html?__WB_REVISION__=1', 'text/html')).toBe(true);
    // An extensionless navigation URL promises no type: the shell is welcome.
    expect(isUsablePrecacheResponse('https://example.test/chat/123', 'text/html')).toBe(true);
    expect(isUsablePrecacheResponse('https://example.test/', 'text/html')).toBe(true);
  });
});
