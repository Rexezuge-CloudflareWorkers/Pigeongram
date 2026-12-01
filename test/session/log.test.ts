import { afterEach, describe, expect, it, vi } from 'vitest';
import { log } from '../../packages/backend-services/src/session/log';

/**
A log line is data, not prose: tests (and Workers Logs) read the event and its
fields without matching a sentence. These cases pin the kit's JSON envelope, the
console method per level, the strict redaction (no secret and no message text
ever reaches the console) and the failure-safe encoding.
*/

afterEach(() => {
  vi.restoreAllMocks();
});

type Method = 'info' | 'warn' | 'error';

function capture(method: Method): ReturnType<typeof vi.spyOn> {
  return vi.spyOn(console, method).mockImplementation(() => {});
}

function line(spy: ReturnType<typeof vi.spyOn>): { level: string; message: string; scope?: string; fields?: { args?: string[] } } {
  const call = spy.mock.calls[0]?.[0];
  expect(typeof call).toBe('string');
  return JSON.parse(call as string) as ReturnType<typeof line>;
}

describe('log', () => {
  it('writes one JSON line at the level’s console method, the event as the message', () => {
    const info = capture('info');
    const warn = capture('warn');
    const error = capture('error');

    log.info('wake.skipped', { reason: 'not_signed_in' });
    log.warn('albums.reconcile_failed', { chatId: 7 });
    log.error('request.failed', { status: 500 });

    expect(line(info)).toMatchObject({ level: 'info', message: 'wake.skipped', fields: { args: ['reason=not_signed_in'] } });
    expect(line(warn)).toMatchObject({ level: 'warn', message: 'albums.reconcile_failed', fields: { args: ['chatId=7'] } });
    expect(line(error)).toMatchObject({ level: 'error', message: 'request.failed', fields: { args: ['status=500'] } });
    expect(line(info).scope).toContain('Session');
  });

  it('omits fields for an event that has none', () => {
    const info = capture('info');
    log.info('login.qr_accepted');

    expect(line(info).fields).toBeUndefined();
  });

  it('keeps only an error’s class name: its message and stack can quote the payload', () => {
    const error = capture('error');
    log.error('login.failed', { error: new TypeError('cannot send "my private message text" to +15551234567') });

    expect(line(error).fields?.args).toEqual(['error=[TypeError]']);
    expect(JSON.stringify(error.mock.calls)).not.toContain('private message');
    expect(JSON.stringify(error.mock.calls)).not.toContain('15551234567');
  });

  it('logs a primitive, and replaces every object, array and map with a marker', () => {
    const info = capture('info');
    log.info('probe', {
      count: 3,
      ok: true,
      none: null,
      message: { text: 'private message text' },
      peers: [1, 2],
      table: new Map([['text', 'private']]),
    });

    expect(line(info).fields?.args).toEqual([
      'count=3',
      'ok=true',
      'none=null',
      'message=[redacted object]',
      'peers=[redacted object]',
      'table=[redacted object]',
    ]);
    expect(JSON.stringify(info.mock.calls)).not.toContain('private');
  });

  it('redacts a credential inside a string field', () => {
    const warn = capture('warn');
    log.warn('access.token_rejected', {
      detail: 'sent Bearer abc.def.ghi with token=hunter2',
      jwt: 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ4In0.c2lnbmF0dXJl',
      authorization: 'Basic dXNlcjpwYXNz',
    });

    const text = JSON.stringify(warn.mock.calls);
    for (const secret of ['abc.def.ghi', 'hunter2', 'c2lnbmF0dXJl', 'dXNlcjpwYXNz']) expect(text).not.toContain(secret);
  });

  it('never emits message text passed as the event’s sibling field', () => {
    const info = capture('info');
    log.info('message.sent', { text: { body: 'meet me at 9' }, chatId: 4 });

    expect(JSON.stringify(info.mock.calls)).not.toContain('meet me at 9');
    expect(line(info).fields?.args).toEqual(['text=[redacted object]', 'chatId=4']);
  });

  it('serializes a bigint field instead of throwing', () => {
    const info = capture('info');
    log.info('call.started', { callId: 123n });

    expect(line(info).fields?.args).toEqual(['callId=123']);
  });

  it('survives a circular field and still names the event', () => {
    const warn = capture('warn');
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    log.warn('peer.refreshing', { circular });

    expect(line(warn)).toMatchObject({ message: 'peer.refreshing', fields: { args: ['circular=[redacted object]'] } });
  });

  it('lets no field shadow the envelope', () => {
    const info = capture('info');
    log.info('wake.skipped', { level: 'error', message: 'spoofed' });

    expect(line(info)).toMatchObject({ level: 'info', message: 'wake.skipped' });
    expect(line(info).fields?.args).toEqual(['level=error', 'message=spoofed']);
  });
});
