import { createJsonSink, createLogger } from '@rexezuge/runtime';
import { createLogRedactor } from '@rexezuge/shared';

/**
One structured log line per event.

Workers Logs indexes a console line that is one JSON object, which is what the
kit's `createJsonSink` writes: `{ level, message, timestamp, scope, fields }`.
`message` is the event name (`wake.skipped`, `login.failed`) and the context is
its `key=value` arguments, so a failure always goes to the console method that
matches its level and the platform's own level filters keep working.

**Strict redaction.** This engine relays one person's Telegram traffic, so a log
line may carry no message text, no peer content and no credential. The logger
runs in the kit's strict allowlist mode (`redaction: { mode: 'strict' }`): a
primitive is logged (a string still through the key and pattern rules), an
`Error` is reduced to `[ClassName]` (its message and stack can quote the
payload), and every other object, array or map becomes `[redacted object]`.
Strict mode blanks any object argument whole, so the fields are flattened into
`key=value` strings here, each value reduced through the same strict redactor
first; call sites pass flat, primitive fields.
*/
type LogFields = Record<string, unknown>;

const redactor = createLogRedactor({ mode: 'strict' });
const logger = createLogger('Session', 'Rexezuge-CloudflareWorkers/Telegram-Web-Client', undefined, {
  sink: createJsonSink(),
  redaction: { mode: 'strict' },
});

/**
The bridge's logger. `event` names what happened; `fields` carries the
structured context beside it.
*/
export const log = {
  info(event: string, fields: LogFields = {}): void {
    logger.info(event, ...flatten(fields));
  },
  warn(event: string, fields: LogFields = {}): void {
    logger.warn(event, ...flatten(fields));
  },
  error(event: string, fields: LogFields = {}): void {
    logger.error(event, ...flatten(fields));
  },
};

function flatten(fields: LogFields): string[] {
  return Object.entries(fields).map(([key, value]) => `${key}=${String(redactor.redactArgs([value])[0])}`);
}
