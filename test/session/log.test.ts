import { afterEach, describe, expect, it, vi } from 'vitest';
import { log } from '../../packages/backend-services/src/session/log';

/**
A log line is data, not prose: tests (and Workers Logs) should be able to
read the event and its fields without matching a message. These cases pin
the envelope, the console method per level, and the failure-safe encoding.
*/

afterEach(() => {
  vi.restoreAllMocks();
});

function capture(method: 'log' | 'warn' | 'error'): ReturnType<typeof vi.spyOn> {
  return vi.spyOn(console, method).mockImplementation(() => {});
}

function line(spy: ReturnType<typeof vi.spyOn>): Record<string, unknown> {
  const call = spy.mock.calls[0]?.[0];
  expect(typeof call).toBe('string');
  return JSON.parse(call as string) as Record<string, unknown>;
}

describe('log', () => {
  it('writes one JSON line at the level’s console method', () => {
    const info = capture('log');
    const warn = capture('warn');
    const error = capture('error');

    log.info('wake.skipped', { reason: 'not_signed_in' });
    log.warn('albums.reconcile_failed', { chatId: 7 });
    log.error('request.failed', { status: 500 });

    expect(line(info)).toEqual({ level: 'info', event: 'wake.skipped', reason: 'not_signed_in' });
    expect(line(warn)).toEqual({ level: 'warn', event: 'albums.reconcile_failed', chatId: 7 });
    expect(line(error)).toEqual({ level: 'error', event: 'request.failed', status: 500 });
  });

  it('keeps only an error’s class name: its message and stack can quote the payload', () => {
    const error = capture('error');
    const failure = new TypeError('cannot send "my private message text" to +15551234567');
    log.error('login.failed', { error: failure });

    expect(line(error)).toEqual({ level: 'error', event: 'login.failed', error: '[TypeError]' });
    expect(JSON.stringify(line(error))).not.toContain('private message');
  });

  it('logs a primitive, and replaces every object, array and map with a marker', () => {
    const info = capture('log');
    log.info('probe', {
      count: 3,
      ok: true,
      none: null,
      message: { text: 'private message text' },
      peers: [1, 2],
      table: new Map([['text', 'private']]),
    });

    expect(line(info)).toEqual({
      level: 'info',
      event: 'probe',
      count: 3,
      ok: true,
      none: null,
      message: '[redacted object]',
      peers: '[redacted object]',
      table: '[redacted object]',
    });
  });

  it('redacts a credential inside a string field', () => {
    const warn = capture('warn');
    log.warn('access.token_rejected', {
      detail: 'sent Bearer abc.def.ghi with token=hunter2',
      jwt: 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ4In0.c2lnbmF0dXJl',
    });

    const text = JSON.stringify(line(warn));
    for (const secret of ['abc.def.ghi', 'hunter2', 'c2lnbmF0dXJl']) expect(text).not.toContain(secret);
  });

  it('serializes a bigint field instead of throwing', () => {
    const info = capture('log');
    log.info('call.started', { callId: 123n });

    expect(line(info)).toMatchObject({ callId: '123' });
  });

  it('survives a circular field and still names the event', () => {
    const warn = capture('warn');
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    log.warn('peer.refreshing', { circular });

    expect(line(warn)).toEqual({ level: 'warn', event: 'peer.refreshing', circular: '[redacted object]' });
  });

  it('lets no field shadow the envelope', () => {
    const info = capture('log');
    log.info('wake.skipped', { level: 'error', event: 'spoofed' });

    expect(line(info)).toEqual({ level: 'info', event: 'wake.skipped' });
  });
});
