import { isWebSocketUpgrade } from '@rexezuge/http';
import { describe, expect, it } from 'vitest';
import { checkBridgeOrigin, checkSocketOrigin, configuredOrigins } from '../../packages/backend-services/src/session/origin';

/**
The bridge's CSRF boundary, on the kit's `checkOrigin`.

The allowlist is the request's own URL and the deployment's configured origins.
Nothing else may pass: a client controls `Origin`, `Referer`, `Host` and
`Sec-Fetch-Site`, so a rule that trusts any of them on its own is a bypass rather
than a defense.
*/

function request(url: string, headers: Record<string, string> = {}, method = 'POST'): Request {
  return new Request(url, { method, headers });
}

describe('checkBridgeOrigin', () => {
  it('admits a mutation from the request’s own origin', () => {
    expect(checkBridgeOrigin(request('https://app.example/user/rpc', { origin: 'https://app.example' }))).toBeNull();
  });

  it('falls back to the Referer when Origin is absent', () => {
    expect(checkBridgeOrigin(request('https://app.example/user/rpc', { referer: 'https://app.example/chat/1' }))).toBeNull();
  });

  it('refuses a mutation with neither header (fail closed)', () => {
    expect(checkBridgeOrigin(request('https://app.example/user/rpc'))?.status).toBe(403);
  });

  it('refuses another origin, and a malformed one', () => {
    expect(checkBridgeOrigin(request('https://app.example/user/rpc', { origin: 'https://evil.example' }))?.status).toBe(403);
    expect(checkBridgeOrigin(request('https://app.example/user/rpc', { origin: 'not a url' }))?.status).toBe(403);
  });

  it('never trusts the Host header', () => {
    const rejection = checkBridgeOrigin(
      request('https://worker.internal/user/rpc', { host: 'app.example', origin: 'https://app.example' }),
    );
    expect(rejection?.status).toBe(403);
  });

  it('never admits on Sec-Fetch-Site alone, and refuses a declared cross-site request', () => {
    expect(checkBridgeOrigin(request('https://app.example/user/rpc', { 'sec-fetch-site': 'same-origin' }))?.status).toBe(403);
    const crossSite = request('https://app.example/user/rpc', { origin: 'https://app.example', 'sec-fetch-site': 'cross-site' });
    expect(checkBridgeOrigin(crossSite)?.status).toBe(403);
  });

  it('trusts the configured origins, normalized, and only those', () => {
    const env = {
      PAGES_ORIGIN: ' https://app.example/ ',
      ALLOWED_ORIGINS: 'https://preview.example, ,not a url,https://second.example/path',
    };
    for (const origin of ['https://app.example', 'https://preview.example', 'https://second.example']) {
      expect(checkBridgeOrigin(request('https://worker.internal/user/rpc', { origin }), env), origin).toBeNull();
    }
    expect(checkBridgeOrigin(request('https://worker.internal/user/rpc', { origin: 'https://other.example' }), env)?.status).toBe(403);
  });

  it('lets a safe request through', () => {
    expect(checkBridgeOrigin(request('https://app.example/user/state', {}, 'GET'))).toBeNull();
  });

  it('checks the update socket upgrade as the mutation it is', () => {
    const upgrade = (headers: Record<string, string>) =>
      request('https://app.example/user/updates', { upgrade: 'websocket', ...headers }, 'GET');
    expect(isWebSocketUpgrade(upgrade({}))).toBe(true);
    expect(checkBridgeOrigin(upgrade({ origin: 'https://app.example' }))).toBeNull();
    expect(checkBridgeOrigin(upgrade({ origin: 'https://evil.example' }))?.status).toBe(403);
    expect(checkBridgeOrigin(upgrade({}))?.status).toBe(403);
    expect(checkBridgeOrigin(upgrade({ referer: 'https://app.example/chat' }))).toBeNull();
  });
});

describe('checkSocketOrigin', () => {
  it('checks a request headed for the socket even without an Upgrade header', () => {
    const plain = (headers: Record<string, string>) => request('https://app.example/user/updates', headers, 'GET');
    expect(checkSocketOrigin(plain({}))?.status).toBe(403);
    expect(checkSocketOrigin(plain({ origin: 'https://evil.example' }))?.status).toBe(403);
    expect(checkSocketOrigin(plain({ origin: 'https://app.example' }))).toBeNull();
  });
});

describe('configuredOrigins', () => {
  it('splits, trims and drops blanks', () => {
    expect(configuredOrigins({ ALLOWED_ORIGINS: 'a, ,b', PAGES_ORIGIN: ' c ' })).toEqual(['a', 'b', 'c']);
    expect(configuredOrigins({})).toEqual([]);
  });
});
