import { useSyncExternalStore } from 'react';

/**
The page half of the Android WebView shell's narrow channel.

The shell transfers one `WebMessagePort` to the page after a document
finishes loading, targeted at the deployed origin. Every frame is JSON over
that port; no JavaScript interface object is exposed to the page, so a
compromised bundle cannot reach native code except through these messages.
The page validates the origin and shape of every frame before acting on it.
*/

export type NativeTheme = 'dark' | 'light';

interface NativeCapabilities {
  readonly push: boolean;
  readonly share: boolean;
  readonly calls: boolean;
}

export interface NativePushCredentials {
  readonly token: string;
  readonly publicKey: string;
  readonly auth: string;
  readonly previousEndpoint: string | null;
  readonly reason: 'enable' | 'refresh';
}

export interface NativeShellSnapshot {
  readonly connected: boolean;
  readonly capabilities: NativeCapabilities;
  readonly pushAvailable: boolean;
  readonly pushEnabled: boolean;
  readonly pushEndpoint: string | null;
  readonly pendingRefresh: NativePushCredentials | null;
  readonly pendingShare: string | null;
  readonly visible: boolean;
}

export interface NativeSharePayload {
  readonly text?: string;
  readonly url?: string;
  readonly fileName?: string;
}

export interface NativeCallState {
  readonly active: boolean;
  readonly chatId?: number;
  readonly title?: string;
  readonly muted?: boolean;
}

type PushProblem = 'denied' | 'unsupported' | 'failed';
type PushRequestResult = { ok: true; credentials: NativePushCredentials } | { ok: false; problem: PushProblem };

const EMPTY_CAPABILITIES: NativeCapabilities = { push: false, share: false, calls: false };
const INITIAL_SNAPSHOT: NativeShellSnapshot = {
  connected: false,
  capabilities: EMPTY_CAPABILITIES,
  pushAvailable: false,
  pushEnabled: false,
  pushEndpoint: null,
  pendingRefresh: null,
  pendingShare: null,
  visible: true,
};

let snapshot = INITIAL_SNAPSHOT;
let port: MessagePort | null = null;
let sequence = 0;
const listeners = new Set<() => void>();
const callEndListeners = new Set<() => void>();
const pendingPush = new Map<string, (result: PushRequestResult) => void>();
const shareQueue: string[] = [];

function update(patch: Partial<NativeShellSnapshot>): void {
  snapshot = { ...snapshot, ...patch };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot(): NativeShellSnapshot {
  return snapshot;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function nullableEndpoint(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function credentialsOf(value: unknown, reason: NativePushCredentials['reason']): NativePushCredentials | null {
  if (!isRecord(value)) return null;
  const token = text(value.token);
  const publicKey = text(value.publicKey);
  const auth = text(value.auth);
  if (token.length === 0 || publicKey.length === 0 || auth.length === 0) return null;
  return { token, publicKey, auth, previousEndpoint: nullableEndpoint(value.previousEndpoint), reason };
}

function problemOf(value: unknown): PushProblem {
  return value === 'denied' || value === 'unsupported' ? value : 'failed';
}

function resolvePush(requestId: string, result: PushRequestResult): void {
  const resolve = pendingPush.get(requestId);
  if (!resolve) return;
  pendingPush.delete(requestId);
  resolve(result);
}

function handleMessage(raw: unknown): void {
  if (typeof raw !== 'string') return;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return;
  }
  if (!isRecord(parsed)) return;
  switch (parsed.type) {
    case 'ready': {
      const capabilities = isRecord(parsed.capabilities) ? parsed.capabilities : {};
      update({
        connected: true,
        capabilities: {
          push: capabilities.push === true,
          share: capabilities.share === true,
          calls: capabilities.calls === true,
        },
        pushAvailable: parsed.pushAvailable === true,
        pushEnabled: parsed.pushEnabled === true,
        pushEndpoint: nullableEndpoint(parsed.pushEndpoint),
      });
      break;
    }
    case 'push.credentials': {
      const credentials = credentialsOf(parsed.credentials, parsed.reason === 'enable' ? 'enable' : 'refresh');
      if (credentials === null) {
        const requestId = text(parsed.requestId);
        if (requestId.length > 0) resolvePush(requestId, { ok: false, problem: 'failed' });
        break;
      }
      const requestId = text(parsed.requestId);
      if (requestId.length > 0) {
        resolvePush(requestId, { ok: true, credentials });
      } else if (credentials.reason === 'refresh') {
        update({ pendingRefresh: credentials });
      }
      break;
    }
    case 'push.error': {
      const requestId = text(parsed.requestId);
      if (requestId.length > 0) resolvePush(requestId, { ok: false, problem: problemOf(parsed.problem) });
      break;
    }
    case 'push.status': {
      update({
        pushEnabled: parsed.enabled === true,
        pushEndpoint: nullableEndpoint(parsed.endpoint),
      });
      break;
    }
    case 'visibility': {
      update({ visible: parsed.visible !== false });
      break;
    }
    case 'share': {
      const shared = text(parsed.text);
      if (shared.length > 0) {
        shareQueue.push(shared);
        if (shareQueue.length === 1) update({ pendingShare: shared });
      }
      break;
    }
    case 'call.end': {
      for (const listener of callEndListeners) listener();
      break;
    }
    // No default
  }
}

function attachPort(next: MessagePort): void {
  port?.close();
  port = next;
  update({ connected: false });
  next.addEventListener('message', (event) => handleMessage(event.data));
  next.start();
  post({ type: 'hello' });
}

function post(message: Record<string, unknown>): boolean {
  try {
    port?.postMessage(JSON.stringify(message));
    return port !== null;
  } catch {
    return false;
  }
}

/**
Installs the one window listener that accepts the shell's port. Called once
at module load, before the async i18n paint, because the shell posts the port
on `pageFinished` and a listener added later would miss it.
*/
export function installNativeShellChannel(): () => void {
  const onMessage = (event: MessageEvent): void => {
    if (event.origin !== location.origin) return;
    // Android WebView carries WebMessage data as a JSON string, while tests
    // and future hosts may hand over an already-parsed record.
    let data: unknown = event.data;
    if (typeof data === 'string') {
      try {
        data = JSON.parse(data);
      } catch {
        return;
      }
    }
    if (!isRecord(data) || data.type !== 'pigeongram-native-port') return;
    const next = event.ports[0];
    if (!next) return;
    attachPort(next);
  };
  window.addEventListener('message', onMessage);
  return () => window.removeEventListener('message', onMessage);
}

export function useNativeShell(): NativeShellSnapshot {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function takeNativePendingShare(): string | null {
  const share = shareQueue.shift() ?? null;
  if (share !== null) update({ pendingShare: shareQueue[0] ?? null });
  return share;
}

export function takeNativePendingRefresh(): NativePushCredentials | null {
  const refresh = snapshot.pendingRefresh;
  if (refresh !== null) update({ pendingRefresh: null });
  return refresh;
}

export function onNativeCallEnd(listener: () => void): () => void {
  callEndListeners.add(listener);
  return () => callEndListeners.delete(listener);
}

export async function requestNativePushCredentials(): Promise<PushRequestResult> {
  if (!snapshot.connected || !snapshot.capabilities.push) return { ok: false, problem: 'unsupported' };
  const requestId = `push-${++sequence}`;
  return await new Promise<PushRequestResult>((resolve) => {
    const timer = setTimeout(() => {
      pendingPush.delete(requestId);
      resolve({ ok: false, problem: 'failed' });
    }, 30_000);
    pendingPush.set(requestId, (result) => {
      clearTimeout(timer);
      resolve(result);
    });
    if (post({ type: 'notifications.enable', requestId })) {
      return;
    }

    clearTimeout(timer);
    pendingPush.delete(requestId);
    resolve({ ok: false, problem: 'unsupported' });
  });
}

export function confirmNativePush(endpoint: string | null): void {
  post({ type: 'notifications.confirm', endpoint });
  if (endpoint === null) update({ pushEnabled: false, pushEndpoint: null });
  else update({ pushEnabled: true, pushEndpoint: endpoint });
}

export function disableNativePush(): void {
  post({ type: 'notifications.disable' });
  update({ pushEnabled: false, pushEndpoint: null });
}

export function syncNativeTheme(theme: NativeTheme, color: string): void {
  if (!/^#[0-9a-f]{6}$/i.test(color)) return;
  post({ type: 'theme', theme, color });
}

export function setNativeCallState(state: NativeCallState): void {
  if (!snapshot.connected || !snapshot.capabilities.calls) return;
  post({
    type: 'call',
    active: state.active,
    ...(state.chatId !== undefined && { chatId: state.chatId }),
    ...(state.title !== undefined && { title: state.title }),
    ...(state.muted !== undefined && { muted: state.muted }),
  });
}

export function shareFromNative(payload: NativeSharePayload): boolean {
  if (!snapshot.connected || !snapshot.capabilities.share) return false;
  return post({ type: 'share', ...payload });
}
