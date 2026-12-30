import { useCallback, useEffect, useState } from 'react';
import { HttpStatusError } from '@rexezuge/web/api';
import { subscribePush, unsubscribePush } from '../api';
import { registerNativePush } from '../native-push';
import { disableNativePush, requestNativePushCredentials, useNativeShell } from '../native-shell';
import { vapidPublicKey } from './vapid';

/**
The notification toggle's device half.

A subscription is local to the browser and is sent to the account's engine
once. The switch reads its initial state from `pushManager`, so a reload
does not lie about whether this device is subscribed; the engine is never
read on a screen just to render a toggle.

The service worker is registered only in a production build, so the same
gate applies here: no half-working switch in development. The VAPID key has a
state of its own — a deployment that never generated one is not a browser
that cannot subscribe, and the reader can act on the difference.
*/
export type NotificationProblem = 'unsupported' | 'unconfigured' | 'denied' | 'service' | 'failed' | 'limit';

/**
Why the switch is or is not there. `unconfigured` is the deployment's VAPID
key, `unsupported` is the browser, and `ready` is a switch that can work.
*/
type NotificationAvailability = 'ready' | 'unconfigured' | 'unsupported';

export interface NotificationsState {
  readonly availability: NotificationAvailability;
  readonly enabled: boolean;
  readonly busy: boolean;
  /**
  Turns push on or off, reporting only the outcome the reader can act on.
  */
  readonly toggle: () => Promise<void>;
}

/**
How long to wait before the one retry. A push service that refused the first
attempt often accepts the next one; a network that cannot reach it at all
fails both and is reported as a service problem.
*/
const RETRY_DELAY_MS = 250;

function availability(): NotificationAvailability {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator) || !('PushManager' in globalThis) || !('Notification' in globalThis)) {
    return 'unsupported';
  }
  return vapidPublicKey() === null ? 'unconfigured' : 'ready';
}

function errorName(error: unknown): string {
  return typeof error === 'object' && error !== null && 'name' in error ? String(error.name) : '';
}

function isRetryable(error: unknown): boolean {
  const name = errorName(error);
  return name === 'AbortError' || name === 'InvalidStateError' || name === 'NetworkError';
}

/**
Maps a subscription failure onto the sentence the reader can act on. The
browser's own names are what tell a missing permission apart from an
unreachable push service, which is the difference between changing a browser
setting and changing a network.
*/
function problemOf(error: unknown): NotificationProblem {
  switch (errorName(error)) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
    case 'SecurityError': {
      return 'denied';
    }
    case 'NotSupportedError': {
      return 'unsupported';
    }
    case 'InvalidAccessError': {
      return 'unconfigured';
    }
    case 'AbortError':
    case 'NetworkError': {
      return 'service';
    }
    default: {
      return 'failed';
    }
  }
}

async function delay(milliseconds: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, milliseconds));
}

/**
Subscribes, replacing a subscription the browser still holds — which is what
a VAPID key rotation leaves behind — and retrying once when the push service
refuses the first attempt. A plain service failure leaves any existing
subscription alone rather than tearing down one that still works.
*/
async function subscribe(registration: ServiceWorkerRegistration, key: Uint8Array<ArrayBuffer>): Promise<PushSubscription> {
  const options = { userVisibleOnly: true, applicationServerKey: key };
  try {
    return await registration.pushManager.subscribe(options);
  } catch (error) {
    if (!isRetryable(error)) throw error;
    if (errorName(error) === 'InvalidStateError') {
      const stale = await registration.pushManager.getSubscription().catch(() => null);
      await stale?.unsubscribe().catch(() => {});
    }
    await delay(RETRY_DELAY_MS);
    return registration.pushManager.subscribe(options);
  }
}

export function useNotifications(onProblem: (problem: NotificationProblem) => void): NotificationsState {
  const native = useNativeShell();
  const current: NotificationAvailability = native.connected
    ? native.pushAvailable && native.capabilities.push
      ? 'ready'
      : 'unconfigured'
    : availability();
  const [browserEnabled, setBrowserEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const enabled = native.connected ? native.pushEnabled : browserEnabled;

  useEffect(() => {
    if (native.connected || current !== 'ready') return;
    let active = true;
    void navigator.serviceWorker.ready
      .then((registration) => registration.pushManager.getSubscription())
      .then((subscription) => {
        if (active) setBrowserEnabled(subscription !== null);
      })
      .catch(() => {
        // A browser that refuses the push manager leaves the switch off.
      });
    return () => {
      active = false;
    };
  }, [current, native.connected]);

  const toggle = useCallback(async (): Promise<void> => {
    if (current !== 'ready' || busy) return;
    setBusy(true);
    try {
      if (native.connected) {
        if (enabled) {
          const endpoint = native.pushEndpoint;
          if (endpoint !== null) await unsubscribePush(endpoint).catch(() => onProblem('failed'));
          disableNativePush();
          return;
        }
        const result = await requestNativePushCredentials();
        if (!result.ok) {
          onProblem(result.problem);
          return;
        }
        try {
          await registerNativePush(result.credentials);
        } catch (error) {
          if (error instanceof HttpStatusError && error.status === 409) onProblem('limit');
          else onProblem('failed');
        }
        return;
      }

      if (enabled) {
        // Stop receiving locally even when the engine cannot be reached: the
        // browser is the authority for this device's subscription.
        const registration = await navigator.serviceWorker.ready;
        const existing = await registration.pushManager.getSubscription();
        if (existing) {
          await unsubscribePush(existing.endpoint).catch(() => onProblem('failed'));
          await existing.unsubscribe();
        }
        setBrowserEnabled(false);
        return;
      }

      // Ask first, while the click is still the user gesture the browser wants.
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        onProblem('denied');
        return;
      }
      const key = vapidPublicKey();
      if (!key) {
        onProblem('unconfigured');
        return;
      }

      const registration = await navigator.serviceWorker.ready;
      const subscription = await subscribe(registration, key);
      try {
        const json = subscription.toJSON();
        if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) throw new Error('The subscription has no keys');
        await subscribePush({
          endpoint: json.endpoint,
          keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
          expirationTime: json.expirationTime,
        });
      } catch (error) {
        // A rejected subscription is not usable: undo it so the next toggle
        // starts clean instead of looking enabled with no engine record.
        await subscription.unsubscribe().catch(() => {});
        if (error instanceof HttpStatusError && error.status === 409) onProblem('limit');
        else onProblem('failed');
        return;
      }
      setBrowserEnabled(true);
    } catch (error) {
      // The reader cannot open a console, so the toast is the actionable part
      // and this line is what a bug report can quote.
      console.error('[push] subscription failed', error);
      onProblem(problemOf(error));
    } finally {
      setBusy(false);
    }
  }, [busy, current, enabled, native.connected, native.pushEndpoint, onProblem]);

  return { availability: current, enabled, busy, toggle };
}
