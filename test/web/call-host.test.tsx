import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClientSocketMessage, UpdateEvent } from '../../apps/web/src/types';

/**
The join between the calls controller and the updates socket. The socket's
handler is created when the socket attaches, so it must see the latest app
handler; the controller needs a send function before the socket exists; and
only a reconnected socket asks the app to resync.
*/

const updates = vi.hoisted(() => ({
  onUpdate: null as ((update: UpdateEvent) => void) | null,
  onReady: null as ((resync: boolean) => void) | null,
  send: vi.fn<(message: ClientSocketMessage) => void>(),
  connected: true,
}));

const calls = vi.hoisted(() => ({
  send: null as ((message: ClientSocketMessage) => void) | null,
  handleUpdate: vi.fn(),
  startCall: vi.fn(),
  accept: vi.fn(),
  decline: vi.fn(),
  hangUp: vi.fn(),
  toggleMute: vi.fn(),
  dismiss: vi.fn(),
  view: null as null | { chatId: number },
  remoteStream: null,
}));

vi.mock('../../apps/web/src/hooks', () => ({
  useUpdatesSocket: (_enabled: boolean, onUpdate: (update: UpdateEvent) => void, onReady: (resync: boolean) => void) => {
    updates.onUpdate = onUpdate;
    updates.onReady = onReady;
    return { connected: updates.connected, send: updates.send };
  },
}));

vi.mock('../../apps/web/src/calls/controller', () => ({
  useCalls: (send: (message: ClientSocketMessage) => void) => {
    calls.send = send;
    return calls;
  },
}));

vi.mock('../../apps/web/src/components/CallOverlay', () => ({ CallOverlay: () => null }));

const { useCallHost } = await import('../../apps/web/src/calls/host');

function options() {
  return {
    enabled: true,
    onUpdate: vi.fn(),
    onResync: vi.fn(),
    findChat: vi.fn(() => null),
    onError: vi.fn(),
  };
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  calls.view = null;
  updates.connected = true;
});

describe('useCallHost', () => {
  beforeEach(() => {
    calls.handleUpdate.mockReset();
    updates.send.mockReset();
  });

  it('passes an update to both the app and the call controller', () => {
    const host = options();
    renderHook(() => useCallHost(host));
    const update: UpdateEvent = { type: 'read', chatId: 1, maxId: 10, unread: 0, inbox: true };

    act(() => updates.onUpdate?.(update));

    expect(host.onUpdate).toHaveBeenCalledWith(update);
    expect(calls.handleUpdate).toHaveBeenCalledWith(update);
  });

  it('uses the newest app handler without reconnecting the socket', () => {
    const first = options();
    const { rerender } = renderHook(({ host }) => useCallHost(host), { initialProps: { host: first } });
    const second = options();

    rerender({ host: second });
    act(() => updates.onUpdate?.({ type: 'read', chatId: 1, maxId: 10, unread: 0, inbox: true }));

    expect(first.onUpdate).not.toHaveBeenCalled();
    expect(second.onUpdate).toHaveBeenCalledTimes(1);
  });

  it('resyncs only when the socket reports a reconnect', () => {
    const host = options();
    renderHook(() => useCallHost(host));

    act(() => updates.onReady?.(false));
    expect(host.onResync).not.toHaveBeenCalled();

    act(() => updates.onReady?.(true));
    expect(host.onResync).toHaveBeenCalledTimes(1);
  });

  it('forwards a controller message to the socket once it is attached', () => {
    renderHook(() => useCallHost(options()));
    const message: ClientSocketMessage = { type: 'ping' };

    act(() => calls.send?.(message));

    expect(updates.send).toHaveBeenCalledWith(message);
  });

  it('reports the socket connection and whether a call is up', () => {
    updates.connected = false;
    const { result, rerender } = renderHook(() => useCallHost(options()));
    expect(result.current.connected).toBe(false);
    expect(result.current.callActive).toBe(false);

    calls.view = { chatId: 9 };
    rerender();
    expect(result.current.callActive).toBe(true);
  });

  it('names the call chat from the app list and dismisses the active call', () => {
    calls.view = { chatId: 9 };
    const host = options();
    host.findChat.mockReturnValue({ id: 9, title: 'Alice' } as never);

    const { result } = renderHook(() => useCallHost(host));
    // The overlay is a `Presence` wrapper (so the call can animate out); the
    // call element it holds is the child.
    const element = result.current.overlay as { props: { children: { props: { chat: unknown; onDismiss: () => void } } | null } } | null;

    expect(host.findChat).toHaveBeenCalledWith(9);
    expect(element?.props.children?.props.chat).toEqual({ id: 9, title: 'Alice' });

    act(() => element?.props.children?.props.onDismiss());

    expect(calls.dismiss).toHaveBeenCalledTimes(1);
  });

  it('does not offer a dismiss when no call is up', () => {
    const { result } = renderHook(() => useCallHost(options()));
    const element = result.current.overlay as { props: { children: unknown } } | null;
    expect(element?.props.children ?? null).toBeNull();
  });
});
