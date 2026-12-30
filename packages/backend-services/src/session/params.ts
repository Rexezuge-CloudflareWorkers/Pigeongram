import { Long } from '@mtcute/core';
import { decodeBase64 } from '@pigeongram/shared';
import type { RpcBatchCall } from '../rpc-types';
import { EngineError } from './errors';
import { MUTE_FOREVER_UNTIL } from './mute';

/**
Validation for the bridge's JSON parameters. The bridge is single-user and
behind a gate, but malformed input should still fail loudly with a 400
instead of being smuggled into mtcute.
*/

/**
How many calls one `batch` may carry.
*/
const MAX_BATCH_CALLS = 8;

/**
A JSON object. An absent value means "no parameters" and becomes `{}`; any
other non-object — a string, a number, an array — is a 400. The old
coercion turned `params: "garbage"` into an empty object and let the call
through.
*/
export function requireRecord(value: unknown): Record<string, unknown> {
  if (value === undefined || value === null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new EngineError('params must be a JSON object', 400);
  }
  return value as Record<string, unknown>;
}

export function requirePeerId(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value === 0) {
    throw new EngineError('chatId must be a marked Telegram peer id', 400);
  }
  return value;
}

export function requireMessageId(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    throw new EngineError('messageId must be a positive Telegram message id', 400);
  }
  return value;
}

/**
The ids of the messages a forward moves, in order: an album forwards its
members as one batch. Telegram caps a forward at 100 messages, and a repeated
id would forward the same message twice.
*/
export function requireMessageIds(value: unknown): number[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new EngineError('messageIds must be a non-empty array of message ids', 400);
  }
  if (value.length > 100) {
    throw new EngineError('messageIds must hold at most 100 message ids', 400);
  }
  const ids = value.map((entry) => {
    if (typeof entry !== 'number' || !Number.isSafeInteger(entry) || entry <= 0) {
      throw new EngineError('messageIds must hold positive Telegram message ids', 400);
    }
    return entry;
  });
  if (new Set(ids).size !== ids.length) {
    throw new EngineError('messageIds must not repeat a message id', 400);
  }
  return ids;
}

/**
Decodes a callback button's base64 payload. Telegram caps callback data at 64
bytes; rejecting larger payloads keeps a malformed bridge call out of mtcute.
*/
export function requireCallbackData(value: unknown): Uint8Array {
  const bytes = typeof value === 'string' ? decodeBase64(value) : null;
  if (bytes === null || bytes.length === 0) {
    throw new EngineError('data must be base64 of the button callback payload', 400);
  }
  if (bytes.length > 64) {
    throw new EngineError('data must decode to at most 64 bytes', 400);
  }
  return bytes;
}

/**
Like `requireMessageId`, but `null`/`undefined` mean "not provided" instead of
an error — used where omission carries meaning (e.g. a plain reply).
*/
export function optionalMessageId(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined;
  return requireMessageId(value);
}

/**
Like `requireText`, but `null`/`undefined` mean "not provided" instead of an
error — used where omission carries meaning (e.g. removing a reaction).
*/
export function optionalText(value: unknown, max = 4096, name = 'value'): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new EngineError(`${name} must be a non-empty string`, 400);
  }
  if (value.length > max) {
    throw new EngineError(`${name} must be at most ${max} characters`, 400);
  }
  return value;
}

export function optionalInt(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new EngineError('Expected a non-negative integer', 400);
  }
  return value;
}

/**
A forum topic a bridge call addresses, or `undefined` when none was named.
Present means a positive id (`1` is General): anything else is a 400 before
Telegram is touched, like every other parameter here.
*/
export function optionalTopicId(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new EngineError('topicId must be a positive forum topic id', 400);
  }
  return value;
}

/**
The mtcute send fragment that lands a message in a forum topic: a `threadId`
only above General (`1`), because General needs no addressing and a thread
id there would name the topic's own opening message as a reply. mtcute
builds `inputReplyToMessage{replyToMsgId: replyTo ?? threadId, topMsgId:
threadId}` from it, so a real reply inside a topic passes both and the wire
names the message and its topic.
*/
/**
Like {@link optionalTopicId}, but the topic id has to be there: the topic
management writes all address one.
*/
export function requireTopicId(value: unknown): number {
  const topicId = optionalTopicId(value);
  if (topicId === undefined) {
    throw new EngineError('topicId must be a positive forum topic id', 400);
  }
  return topicId;
}

export function topicThreadFragment(topicId: number | undefined): { threadId?: number } {
  return topicId !== undefined && topicId > 1 ? { threadId: topicId } : {};
}

/**
The shortest lead time the bridge accepts for a scheduled send. Telegram's own
clients need a moment to queue the message, and a time already in the past
would be sent immediately instead of at the time the caller asked for.
*/
const SCHEDULE_MIN_LEAD_MS = 30_000;

/**
The horizon of a scheduled send: one year, counted from the validating call.
*/
const SCHEDULE_MAX_LEAD_MS = 365 * 24 * 60 * 60 * 1000;

/**
A send time as unix milliseconds in UTC. `now` is a parameter so the bounds can
be asserted without depending on the clock at test time.
*/
export function optionalScheduleDate(value: unknown, now = Date.now()): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new EngineError('scheduleDate must be unix milliseconds', 400);
  }
  if (value < now + SCHEDULE_MIN_LEAD_MS) throw new EngineError('scheduleDate must be in the future', 400);
  if (value > now + SCHEDULE_MAX_LEAD_MS) throw new EngineError('scheduleDate is too far in the future', 400);
  return value;
}

/**
A timed mute's expiry as unix seconds. `nowSeconds` is a parameter so the
bounds can be asserted without depending on the clock at test time, like
{@link optionalScheduleDate}. The forever sentinel itself is in bounds (the
caller may name a permanent mute explicitly); anything past it is not a time
Telegram can hold.
*/
export function optionalMuteUntil(value: unknown, nowSeconds = Math.floor(Date.now() / 1000)): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new EngineError('muteUntil must be unix seconds', 400);
  }
  if (value <= nowSeconds) throw new EngineError('muteUntil must be in the future', 400);
  if (value > MUTE_FOREVER_UNTIL) throw new EngineError('muteUntil is too far in the future', 400);
  return value;
}

/**
The longest auto-delete period the bridge accepts: one year in seconds, the
longest preset Telegram's own clients offer.
*/
const AUTO_DELETE_MAX_SECONDS = 31_536_000;

/**
A chat's auto-delete period in seconds: `0` clears the timer, any positive
value is forwarded to `messages.setHistoryTTL` (Telegram answers
`TTL_PERIOD_INVALID` for anything outside its own bounds, which the boundary
maps to a 400). The picker's presets sit inside this range; the bound only
keeps a malformed bridge call from reaching Telegram at all.
*/
export function requireAutoDeletePeriod(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > AUTO_DELETE_MAX_SECONDS) {
    throw new EngineError('periodSeconds must be a non-negative integer of at most one year in seconds', 400);
  }
  return value;
}

/**
A boolean flag, or `undefined` when it was not provided. A flag that is there
but is not a boolean is a 400: the bridge never guesses what the caller meant.
*/
export function optionalBoolean(value: unknown, name: string): boolean | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'boolean') {
    throw new EngineError(`${name} must be a boolean`, 400);
  }
  return value;
}

/**
Like {@link optionalBoolean}, but the flag has to be there.
*/
export function requireBoolean(value: unknown, name: string): boolean {
  const parsed = optionalBoolean(value, name);
  if (parsed === undefined) {
    throw new EngineError(`${name} must be a boolean`, 400);
  }
  return parsed;
}

/**
A client-chosen Telegram `random_id`, as a positive decimal 64-bit integer.
Reusing it on a retry is what makes the retry idempotent: Telegram drops a
duplicate send whose random id it has already accepted.
*/
/**
Parses a decimal 64-bit integer into a `Long`, throwing an `EngineError`
with the given message on any failure. The single implementation behind
`optionalRandomId`, `requireCallId` and `requireFingerprint`, so the
try/catch shape lives in one place.
*/
export function parseLong(value: string, errorMessage: string): Long {
  try {
    const parsed = Long.fromString(value);
    if (parsed.toString() !== value) throw new Error('out of range');
    return parsed;
  } catch {
    throw new EngineError(errorMessage, 400);
  }
}

export function optionalRandomId(value: unknown): Long | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string' || !/^[1-9]\d{0,18}$/.test(value)) {
    throw new EngineError('randomId must be a positive decimal 64-bit integer', 400);
  }
  const parsed = parseLong(value, 'randomId must be a positive decimal 64-bit integer');
  if (parsed.isNegative()) {
    throw new EngineError('randomId must be a positive decimal 64-bit integer', 400);
  }
  return parsed;
}

export function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new EngineError('Expected a number', 400);
  }
  return Math.min(max, Math.max(min, Math.floor(value)));
}

/**
The answers a vote selects: a list of non-negative indexes into the poll's
answers, or `null`/`undefined` to retract the current vote. Telegram caps a
poll at ten answers, so the list can never be longer than that.
*/
export function optionalAnswerIndexes(value: unknown): number[] | null {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value)) {
    throw new EngineError('options must be an array of answer indexes, or null to retract', 400);
  }
  if (value.length === 0) {
    throw new EngineError('options must hold at least one answer index, or be null to retract', 400);
  }
  if (value.length > 10) {
    throw new EngineError('options must hold at most 10 answer indexes', 400);
  }
  for (const entry of value) {
    if (typeof entry !== 'number' || !Number.isSafeInteger(entry) || entry < 0) {
      throw new EngineError('options must hold non-negative integer indexes', 400);
    }
  }
  return value as number[];
}

export function requireText(value: unknown, max = 4096): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new EngineError('text must be a non-empty string', 400);
  }
  if (value.length > max) {
    throw new EngineError(`text must be at most ${max} characters`, 400);
  }
  return value;
}

/**
A media caption as the bridge accepts it: Telegram caps captions at 1024
characters and allows an empty one (a cleared caption), so unlike
`requireText` only the type and the bound are checked.
*/
export function requireCaption(value: unknown): string {
  if (typeof value !== 'string') {
    throw new EngineError('text must be a string', 400);
  }
  if (value.length > 1024) {
    throw new EngineError('text must be at most 1024 characters', 400);
  }
  return value;
}

export function requirePhone(value: unknown): string {
  const phone = requireText(value, 32);
  if (!/^\+?[\d\s()-]{5,}$/.test(phone)) {
    throw new EngineError('phone must be an international number, e.g. +15551234567', 400);
  }
  return phone;
}

export function requireQuery(value: unknown, max = 256): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new EngineError('query must be a non-empty string', 400);
  }
  if (value.length > max) {
    throw new EngineError(`query must be at most ${max} characters`, 400);
  }
  return value;
}

/**
The calls a `batch` carries.

The list is capped so one request cannot become a fan-out amplifier, and every
method is checked against the batchable set the registry derived from its
read-only entries: a batch runs its calls concurrently, so a write in it would
have no defined completion order. The set is passed in rather than imported so
this validator has no runtime dependency on the method table that uses it.
*/
export function parseBatchCalls(value: unknown, batchable: ReadonlySet<string>): RpcBatchCall[] {
  if (!Array.isArray(value)) {
    throw new EngineError('calls must be an array of batched calls', 400);
  }
  if (value.length === 0) {
    throw new EngineError('calls must hold at least one batched call', 400);
  }
  if (value.length > MAX_BATCH_CALLS) {
    throw new EngineError(`calls must hold at most ${MAX_BATCH_CALLS} batched calls`, 400);
  }
  return value.map((entry, index) => {
    const record = requireRecord(entry);
    const method = record.method;
    if (typeof method !== 'string' || !batchable.has(method)) {
      throw new EngineError(`calls[${index}].method must be a batchable read method`, 400);
    }
    return {
      method: method as RpcBatchCall['method'],
      params: requireRecord(record.params),
    };
  });
}
