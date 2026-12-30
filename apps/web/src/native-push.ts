import { useEffect } from 'react';
import { subscribePush, unsubscribePush } from './api';
import { confirmNativePush, takeNativePendingRefresh, useNativeShell, type NativePushCredentials } from './native-shell';

/**
The SPA half of native push registration.

The Android shell owns the FCM token and the P-256 key pair, generates them
only after the reader turns notifications on, and reports a rotated token on
the next channel connection. This module registers that endpoint with the
engine under the same `fcm:` contract the browser's Web Push authorities use;
the shell only marks it confirmed after the engine accepted it.
*/

function nativePushEndpoint(credentials: Pick<NativePushCredentials, 'token'>): string {
  return `fcm:${credentials.token}`;
}

/**
Registers one native device. A token rotation retires the previous endpoint
only after the new one succeeded, so a failed network call never loses the
old registration.
*/
export async function registerNativePush(credentials: NativePushCredentials): Promise<string> {
  const endpoint = nativePushEndpoint(credentials);
  await subscribePush({
    endpoint,
    keys: { p256dh: credentials.publicKey, auth: credentials.auth },
  });
  if (credentials.previousEndpoint !== null && credentials.previousEndpoint !== endpoint) {
    await unsubscribePush(credentials.previousEndpoint).catch(() => {});
  }
  confirmNativePush(endpoint);
  return endpoint;
}

/**
Drains a rotated FCM token reported while the app was closed. Mounted with
the signed-in shell, not only with the Settings screen, so the next open
heals the subscription even if the reader never visits Settings.
*/
export function useNativePushSync(): void {
  const native = useNativeShell();
  const pending = native.pendingRefresh;
  useEffect(() => {
    if (pending === null) return;
    const credentials = takeNativePendingRefresh();
    if (credentials === null) return;
    void registerNativePush(credentials).catch((error: unknown) => {
      console.error('[push] native token refresh failed', error);
    });
  }, [pending]);
}
