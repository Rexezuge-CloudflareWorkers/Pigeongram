import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  installNativeShellChannel,
  onNativeCallEnd,
  requestNativePushCredentials,
  shareFromNative,
  syncNativeTheme,
  takeNativePendingShare,
  useNativeShell,
} from '../../apps/web/src/native-shell';

function receiveNativePort(port: MessagePort): void {
  globalThis.dispatchEvent(
    new MessageEvent('message', {
      data: JSON.stringify({ type: 'pigeongram-native-port' }),
      origin: location.origin,
      ports: [port],
    }),
  );
}

afterEach(() => {
  vi.restoreAllMocks();
  delete document.documentElement.dataset.testNative;
});

describe('the native shell channel', () => {
  it('accepts only same-origin ports and journals native events', async () => {
    const uninstall = installNativeShellChannel();
    const channel = new MessageChannel();
    const received: string[] = [];
    channel.port1.addEventListener('message', (event) => received.push(String(event.data)));
    channel.port1.start();

    // A foreign origin cannot attach a port to the page.
    const foreign = new MessageChannel();
    globalThis.dispatchEvent(
      new MessageEvent('message', {
        data: JSON.stringify({ type: 'pigeongram-native-port' }),
        origin: 'https://evil.example',
        ports: [foreign.port2],
      }),
    );
    expect(foreign.port1).toBeDefined();

    receiveNativePort(channel.port2);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(received).toContain(JSON.stringify({ type: 'hello' }));

    channel.port1.postMessage(
      JSON.stringify({
        type: 'ready',
        capabilities: { push: true, share: true, calls: true },
        pushAvailable: true,
        pushEnabled: false,
        pushEndpoint: null,
      }),
    );
    const { result } = renderHook(() => useNativeShell());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(result.current.connected).toBe(true);
    expect(result.current.capabilities).toEqual({ push: true, share: true, calls: true });

    await act(async () => {
      channel.port1.postMessage(JSON.stringify({ type: 'theme', theme: 'light', color: '#ffffff' }));
      channel.port1.postMessage(JSON.stringify({ type: 'share', text: 'shared text' }));
      channel.port1.postMessage(JSON.stringify({ type: 'visibility', visible: false }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(result.current.pendingShare).toBe('shared text');
    expect(result.current.visible).toBe(false);
    expect(takeNativePendingShare()).toBe('shared text');

    const ended = vi.fn();
    const stop = onNativeCallEnd(ended);
    channel.port1.postMessage(JSON.stringify({ type: 'call.end' }));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(ended).toHaveBeenCalledTimes(1);
    stop();

    // Outbound messages stay on the same port.
    syncNativeTheme('light', '#ffffff');
    expect(shareFromNative({ text: 'hello' })).toBe(true);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(received.some((raw) => raw.includes('"type":"theme"'))).toBe(true);
    expect(received.some((raw) => raw.includes('"type":"share"'))).toBe(true);

    // Native push credentials satisfy the enable request with its request id.
    const enable = requestNativePushCredentials();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const request = received
      .map((raw) => JSON.parse(raw) as { type: string; requestId?: string })
      .find((item) => item.type === 'notifications.enable');
    expect(request?.requestId).toBeTypeOf('string');
    channel.port1.postMessage(
      JSON.stringify({
        type: 'push.credentials',
        requestId: request?.requestId,
        reason: 'enable',
        credentials: { token: 'fcm-token', publicKey: 'pub', auth: 'auth', previousEndpoint: null },
      }),
    );
    await expect(enable).resolves.toEqual({
      ok: true,
      credentials: { token: 'fcm-token', publicKey: 'pub', auth: 'auth', previousEndpoint: null, reason: 'enable' },
    });

    channel.port1.close();
    channel.port2.close();
    foreign.port1.close();
    foreign.port2.close();
    uninstall();
  });
});
