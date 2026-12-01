import { createLogRedactor } from '@rexezuge/shared';

/**
One structured log line per event.

Workers Logs indexes JSON fields, so `{ level, event, …fields }` is
queryable by event name and its values. Tests can assert the same fields by
parsing the line, without matching a prose message. Failures always go to
the console method that matches their level, so the platform's own level
filters keep working.

**Strict redaction.** This engine relays one person's Telegram traffic, so a log
line may carry no message text, no peer content and no credential. Every field
goes through the kit's strict allowlist (`createLogRedactor({ mode: 'strict' })`):
a primitive is logged (a string still through the key and pattern rules), an
`Error` is reduced to `[ClassName]` (its message and stack can quote the
payload), and every other object, array or map becomes `[redacted object]`.
Call sites therefore pass flat, primitive fields.
*/
type LogLevel = 'info' | 'warn' | 'error';

type LogFields = Record<string, unknown>;

const redactor = createLogRedactor({ mode: 'strict' });

/**
The bridge's logger. `event` names what happened (`wake.skipped`,
`login.failed`); `fields` carries the structured context beside it.
*/
export const log = {
  info(event: string, fields: LogFields = {}): void {
    write('info', event, fields);
  },
  warn(event: string, fields: LogFields = {}): void {
    write('warn', event, fields);
  },
  error(event: string, fields: LogFields = {}): void {
    write('error', event, fields);
  },
};

/*
The one place the engine writes to the console directly. The kit's `createLogger`
prefixes its line (`[INFO] [repo] …`), so the fields would stop being a JSON
document that Workers Logs indexes; `encode` has already reduced every field
through the strict redactor, so nothing unredacted reaches the console.
TODO(sdk): a JSON sink for `createLogger` (one `{ level, event, …fields }` line,
redacted) would let this module drop the console.
*/
/* eslint-disable no-restricted-globals -- structured JSON line for Workers Logs; fields are strict-redacted in `encode` */
function write(level: LogLevel, event: string, fields: LogFields): void {
  const line = encode(level, event, fields);
  switch (level) {
    case 'error': {
      console.error(line);
      return;
    }
    case 'warn': {
      console.warn(line);
      return;
    }
    default: {
      console.log(line);
    }
  }
}
/* eslint-enable no-restricted-globals */

function encode(level: LogLevel, event: string, fields: LogFields): string {
  const record: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    record[key] = logValue(value);
  }
  // Set after the fields so a field can never shadow the envelope.
  record.level = level;
  record.event = event;
  try {
    return JSON.stringify(record);
  } catch {
    // A circular field (or one JSON cannot represent) must not turn a log
    // call into a second failure; the event still names what happened.
    return JSON.stringify({ level, event, fields: '[unserializable]' });
  }
}

function logValue(value: unknown): unknown {
  return redactor.redactArgs([value])[0];
}
