import { LogManager } from '@mtcute/core/utils.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WorkerPlatform } from '../../packages/provider-clients/src/mtproto/platform';

/**
mtcute's platform surface inside a Durable Object.

The class is small but load-bearing: it is what keeps mtcute from reaching
for browser events workerd does not have, and it is the only place mtcute's
log lines are formatted for Workers Logs.
*/

afterEach(() => {
  vi.restoreAllMocks();
});

const PREFIX = '[INFO] [Rexezuge-CloudflareWorkers/Telegram-Web-Client] [mtcute]';

describe('WorkerPlatform', () => {
  const platform = new WorkerPlatform();

  it('reports the worker as an always-online device with no exit hook', () => {
    expect(platform.getDeviceModel()).toBe('Cloudflare Workers');
    expect(platform.isOnline()).toBe(true);
    expect(platform.getDefaultLogLevel()).toBeNull();

    const stop = platform.beforeExit();
    expect(stop).toBeTypeOf('function');
    expect(stop()).toBeUndefined();
  });

  it('routes warnings and below through console.warn', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const log = vi.spyOn(console, 'info').mockImplementation(() => {});

    platform.log(0, LogManager.WARN, 'transport', 'retrying %d', [3]);

    expect(warn).toHaveBeenCalledWith('[WARN] [Rexezuge-CloudflareWorkers/Telegram-Web-Client] [mtcute]', '[transport] retrying 3');
    expect(log).not.toHaveBeenCalled();
  });

  it('routes everything above WARN through the info level', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const log = vi.spyOn(console, 'info').mockImplementation(() => {});

    platform.log(0, LogManager.WARN + 1, 'transport', 'connected', []);

    expect(log).toHaveBeenCalledWith('[INFO] [Rexezuge-CloudflareWorkers/Telegram-Web-Client] [mtcute]', '[transport] connected');
    expect(warn).not.toHaveBeenCalled();
  });

  it('formats every placeholder mtcute uses', () => {
    const log = vi.spyOn(console, 'info').mockImplementation(() => {});

    platform.log(0, LogManager.WARN + 1, 'tag', '%s %d %j %e %b %%', ['text', 7, { a: 1 }, true, 2]);

    expect(log).toHaveBeenCalledWith(PREFIX, '[tag] text 7 [redacted object] true 2 %');
  });

  it('keeps a placeholder with no argument and reduces an error to its class name', () => {
    const log = vi.spyOn(console, 'info').mockImplementation(() => {});

    platform.log(0, LogManager.WARN + 1, 'tag', '%s %s', [new Error('boom with a phone +15551234567')]);

    expect(log).toHaveBeenCalledWith(PREFIX, '[tag] [Error] %s');
  });

  it('never prints an object, bytes or a credential from mtcute’s arguments', () => {
    const log = vi.spyOn(console, 'info').mockImplementation(() => {});

    platform.log(0, LogManager.WARN + 1, 'tag', 'frame %j %b %s', [
      { text: 'private message text' },
      new Uint8Array([1, 2, 3]),
      'token=hunter2',
    ]);

    const line = String(log.mock.calls[0]?.[1]);
    expect(line).not.toContain('private message text');
    expect(line).not.toContain('hunter2');
    expect(line).toContain('[redacted object]');
  });
});
