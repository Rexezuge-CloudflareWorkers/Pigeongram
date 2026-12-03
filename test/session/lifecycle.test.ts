import { afterEach, describe, expect, it, vi } from 'vitest';
import { readEngineConfig } from '../../packages/backend-services/src/session/config';
import { EngineError } from '../../packages/backend-services/src/session/errors';
import { SessionLifecycle, STOP_CATCH_UP_TIMEOUT_MS } from '../../packages/backend-services/src/session/lifecycle';
import type { LifecycleHost } from '../../packages/backend-services/src/session/lifecycle';

/**
The live session's exit.

`stopLive` runs on the socket-close event, which holds the Durable Object's
input gate: it must not wait for a `getDifference` replay that may take 25
seconds, and a `webSocketError` followed by `webSocketClose` must not tear
the connection down twice.
*/

interface Harness {
  lifecycle: SessionLifecycle;
  driver: {
    isAuthorized: ReturnType<typeof vi.fn>;
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    catchUp: ReturnType<typeof vi.fn>;
    hasActiveCall: boolean;
  };
  login: { running: boolean };
  hub: { broadcast: ReturnType<typeof vi.fn> };
  alarms: number[];
  waitUntil: ReturnType<typeof vi.fn>;
  store: {
    recordWake: ReturnType<typeof vi.fn>;
    counters: ReturnType<typeof vi.fn>;
  };
}

interface HarnessOptions {
  /**
  The clock the cadence reads, when a test wants a fixed target.
  */
  now?: () => number;
  /**
  An alarm already scheduled before the lifecycle is built. `undefined`
  keeps the harness's own array as the store.
  */
  existingAlarm?: number | null;
  /**
  Makes `setAlarm` reject, as an exhausted Free-plan write budget does.
  */
  failSetAlarm?: boolean;
  /**
  The cadence var, so a test can drive the bounds.
  */
  wakeIntervalSeconds?: string;
  /**
  Sockets already attached when the alarm runs, as a live tab would be.
  */
  sockets?: number;
}

function harness(options: HarnessOptions = {}): Harness {
  const alarms: number[] = [];
  const waitUntil = vi.fn();
  const driver = {
    isAuthorized: vi.fn(async () => true),
    connect: vi.fn(async () => {}),
    disconnect: vi.fn(async () => {}),
    catchUp: vi.fn(async () => {}),
    hasActiveCall: false,
  };
  const login = { running: false };
  const hub = { broadcast: vi.fn() };
  const state = {
    getWebSockets: () => Array.from({ length: options.sockets ?? 0 }, () => ({})),
    waitUntil,
    storage: {
      getAlarm: async () => (options.existingAlarm === undefined ? (alarms.at(-1) ?? null) : options.existingAlarm),
      setAlarm: async (time: number) => {
        if (options.failSetAlarm) throw new Error('storage write quota exceeded');
        alarms.push(time);
      },
    },
  };
  const store = {
    recordWake: vi.fn(),
    counters: vi.fn(() => ({ totalWakes: 0, failedWakes: 0, avgWakeMs: 0, updatesSeen: 0, lastWakeAt: null })),
  };
  const host = {
    driver,
    hub,
    login,
    state,
    store,
    config: readEngineConfig({ WAKE_INTERVAL_SECONDS: options.wakeIntervalSeconds ?? '300' }),
    now: options.now,
  } as unknown as LifecycleHost;
  return { lifecycle: new SessionLifecycle(host), driver, login, hub, alarms, waitUntil, store };
}

/**
A promise that never settles, so the replay is still "running".
*/
function pending(): Promise<void> {
  return new Promise(() => {});
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('SessionLifecycle.stopLive', () => {
  it('does not wait for a replay past the bounded grace, then disconnects', async () => {
    vi.useFakeTimers();
    const { lifecycle, driver } = harness();
    driver.catchUp.mockImplementation(pending);
    await lifecycle.ensureLive();
    expect(lifecycle.isLive).toBe(true);

    const stopping = lifecycle.stopLive();
    await vi.advanceTimersByTimeAsync(STOP_CATCH_UP_TIMEOUT_MS - 1);
    expect(driver.disconnect).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await stopping;

    expect(driver.disconnect).toHaveBeenCalledOnce();
    expect(lifecycle.isLive).toBe(false);
  });

  it('leaves a live session a hello re-established while the stop was awaiting', async () => {
    // The replay runs past the first stop's grace. A socket that says hello
    // meanwhile goes live again, and the stale stop must not disconnect the
    // connection that session is now using: the tab would silently go dark
    // until the next alarm.
    const { lifecycle, driver } = harness();
    const replay = Promise.withResolvers<void>();
    driver.catchUp.mockImplementationOnce(() => replay.promise);

    await lifecycle.ensureLive();
    const stopping = lifecycle.stopLive();
    await lifecycle.ensureLive();
    expect(lifecycle.isLive).toBe(true);

    replay.resolve();
    await stopping;

    expect(driver.disconnect).not.toHaveBeenCalled();
    expect(lifecycle.isLive).toBe(true);
  });

  it('is idempotent when close and error both report the last socket', async () => {
    const { lifecycle, driver } = harness();
    await lifecycle.ensureLive();
    await Promise.all([lifecycle.stopLive(), lifecycle.stopLive()]);
    expect(driver.disconnect).toHaveBeenCalledOnce();
  });

  it('keeps the connection while a call is up', async () => {
    const { lifecycle, driver, alarms } = harness();
    driver.hasActiveCall = true;
    await lifecycle.ensureLive();
    await lifecycle.stopLive();
    expect(driver.disconnect).not.toHaveBeenCalled();
    expect(alarms.length).toBeGreaterThan(0);
  });

  it('leaves the connection alone while a login is running', async () => {
    const { lifecycle, driver, login } = harness();
    await lifecycle.ensureLive();
    login.running = true;
    await lifecycle.stopLive();
    expect(driver.disconnect).not.toHaveBeenCalled();
  });

  it('disconnects and re-arms the wake cadence without a replay', async () => {
    const { lifecycle, driver, alarms } = harness();
    await lifecycle.ensureLive();
    await lifecycle.stopLive();
    expect(driver.disconnect).toHaveBeenCalledOnce();
    expect(alarms.at(-1)).toBeGreaterThan(Date.now());
  });

  it('reports a failed live start in copy the app can show, never the exception text', async () => {
    const { lifecycle, driver, hub, alarms } = harness();
    driver.connect.mockRejectedValue(new Error('no DC'));
    await lifecycle.ensureLive();
    expect(lifecycle.isLive).toBe(false);
    expect(hub.broadcast).toHaveBeenCalledWith({
      type: 'error',
      code: undefined,
      message: 'Live updates are unavailable right now — retrying…',
    });
    expect(JSON.stringify(hub.broadcast.mock.calls)).not.toContain('no DC');
    expect(alarms.length).toBeGreaterThan(0);
  });

  it('carries the code and its own sentence for a typed live failure', async () => {
    const { lifecycle, driver, hub } = harness();
    driver.connect.mockRejectedValue(new EngineError('Not connected to any DC', 503, 'unavailable'));
    await lifecycle.ensureLive();
    expect(hub.broadcast).toHaveBeenCalledWith({
      type: 'error',
      code: 'unavailable',
      message: 'Lost the connection to Telegram — retrying…',
    });
  });

  it('refuses to go live before the account is linked', async () => {
    const { lifecycle, driver, hub } = harness();
    driver.isAuthorized.mockResolvedValue(false);
    await lifecycle.ensureLive();
    expect(driver.connect).not.toHaveBeenCalled();
    expect(hub.broadcast).toHaveBeenCalledWith({ type: 'error', message: 'Not signed in' });
  });
});

describe('SessionLifecycle.runWake and alarm', () => {
  it('connects, replays, disconnects and records an authorized alarm wake', async () => {
    const { lifecycle, driver, alarms, store } = harness();

    await lifecycle.runWake('alarm');

    expect(driver.connect).toHaveBeenCalledOnce();
    expect(driver.catchUp).toHaveBeenCalledOnce();
    expect(driver.disconnect).toHaveBeenCalledOnce();
    // The connect must be up before the replay, and the replay done before the
    // connection is dropped: a disconnect in between would make the wake a
    // no-op that still looks successful in the log.
    expect(driver.connect.mock.invocationCallOrder[0]).toBeLessThan(driver.catchUp.mock.invocationCallOrder[0]);
    expect(driver.catchUp.mock.invocationCallOrder[0]).toBeLessThan(driver.disconnect.mock.invocationCallOrder[0]);
    expect(store.recordWake).toHaveBeenCalledWith(expect.objectContaining({ reason: 'alarm', ok: true, error: null }));
    expect(alarms.length).toBeGreaterThan(0);
  });

  it('leaves the connection up while a call is active', async () => {
    const { lifecycle, driver, store } = harness();
    driver.hasActiveCall = true;

    await lifecycle.runWake('manual');

    expect(driver.connect).toHaveBeenCalledOnce();
    expect(driver.disconnect).not.toHaveBeenCalled();
    expect(store.recordWake).toHaveBeenCalledWith(expect.objectContaining({ reason: 'manual', ok: true }));
  });

  it('leaves the connection up while the session is live', async () => {
    const { lifecycle, driver } = harness();
    await lifecycle.ensureLive();
    expect(lifecycle.isLive).toBe(true);

    await lifecycle.runWake('manual');

    expect(driver.disconnect).not.toHaveBeenCalled();
  });

  it('disconnects and records the failure when the replay throws', async () => {
    const { lifecycle, driver, store } = harness();
    driver.catchUp.mockRejectedValueOnce(new Error('boom'));

    await expect(lifecycle.runWake('alarm')).resolves.toBeDefined();

    expect(driver.disconnect).toHaveBeenCalledOnce();
    expect(store.recordWake).toHaveBeenCalledWith(expect.objectContaining({ ok: false, error: 'boom', reason: 'alarm' }));
  });

  it('records the failure without disconnecting a session that is still live', async () => {
    const { lifecycle, driver, store } = harness();
    await lifecycle.ensureLive();
    driver.catchUp.mockRejectedValueOnce(new Error('boom'));

    await lifecycle.runWake('manual');

    expect(driver.disconnect).not.toHaveBeenCalled();
    expect(store.recordWake).toHaveBeenCalledWith(expect.objectContaining({ reason: 'manual', ok: false, error: 'boom' }));
  });

  it('records the failure without disconnecting a call that is up', async () => {
    const { lifecycle, driver, store } = harness();
    driver.hasActiveCall = true;
    driver.catchUp.mockRejectedValueOnce(new Error('boom'));

    await lifecycle.runWake('manual');

    expect(driver.disconnect).not.toHaveBeenCalled();
    expect(store.recordWake).toHaveBeenCalledWith(expect.objectContaining({ ok: false, error: 'boom' }));
  });

  it('records a wake without connecting before the account is linked', async () => {
    const { lifecycle, driver, store } = harness();
    driver.isAuthorized.mockResolvedValue(false);

    await lifecycle.runWake('alarm');

    expect(driver.connect).not.toHaveBeenCalled();
    expect(driver.catchUp).not.toHaveBeenCalled();
    expect(store.recordWake).toHaveBeenCalledWith(expect.objectContaining({ reason: 'alarm', ok: true, error: null }));
  });

  it('still resolves when the wake log write is refused', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { lifecycle, driver, store } = harness();
    store.recordWake.mockImplementation(() => {
      throw new Error('quota');
    });

    await expect(lifecycle.runWake('alarm')).resolves.toBeDefined();

    // The replay itself still happened: the bookkeeping failure is not the
    // wake's failure.
    expect(driver.disconnect).toHaveBeenCalledOnce();
    expect(logged).toHaveBeenCalled();
  });

  it('arms the short idle alarm instead of waking during a login', async () => {
    const { lifecycle, driver, login, alarms } = harness();
    login.running = true;

    await lifecycle.alarm();

    expect(driver.connect).not.toHaveBeenCalled();
    expect(driver.catchUp).not.toHaveBeenCalled();
    expect(alarms.length).toBeGreaterThan(0);
    // `IDLE_RELEASE_MS`, not the 300 s cadence: the login holds the object and
    // the wake must run shortly after it finishes.
    expect(alarms.at(-1)! - Date.now()).toBeLessThan(300_000);
  });

  it('goes live instead of running a wake while a socket is attached', async () => {
    const { lifecycle, driver, store } = harness({ sockets: 1 });

    await lifecycle.alarm();

    expect(driver.connect).toHaveBeenCalledOnce();
    expect(lifecycle.isLive).toBe(true);
    expect(store.recordWake).not.toHaveBeenCalled();
  });

  it('runs an authorized wake when an idle alarm fires', async () => {
    const { lifecycle, driver, store } = harness();

    await lifecycle.alarm();

    expect(driver.connect).toHaveBeenCalledOnce();
    expect(driver.catchUp).toHaveBeenCalledOnce();
    expect(driver.disconnect).toHaveBeenCalledOnce();
    expect(store.recordWake).toHaveBeenCalledWith(expect.objectContaining({ reason: 'alarm', ok: true }));
  });
});

describe('SessionLifecycle wake cadence', () => {
  it('arms the next wake from the injected clock', async () => {
    const { lifecycle, alarms } = harness({ now: () => 1_000_000 });

    await lifecycle.armWake();

    expect(alarms).toEqual([1_300_000]);
  });

  it('leaves an alarm that already fires soon enough alone', async () => {
    // `setAlarm` is a row write on the Free plan, so a request that finds an
    // alarm at or before the target must not spend one.
    const { lifecycle, alarms } = harness({ now: () => 1_000_000, existingAlarm: 1_100_000 });

    await lifecycle.ensureArmed();

    expect(alarms).toEqual([]);
  });

  it('replaces an alarm that would fire after the cadence', async () => {
    const { lifecycle, alarms } = harness({ now: () => 1_000_000, existingAlarm: 2_000_000 });

    await lifecycle.ensureArmed();

    expect(alarms).toEqual([1_300_000]);
  });

  it('repairs a missing alarm, which a rejected write can leave behind', async () => {
    const { lifecycle, alarms } = harness({ now: () => 1_000_000, existingAlarm: null });

    await lifecycle.ensureArmed();

    expect(alarms).toEqual([1_300_000]);
  });

  it('falls back to the default cadence for a var below the floor', async () => {
    const { lifecycle, alarms } = harness({ now: () => 1_000_000, wakeIntervalSeconds: '10' });

    await lifecycle.armWake();

    expect(alarms).toEqual([1_300_000]);
  });

  it('re-arms after a refused live start, whose alarm was already consumed', async () => {
    // An anonymous client must never reach the updates loop, but refusing to
    // go live cannot leave the object without an alarm: nothing else would
    // wake it until a browser happened to open the app again.
    const { lifecycle, driver, hub, alarms } = harness({ now: () => 1_000_000 });
    driver.isAuthorized.mockResolvedValue(false);

    await lifecycle.ensureLive();

    expect(driver.connect).not.toHaveBeenCalled();
    expect(hub.broadcast).toHaveBeenCalledWith({ type: 'error', message: 'Not signed in' });
    expect(alarms).toEqual([1_300_000]);
  });

  it('swallows a rejected alarm write, so the request still answers', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { lifecycle, alarms } = harness({ now: () => 1_000_000, failSetAlarm: true });

    await expect(lifecycle.armWake()).resolves.toBeUndefined();

    expect(alarms).toEqual([]);
    const line = JSON.parse(logged.mock.calls[0]?.[0] as string) as Record<string, unknown>;
    expect(line).toMatchObject({
      level: 'error',
      message: 'alarm.arm_failed',
      fields: { args: ['error=[Error]'] },
    });
  });
});
