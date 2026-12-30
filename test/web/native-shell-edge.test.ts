import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  confirmNativePush,
  disableNativePush,
  installNativeShellChannel,
  onNativeCallEnd,
  requestNativePushCredentials,
  setNativeCallState,
  shareFromNative,
  syncNativeTheme,
  takeNativePendingRefresh,
  takeNativePendingShare,
  useNativeShell,
} from '../../apps/web/src/native-shell';

const channels: MessageChannel[] = [];
let uninstall: (() => void) | null = null;

function newChannel(): MessageChannel {
  const channel = new MessageChannel();
  channels.push(channel);
  return channel;
}

function bridgeMessage(data: unknown, ports: MessagePort[] = [], origin = location.origin): void {
  globalThis.dispatchEvent(new MessageEvent('message', { data, origin, ports }));
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function send(port: MessagePort, message: unknown): Promise<void> {
  await act(async () => {
    port.postMessage(typeof message === 'string' ? message : JSON.stringify(message));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  uninstall?.();
  uninstall = null;
  for (const channel of channels.splice(0)) {
    channel.port1.close();
    channel.port2.close();
  }
});

describe('native shell channel edge cases', () => {
  it('covers disconnected, malformed and protocol-frame paths', async () => {
    const { result } = renderHook(() => useNativeShell());
    expect(result.current.connected).toBe(false);

    // Calls while no port is attached exercise the no-op/early-return paths.
    syncNativeTheme('dark', '#123456');
    syncNativeTheme('dark', 'not-a-color');
    expect(shareFromNative({ text: 'before' })).toBe(false);
    setNativeCallState({ active: true, title: 'Call' });
    disableNativePush();
    confirmNativePush(null);
    await expect(requestNativePushCredentials()).resolves.toEqual({ ok: false, problem: 'unsupported' });
    expect(takeNativePendingRefresh()).toBeNull();
    expect(takeNativePendingShare()).toBeNull();

    uninstall = installNativeShellChannel();

    // Window handshake rejects foreign origins, unparsable/non-record data,
    // wrong message types and a missing transferred port.
    const ignored = newChannel();
    bridgeMessage(JSON.stringify({ type: 'pigeongram-native-port' }), [ignored.port2], 'https://evil.example');
    bridgeMessage('not json', [ignored.port2]);
    bridgeMessage('42', [ignored.port2]);
    bridgeMessage(JSON.stringify({ type: 'something-else' }), [ignored.port2]);
    bridgeMessage({ type: 'pigeongram-native-port' }, []);

    const channel = newChannel();
    const received: string[] = [];
    let enableRequests = 0;
    const nextRequestId = (): string => {
      const requests = received
        .map((raw) => JSON.parse(raw) as { type?: string; requestId?: string })
        .filter((item) => item.type === 'notifications.enable');
      const requestId = requests[enableRequests]?.requestId;
      enableRequests += 1;
      expect(requestId).toBeTypeOf('string');
      return requestId as string;
    };
    channel.port1.addEventListener('message', (event) => received.push(String(event.data)));
    channel.port1.start();
    // An already-parsed handshake record is accepted as well as the Android
    // WebView's JSON string form.
    bridgeMessage({ type: 'pigeongram-native-port' }, [channel.port2]);
    await settle();
    expect(received).toContain(JSON.stringify({ type: 'hello' }));

    // Port frames that are not JSON objects are ignored.
    await send(channel.port1, 7);
    await send(channel.port1, 'not json');
    await send(channel.port1, '[]');
    await send(channel.port1, { type: 'unknown-frame' });

    // A ready with malformed capabilities still connects, with every
    // capability false and a null endpoint.
    await send(channel.port1, {
      type: 'ready',
      capabilities: 'bad',
      pushAvailable: true,
      pushEnabled: false,
      pushEndpoint: '',
    });
    expect(result.current.connected).toBe(true);
    expect(result.current.capabilities).toEqual({ push: false, share: false, calls: false });
    expect(result.current.pushAvailable).toBe(true);
    expect(result.current.pushEndpoint).toBeNull();
    expect(shareFromNative({ text: 'off' })).toBe(false);
    setNativeCallState({ active: true });
    await expect(requestNativePushCredentials()).resolves.toEqual({ ok: false, problem: 'unsupported' });

    // Enabling the capabilities and endpoint surface lets every outbound
    // command run. Partial capabilities cover each boolean branch.
    await send(channel.port1, {
      type: 'ready',
      capabilities: { push: 'yes', share: true, calls: false },
      pushAvailable: false,
      pushEnabled: true,
      pushEndpoint: 'fcm:old',
    });
    expect(result.current.capabilities).toEqual({ push: false, share: true, calls: false });
    expect(result.current.pushAvailable).toBe(false);
    expect(result.current.pushEndpoint).toBe('fcm:old');
    expect(shareFromNative({ text: 'enabled' })).toBe(true);

    await send(channel.port1, {
      type: 'ready',
      capabilities: { push: true, share: true, calls: true },
      pushAvailable: true,
      pushEnabled: false,
      pushEndpoint: null,
    });
    expect(result.current.capabilities).toEqual({ push: true, share: true, calls: true });

    await act(async () => {
      confirmNativePush('fcm:one');
      confirmNativePush(null);
      disableNativePush();
      syncNativeTheme('light', '#aabbcc');
      syncNativeTheme('light', 'bad');
      setNativeCallState({ active: true, chatId: -100_123, title: 'Ada', muted: true });
      setNativeCallState({ active: false });
      expect(shareFromNative({ text: 'hello', url: '/user/file?chatId=1' })).toBe(true);
    });
    await settle();
    expect(received.some((raw) => raw.includes('"type":"notifications.confirm"'))).toBe(true);
    expect(received.some((raw) => raw.includes('"type":"notifications.disable"'))).toBe(true);
    expect(received.some((raw) => raw.includes('"type":"theme"'))).toBe(true);
    expect(received.some((raw) => raw.includes('"type":"call"'))).toBe(true);
    expect(result.current.pushEnabled).toBe(false);

    await send(channel.port1, { type: 'push.status', enabled: true, endpoint: 'fcm:new' });
    expect(result.current.pushEnabled).toBe(true);
    expect(result.current.pushEndpoint).toBe('fcm:new');
    await send(channel.port1, { type: 'push.status', enabled: false, endpoint: '' });
    expect(result.current.pushEnabled).toBe(false);
    expect(result.current.pushEndpoint).toBeNull();

    await send(channel.port1, { type: 'visibility', visible: true });
    expect(result.current.visible).toBe(true);
    await send(channel.port1, { type: 'visibility', visible: false });
    expect(result.current.visible).toBe(false);

    // Shares queue in order and empty shares are dropped.
    await send(channel.port1, { type: 'share', text: '' });
    await send(channel.port1, { type: 'share', text: 'first' });
    await send(channel.port1, { type: 'share', text: 'second' });
    expect(result.current.pendingShare).toBe('first');
    await act(async () => {
      expect(takeNativePendingShare()).toBe('first');
    });
    expect(result.current.pendingShare).toBe('second');
    await act(async () => {
      expect(takeNativePendingShare()).toBe('second');
      expect(takeNativePendingShare()).toBeNull();
    });
    expect(result.current.pendingShare).toBeNull();

    // Call-end listeners can be removed and malformed push failures resolve
    // pending requests with the failed problem.
    const ended = vi.fn();
    const stopEnded = onNativeCallEnd(ended);
    await send(channel.port1, { type: 'call.end' });
    expect(ended).toHaveBeenCalledTimes(1);
    stopEnded();

    // An unsolicited refresh is held until the shell drains it; an enable
    // without a request id is ignored.
    await send(channel.port1, {
      type: 'push.credentials',
      reason: 'refresh',
      credentials: { token: 'rotated', publicKey: 'pub', auth: 'auth', previousEndpoint: '' },
    });
    expect(result.current.pendingRefresh).toEqual({
      token: 'rotated',
      publicKey: 'pub',
      auth: 'auth',
      previousEndpoint: null,
      reason: 'refresh',
    });
    await act(async () => {
      expect(takeNativePendingRefresh()).toEqual({
        token: 'rotated',
        publicKey: 'pub',
        auth: 'auth',
        previousEndpoint: null,
        reason: 'refresh',
      });
      expect(takeNativePendingRefresh()).toBeNull();
    });
    await send(channel.port1, {
      type: 'push.credentials',
      reason: 'enable',
      credentials: { token: 'ignored', publicKey: 'pub', auth: 'auth', previousEndpoint: 'fcm:old' },
    });
    expect(result.current.pendingRefresh).toBeNull();

    // Malformed credentials resolve a waiting enable request as failed.
    const malformed = requestNativePushCredentials();
    await settle();
    const malformedId = nextRequestId();
    await send(channel.port1, {
      type: 'push.credentials',
      requestId: malformedId,
      credentials: { token: '', publicKey: 'pub', auth: 'auth' },
    });
    await expect(malformed).resolves.toEqual({ ok: false, problem: 'failed' });
    await send(channel.port1, { type: 'push.credentials', requestId: malformedId, credentials: null });
    await send(channel.port1, { type: 'push.credentials', credentials: null });

    for (const broken of [
      { token: 'fcm', publicKey: '', auth: 'auth' },
      { token: 'fcm', publicKey: 'pub', auth: '' },
    ]) {
      const request = requestNativePushCredentials();
      await settle();
      const id = nextRequestId();
      await send(channel.port1, { type: 'push.credentials', requestId: id, credentials: broken });
      await expect(request).resolves.toEqual({ ok: false, problem: 'failed' });
    }

    // A valid credentials response with a non-string previous endpoint and an
    // explicit enable reason resolves the request.
    const enabled = requestNativePushCredentials();
    await settle();
    const enabledId = nextRequestId();
    await send(channel.port1, {
      type: 'push.credentials',
      requestId: enabledId,
      reason: 'enable',
      credentials: { token: 'fcm', publicKey: 'pub', auth: 'auth', previousEndpoint: 9 },
    });
    await expect(enabled).resolves.toEqual({
      ok: true,
      credentials: { token: 'fcm', publicKey: 'pub', auth: 'auth', previousEndpoint: null, reason: 'enable' },
    });

    // Each push error problem maps onto the documented result.
    for (const [problem, expected] of [
      ['denied', 'denied'],
      ['unsupported', 'unsupported'],
      ['other', 'failed'],
    ] as const) {
      const request = requestNativePushCredentials();
      await settle();
      const id = nextRequestId();
      await send(channel.port1, { type: 'push.error', requestId: id, problem });
      await expect(request).resolves.toEqual({ ok: false, problem: expected });
    }
    await send(channel.port1, { type: 'push.error', problem: 'denied' });
    await send(channel.port1, { type: 'push.error', requestId: 'unknown-request', problem: 'denied' });

    // A port that refuses a message makes the enable flow fail without
    // throwing, and the timeout branch resolves after thirty seconds.
    const originalPost = channel.port2.postMessage;
    channel.port2.postMessage = (() => {
      throw new Error('closed');
    }) as typeof channel.port2.postMessage;
    expect(shareFromNative({ text: 'failure' })).toBe(false);
    await expect(requestNativePushCredentials()).resolves.toEqual({ ok: false, problem: 'unsupported' });
    channel.port2.postMessage = originalPost;

    vi.useFakeTimers();
    const timedOut = requestNativePushCredentials();
    await vi.advanceTimersByTimeAsync(30_000);
    await expect(timedOut).resolves.toEqual({ ok: false, problem: 'failed' });
    vi.useRealTimers();
  });
});
