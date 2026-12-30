import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { subscribePush, unsubscribePush } from '../../apps/web/src/api';
import { registerNativePush, useNativePushSync } from '../../apps/web/src/native-push';
import {
  confirmNativePush,
  disableNativePush,
  requestNativePushCredentials,
  takeNativePendingRefresh,
  useNativeShell,
  type NativePushCredentials,
  type NativeShellSnapshot,
} from '../../apps/web/src/native-shell';
import { useNotifications } from '../../apps/web/src/pwa/useNotifications';

vi.mock('../../apps/web/src/api', () => ({
  subscribePush: vi.fn(async () => ({ ok: true as const })),
  unsubscribePush: vi.fn(async () => ({ ok: true as const })),
}));

vi.mock('../../apps/web/src/native-shell', () => ({
  confirmNativePush: vi.fn(),
  disableNativePush: vi.fn(),
  requestNativePushCredentials: vi.fn(),
  takeNativePendingRefresh: vi.fn(),
  useNativeShell: vi.fn(),
}));

const CREDENTIALS: NativePushCredentials = {
  token: 'fcm-token',
  publicKey: 'public-key',
  auth: 'auth-secret',
  previousEndpoint: null,
  reason: 'enable',
};

function snapshot(overrides: Partial<NativeShellSnapshot> = {}): NativeShellSnapshot {
  return {
    connected: true,
    capabilities: { push: true, share: true, calls: true },
    pushAvailable: true,
    pushEnabled: false,
    pushEndpoint: null,
    pendingRefresh: null,
    pendingShare: null,
    visible: true,
    ...overrides,
  };
}

beforeEach(() => {
  vi.mocked(subscribePush).mockResolvedValue({ ok: true } as never);
  vi.mocked(unsubscribePush).mockResolvedValue({ ok: true } as never);
  vi.mocked(useNativeShell).mockReturnValue(snapshot());
  vi.mocked(takeNativePendingRefresh).mockReturnValue(null);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('native push enrollment', () => {
  it('registers the FCM endpoint with the app encryption keys', async () => {
    await expect(registerNativePush(CREDENTIALS)).resolves.toBe('fcm:fcm-token');
    expect(subscribePush).toHaveBeenCalledWith({
      endpoint: 'fcm:fcm-token',
      keys: { p256dh: 'public-key', auth: 'auth-secret' },
    });
    expect(unsubscribePush).not.toHaveBeenCalled();
    expect(confirmNativePush).toHaveBeenCalledWith('fcm:fcm-token');
  });

  it('retires the previous endpoint only after the replacement lands', async () => {
    await registerNativePush({ ...CREDENTIALS, previousEndpoint: 'fcm:old-token', reason: 'refresh' });
    expect(subscribePush).toHaveBeenCalledWith(expect.objectContaining({ endpoint: 'fcm:fcm-token' }));
    expect(unsubscribePush).toHaveBeenCalledWith('fcm:old-token');
    expect(confirmNativePush).toHaveBeenCalledWith('fcm:fcm-token');
  });

  it('does not retire an endpoint that already equals the new one', async () => {
    await registerNativePush({ ...CREDENTIALS, previousEndpoint: 'fcm:fcm-token', reason: 'refresh' });
    expect(unsubscribePush).not.toHaveBeenCalled();
    expect(confirmNativePush).toHaveBeenCalledWith('fcm:fcm-token');
  });

  it('keeps the old registration when the replacement is refused', async () => {
    vi.mocked(subscribePush).mockRejectedValueOnce(new Error('offline'));
    await expect(registerNativePush({ ...CREDENTIALS, previousEndpoint: 'fcm:old-token', reason: 'refresh' })).rejects.toThrow('offline');
    expect(unsubscribePush).not.toHaveBeenCalled();
    expect(confirmNativePush).not.toHaveBeenCalled();
  });

  it('ignores the sync effect when no refresh is pending or it was already drained', () => {
    renderHook(() => useNativePushSync());
    expect(takeNativePendingRefresh).not.toHaveBeenCalled();

    vi.mocked(useNativeShell).mockReturnValue(snapshot({ pendingRefresh: { ...CREDENTIALS, reason: 'refresh' } }));
    vi.mocked(takeNativePendingRefresh).mockReturnValue(null);
    renderHook(() => useNativePushSync());
    expect(takeNativePendingRefresh).toHaveBeenCalledTimes(1);
    expect(subscribePush).not.toHaveBeenCalled();
  });

  it('drains a rotated token reported while the app was closed', async () => {
    vi.mocked(useNativeShell).mockReturnValue(
      snapshot({
        pushEnabled: true,
        pushEndpoint: 'fcm:old-token',
        pendingRefresh: { ...CREDENTIALS, previousEndpoint: 'fcm:old-token', reason: 'refresh' },
      }),
    );
    vi.mocked(takeNativePendingRefresh).mockReturnValue({
      ...CREDENTIALS,
      previousEndpoint: 'fcm:old-token',
      reason: 'refresh',
    });
    renderHook(() => useNativePushSync());
    await waitFor(() => expect(confirmNativePush).toHaveBeenCalledWith('fcm:fcm-token'));
    expect(takeNativePendingRefresh).toHaveBeenCalledTimes(1);
    expect(unsubscribePush).toHaveBeenCalledWith('fcm:old-token');
  });
});

describe('the native notification toggle', () => {
  it('enrolls through the shell instead of the browser service worker', async () => {
    vi.mocked(requestNativePushCredentials).mockResolvedValue({ ok: true, credentials: CREDENTIALS });
    const onProblem = vi.fn();
    const { result } = renderHook(() => useNotifications(onProblem));
    expect(result.current.availability).toBe('ready');
    expect(result.current.enabled).toBe(false);

    await act(async () => {
      await result.current.toggle();
    });

    expect(requestNativePushCredentials).toHaveBeenCalledTimes(1);
    expect(subscribePush).toHaveBeenCalledWith({
      endpoint: 'fcm:fcm-token',
      keys: { p256dh: 'public-key', auth: 'auth-secret' },
    });
    expect(confirmNativePush).toHaveBeenCalledWith('fcm:fcm-token');
    expect(onProblem).not.toHaveBeenCalled();
  });

  it('reports a native permission refusal without subscribing', async () => {
    vi.mocked(requestNativePushCredentials).mockResolvedValue({ ok: false, problem: 'denied' });
    const onProblem = vi.fn();
    const { result } = renderHook(() => useNotifications(onProblem));
    await act(async () => {
      await result.current.toggle();
    });
    expect(onProblem).toHaveBeenCalledWith('denied');
    expect(subscribePush).not.toHaveBeenCalled();
  });

  it('unsubscribes and turns the shell registration off', async () => {
    vi.mocked(useNativeShell).mockReturnValue(snapshot({ pushEnabled: true, pushEndpoint: 'fcm:fcm-token' }));
    const onProblem = vi.fn();
    const { result } = renderHook(() => useNotifications(onProblem));
    expect(result.current.enabled).toBe(true);

    await act(async () => {
      await result.current.toggle();
    });

    expect(unsubscribePush).toHaveBeenCalledWith('fcm:fcm-token');
    expect(disableNativePush).toHaveBeenCalledTimes(1);
    expect(requestNativePushCredentials).not.toHaveBeenCalled();
    expect(onProblem).not.toHaveBeenCalled();
  });
});
