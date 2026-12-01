import type { ICorePlatform } from '@mtcute/core';
import { LogManager } from '@mtcute/core/utils.js';
import { createLogger } from '@rexezuge/runtime';
import { createLogRedactor } from '@rexezuge/shared';

/**
The minimal `ICorePlatform` mtcute needs to run inside a Durable Object.

Deliberately not `@mtcute/web`'s `WebPlatform`: that one hooks browser
events (`online`/`offline`, `beforeunload`) that workerd does not have.
*/
/**
mtcute's own log lines go through the same strict allowlist as the engine's
(`session/log.ts`): this library formats protocol frames and peer data into its
lines, and the account relays one person's messages and Telegram credentials.
An argument that is not a primitive is never printed, an `Error` is reduced to
its class name, and a string still passes the key and pattern rules. The
arguments are reduced **before** they are interpolated into the line (an object
printed with `String()` would already be content), and the kit's strict logger
then applies the pattern rules to the finished line.
*/
const redactor = createLogRedactor({ mode: 'strict' });
const logger = createLogger('mtcute', 'Rexezuge-CloudflareWorkers/Telegram-Web-Client', undefined, { redaction: { mode: 'strict' } });

export class WorkerPlatform implements ICorePlatform {
  /**
  Workerd gives no exit event to hook. Durability instead comes from the
  engine calling `client.disconnect()` at the end of every wake and every
  live session, which is what flushes mtcute's write-behind storage queue.
  */
  beforeExit(): () => void {
    return () => {};
  }

  log(_color: number, level: number, tag: string, fmt: string, args: unknown[]): void {
    const line = `[${tag}] ${formatLine(fmt, redactor.redactArgs(args))}`;
    if (level <= LogManager.WARN) {
      logger.warn(line);
    } else {
      logger.info(line);
    }
  }

  getDefaultLogLevel(): number | null {
    return null;
  }

  getDeviceModel(): string {
    return 'Cloudflare Workers';
  }

  isOnline(): boolean {
    return true;
  }
}

/**
mtcute's LogManager formats with `printf`-ish placeholders (`%s`, `%d`,
`%j`, `%e`, `%b`); plain string interpolation is enough for engine logs.
*/
function formatLine(fmt: string, args: unknown[]): string {
  let index = 0;
  return fmt.replaceAll(/%[sdjeb%]/g, (match) => {
    if (match === '%%') return '%';
    if (index >= args.length) return match;
    const value = args[index++];
    return String(value);
  });
}
