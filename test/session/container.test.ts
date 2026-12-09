import { describe, expect, it, vi } from 'vitest';
import type { MessageDto } from '../../packages/backend-services/src/types';
import type { TelegramDriver } from '../../packages/backend-services/src/session/driver';
import type { EngineDeps } from '../../packages/backend-services/src/session/engine';
import { createEngineContainer, Tokens } from '../../packages/backend-services/src/session/container';
import { createNodeTransactionalStorage, openNodeDatabase } from './node-sql';

/**
The Durable Object's composition root.

A container that created a fresh collaborator on every `get` would quietly
break the engine: two stores would write to the same tables through different
caches, and a second driver would own a second Telegram client. These checks
pin the singleton shape and the test override seam.
*/
function makeContainer(overrides: EngineDeps = {}): ReturnType<typeof createEngineContainer> {
  const transaction = createNodeTransactionalStorage(openNodeDatabase());
  const state = {
    storage: {
      sql: transaction.sql,
      transactionSync: transaction.transactionSync,
      getAlarm: async () => null,
      setAlarm: async () => {},
      getWebSockets: () => [],
      waitUntil: () => {},
    },
  } as unknown as DurableObjectState;
  return createEngineContainer(state, {} as CloudflareEnv, overrides, () => 1_000_000, {
    onLoginSettled: () => {},
    onLoginFailed: () => {},
    stateSnapshot: async () => ({ phase: 'unauthorized', authorized: false, me: null }),
  });
}

describe('engine composition root', () => {
  it('memoizes collaborators as singletons', () => {
    const container = makeContainer();
    expect(container.get(Tokens.store)).toBe(container.get(Tokens.store));
    expect(container.get(Tokens.lifecycle)).toBe(container.get(Tokens.lifecycle));
    expect(container.has(Tokens.lifecycle)).toBe(true);
  });

  it('honours a replaced driver and the shared clock', () => {
    const driver = { rpc: vi.fn() } as unknown as TelegramDriver;
    const container = makeContainer({ driver });
    expect(container.get(Tokens.driver)).toBe(driver);
    expect(container.get(Tokens.now)()).toBe(1_000_000);
    expect(container.get(Tokens.config).wakeIntervalMs).toBe(300_000);
  });

  it('resolves the hub and login flow without a construction cycle', () => {
    const container = makeContainer();
    expect(container.get(Tokens.hub)).toBe(container.get(Tokens.hub));
    expect(container.get(Tokens.login)).toBe(container.get(Tokens.login));
    expect(container.get(Tokens.loginApi)).toBe(container.get(Tokens.loginApi));
  });

  it('closes the hub over the lifecycle rather than a partially built object', () => {
    // The hub and the lifecycle need each other; the container's memoization
    // is what makes the closure resolve. Asking for the hub first must not
    // build a second lifecycle.
    const container = makeContainer();
    const hub = container.get(Tokens.hub);
    expect(hub).toBeDefined();
    expect(container.get(Tokens.lifecycle)).toBe(container.get(Tokens.lifecycle));
  });

  it('asks the driver whether a chat is muted before notifying', () => {
    // The notifier's muted check is wired to the driver's memory here, not
    // to a stub: a muted chat must never reach the pending batch.
    const isMuted = vi.fn(() => true);
    const isBlocked = vi.fn(() => true);
    const driver = { isMuted, isBlocked } as unknown as TelegramDriver;
    const transaction = createNodeTransactionalStorage(openNodeDatabase());
    const state = {
      storage: {
        sql: transaction.sql,
        transactionSync: transaction.transactionSync,
        getAlarm: async () => null,
        setAlarm: async () => {},
        getWebSockets: () => [],
        waitUntil: () => {},
      },
    } as unknown as DurableObjectState;
    const container = createEngineContainer(state, { VAPID_PRIVATE_KEY: 'test-key' } as CloudflareEnv, { driver }, () => 1_000_000, {
      onLoginSettled: () => {},
      onLoginFailed: () => {},
      stateSnapshot: async () => ({ phase: 'unauthorized', authorized: false, me: null }),
    });

    container.get(Tokens.notifier).offer({
      type: 'new_message',
      message: { chatId: 42, id: 1, outgoing: false } as MessageDto,
    });

    expect(isMuted).toHaveBeenCalledWith(42);
  });

  it('asks the driver whether a chat is blocked before notifying', () => {
    const isMuted = vi.fn(() => false);
    const isBlocked = vi.fn(() => true);
    const driver = { isMuted, isBlocked } as unknown as TelegramDriver;
    const transaction = createNodeTransactionalStorage(openNodeDatabase());
    const state = {
      storage: {
        sql: transaction.sql,
        transactionSync: transaction.transactionSync,
        getAlarm: async () => null,
        setAlarm: async () => {},
        getWebSockets: () => [],
        waitUntil: () => {},
      },
    } as unknown as DurableObjectState;
    const container = createEngineContainer(state, { VAPID_PRIVATE_KEY: 'test-key' } as CloudflareEnv, { driver }, () => 1_000_000, {
      onLoginSettled: () => {},
      onLoginFailed: () => {},
      stateSnapshot: async () => ({ phase: 'unauthorized', authorized: false, me: null }),
    });

    container.get(Tokens.notifier).offer({
      type: 'new_message',
      message: { chatId: 42, id: 1, outgoing: false } as MessageDto,
    });

    expect(isBlocked).toHaveBeenCalledWith(42);
  });

  it('honours a replaced notifier and push subscription table', () => {
    const notifier = { offer: vi.fn(), flush: vi.fn() };
    const pushSubscriptions = { upsert: vi.fn(), remove: vi.fn(), clear: vi.fn(), list: () => [] };
    const container = makeContainer({ notifier: notifier as never, pushSubscriptions: pushSubscriptions as never });

    expect(container.get(Tokens.notifier)).toBe(notifier);
    expect(container.get(Tokens.pushSubscriptions)).toBe(pushSubscriptions);
  });
});
