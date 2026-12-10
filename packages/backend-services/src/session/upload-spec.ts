import { Long } from '@mtcute/core';
import { PROFILE_PHOTO_MAX_BYTES, base64UrlToBytes, stripControlCharacters } from '@pigeongram/shared';
import { VOICE_MAX_SECONDS } from '../types';
import type { UploadKind } from '../types';
import type { UploadConfig } from './config';
import { EngineError } from './errors';
import { optionalRandomId, requirePeerId } from './params';

/**
Parsing and validation for the raw-body upload routes.

`POST /user/upload` carries one file and its metadata in the query string.
`POST /user/upload-group` carries 2–10 files concatenated in order, with the
per-item metadata base64url-encoded JSON in the `manifest` query parameter.
Both parsers live here — and are imported by the worker entry for its
pre-flight — so the engine and the edge agree on every rule before the body
is touched.
*/

/**
The media fields both routes share.
*/
export interface UploadMediaSpec {
  kind: UploadKind;
  fileName?: string;
  mime?: string;
  size?: number;
  width?: number;
  height?: number;
  duration?: number;
}

export interface UploadSpec extends UploadMediaSpec {
  chatId: number;
  caption?: string;
  /**
  Id of the channel post being commented on, when the upload is a comment.
  */
  commentTo?: number;
  /**
  Id of the message being replied to: a comment in the thread when `commentTo`
  is set, otherwise a message in `chatId`.
  */
  replyTo?: number;
  /**
  The forum topic to upload into (`1` is General). Meaningless beside
  `commentTo`, where the discussion group is the destination.
  */
  topicId?: number;
  /**
  Client-chosen Telegram `random_id`, reused by a retry so an accepted send
  is not duplicated. An album has none: Telegram picks the group's id.
  */
  randomId?: Long;
}

/**
One member of an album. `size` is required: it is the exact byte range the
engine hands to mtcute out of the concatenated request body.
*/
export interface UploadItemSpec extends UploadMediaSpec {
  size: number;
}

export interface UploadGroupSpec {
  chatId: number;
  items: UploadItemSpec[];
  caption?: string;
  commentTo?: number;
  replyTo?: number;
  /**
  The forum topic the album lands in (`1` is General); see `UploadSpec`.
  */
  topicId?: number;
}

const MAX_CAPTION_LENGTH = 1024;
const MAX_FILE_NAME_LENGTH = 255;
const MAX_MIME_LENGTH = 100;
const MIN_GROUP_ITEMS = 2;
const MAX_GROUP_ITEMS = 10;
const MANIFEST_MAX_LENGTH = 16 * 1024;
const UPLOAD_KINDS: ReadonlySet<UploadKind> = new Set(['photo', 'video', 'animation', 'voice', 'document']);

export function parseUploadSpec(url: URL, request: Request, config: UploadConfig): UploadSpec {
  const chatId = requirePeerId(parseNumber(url.searchParams.get('chatId')));
  const kind = parseKind(url.searchParams.get('kind'));

  const size = parseQuantity(url.searchParams.get('size'));
  if (size === null) throw new EngineError('size query parameter is required', 400);
  checkDeclaredLength(request, size);
  checkMaxSize(size, config);

  const caption = parseCaption(url.searchParams.get('caption'));
  const commentTo = parseOptionalMessageId(url.searchParams.get('commentTo'), 'commentTo');
  const replyTo = parseOptionalMessageId(url.searchParams.get('replyTo'), 'replyTo');
  const topicId = parseOptionalMessageId(url.searchParams.get('topicId'), 'topicId', 'forum topic id');
  const fileName = parseFileName(url.searchParams.get('fileName'));
  const mime = parseMime(url.searchParams.get('mime'));
  const width = parseQuantity(url.searchParams.get('width'));
  const height = parseQuantity(url.searchParams.get('height'));
  const duration = parseQuantity(url.searchParams.get('duration'));
  if (kind === 'voice') checkVoiceDuration(duration);
  const randomId = optionalRandomId(url.searchParams.get('randomId'));

  return {
    chatId,
    kind,
    size,
    ...(caption !== null && { caption }),
    ...(commentTo !== null && { commentTo }),
    ...(replyTo !== null && { replyTo }),
    ...(topicId !== null && { topicId }),
    ...(fileName !== null && { fileName }),
    ...(mime !== null && { mime }),
    ...(width !== null && { width }),
    ...(height !== null && { height }),
    ...(duration !== null && { duration }),
    ...(randomId !== undefined && { randomId }),
  };
}

/**
The one file `POST /user/profile-photo` carries: the peer whose photo it
sets (the account's own marked id, or a group or channel) and the image's
exact byte length. A profile photo is a single image, so the spec is the
upload spec without a kind, a caption or a name — Telegram derives what it
needs from the bytes — but with its own ceiling far below the message
upload cap.
*/
export interface ProfilePhotoSpec {
  chatId: number;
  size: number;
}

export function parseProfilePhotoSpec(url: URL, request: Request): ProfilePhotoSpec {
  const chatId = requirePeerId(parseNumber(url.searchParams.get('chatId')));
  const size = parseQuantity(url.searchParams.get('size'));
  if (size === null) throw new EngineError('size query parameter is required', 400);
  checkDeclaredLength(request, size);
  if (size > PROFILE_PHOTO_MAX_BYTES) {
    throw new EngineError(`Profile photos are limited to ${formatLimit(PROFILE_PHOTO_MAX_BYTES)}`, 413);
  }
  return { chatId, size };
}

export function parseUploadGroupSpec(url: URL, request: Request, config: UploadConfig): UploadGroupSpec {
  const chatId = requirePeerId(parseNumber(url.searchParams.get('chatId')));
  const items = parseManifest(url.searchParams.get('manifest'));
  const total = items.reduce((sum, item) => sum + item.size, 0);
  if (!Number.isSafeInteger(total) || total <= 0) {
    throw new EngineError('manifest item sizes are not usable', 400);
  }
  checkDeclaredLength(request, total);
  checkMaxSize(total, config, ' in total');

  const caption = parseCaption(url.searchParams.get('caption'));
  const commentTo = parseOptionalMessageId(url.searchParams.get('commentTo'), 'commentTo');
  const replyTo = parseOptionalMessageId(url.searchParams.get('replyTo'), 'replyTo');
  const topicId = parseOptionalMessageId(url.searchParams.get('topicId'), 'topicId', 'forum topic id');

  return {
    chatId,
    items,
    ...(caption !== null && { caption }),
    ...(commentTo !== null && { commentTo }),
    ...(replyTo !== null && { replyTo }),
    ...(topicId !== null && { topicId }),
  };
}

/**
Album members must share a media class: photos, videos and GIFs mix (they
are visual media), while documents only group with documents. Telegram
rejects mixed media and documents in one album; failing here gives a clear
400 instead of a Telegram error after the upload bytes are spent.
*/
function validateAlbumKinds(items: readonly UploadItemSpec[]): void {
  const visual = items.every((item) => item.kind === 'photo' || item.kind === 'video' || item.kind === 'animation');
  const documents = items.every((item) => item.kind === 'document');
  if (!visual && !documents) {
    throw new EngineError('Album items must be photos, videos or GIFs together, or documents together', 400);
  }
}

/**
A positive message id from the query string, or null when absent/unusable —
but an explicitly present garbage value is an error, not an omission.
*/
function parseOptionalMessageId(value: string | null, name: string, what = 'message id'): number | null {
  if (value === null) return null;
  const messageId = parseNumber(value);
  if (!Number.isSafeInteger(messageId) || messageId <= 0) {
    throw new EngineError(`${name} must be a positive ${what}`, 400);
  }
  return messageId;
}

/**
Decodes the album manifest: a base64url JSON array of item descriptors. The
length cap keeps a hostile query from turning into a large decode before the
real validation starts.
*/
function parseManifest(value: string | null): UploadItemSpec[] {
  if (value === null || value.length === 0) {
    throw new EngineError('manifest query parameter is required', 400);
  }
  if (value.length > MANIFEST_MAX_LENGTH) {
    throw new EngineError('manifest is too long', 400);
  }
  const decoded = decodeManifest(value);
  if (!Array.isArray(decoded) || decoded.length < MIN_GROUP_ITEMS || decoded.length > MAX_GROUP_ITEMS) {
    throw new EngineError(`manifest must contain ${MIN_GROUP_ITEMS}-${MAX_GROUP_ITEMS} items`, 400);
  }
  const items = decoded.map((entry, index) => parseManifestItem(entry, index));
  validateAlbumKinds(items);
  return items;
}

function decodeManifest(value: string): unknown {
  let text: string;
  try {
    const bytes = base64UrlToBytes(value);
    if (bytes === null) throw new EngineError('manifest must be base64url-encoded JSON', 400);
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new EngineError('manifest must be base64url-encoded JSON', 400);
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new EngineError('manifest must be base64url-encoded JSON', 400);
  }
}

function parseManifestItem(value: unknown, index: number): UploadItemSpec {
  const prefix = `items[${index}]`;
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new EngineError(`${prefix} must be an object`, 400);
  }
  const record = value as Record<string, unknown>;
  const kind = parseManifestKind(record.kind, prefix);
  const size = parseRequiredQuantity(record.size, `${prefix}.size`);
  const fileName = parseOptionalManifestString(record.fileName, `${prefix}.fileName`, parseFileName);
  const mime = parseOptionalManifestString(record.mime, `${prefix}.mime`, parseMime);
  const width = parseOptionalManifestQuantity(record.width, `${prefix}.width`);
  const height = parseOptionalManifestQuantity(record.height, `${prefix}.height`);
  const duration = parseOptionalManifestQuantity(record.duration, `${prefix}.duration`);

  return {
    kind,
    size,
    ...(fileName !== null && { fileName }),
    ...(mime !== null && { mime }),
    ...(width !== null && { width }),
    ...(height !== null && { height }),
    ...(duration !== null && { duration }),
  };
}

function parseManifestKind(value: unknown, prefix: string): UploadKind {
  if (typeof value !== 'string' || !UPLOAD_KINDS.has(value as UploadKind)) {
    throw new EngineError(`${prefix}.kind must be photo, video, animation, voice or document`, 400);
  }
  // Voice notes are recorded one at a time and cannot ride an album; refusing
  // it here keeps the message clear instead of failing the media-class rule.
  if (value === 'voice') {
    throw new EngineError(`${prefix}.kind cannot be voice: an album holds photos, videos, GIFs or documents`, 400);
  }
  return value as UploadKind;
}

function parseOptionalManifestString(value: unknown, name: string, parse: (raw: string) => string | null): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new EngineError(`${name} must be a string`, 400);
  return parse(value);
}

function parseOptionalManifestQuantity(value: unknown, name: string): number | null {
  if (value === undefined || value === null) return null;
  return parseRequiredQuantity(value, name);
}

function parseRequiredQuantity(value: unknown, name: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    throw new EngineError(`${name} must be a positive integer`, 400);
  }
  return value;
}

function checkDeclaredLength(request: Request, size: number): void {
  const raw = request.headers.get('content-length');
  if (raw === null) {
    throw new EngineError('content-length header is required', 400);
  }
  const declared = parseQuantity(raw);
  if (declared === null) {
    throw new EngineError('content-length header is required', 400);
  }
  if (declared !== size) {
    throw new EngineError('content-length does not match the declared size', 400);
  }
}

function checkMaxSize(size: number, config: UploadConfig, suffix = ''): void {
  if (size > config.maxUploadBytes) {
    throw new EngineError(`Uploads are limited to ${formatLimit(config.maxUploadBytes)}${suffix}`, 413);
  }
}

function formatLimit(bytes: number): string {
  return `${Math.max(1, Math.round(bytes / (1024 * 1024)))} MB`;
}

function parseKind(value: string | null): UploadKind {
  if (value === null || !UPLOAD_KINDS.has(value as UploadKind)) {
    throw new EngineError('kind must be photo, video, animation, voice or document', 400);
  }
  return value as UploadKind;
}

/**
A voice note's duration is what the bubble shows, so it is part of the
message rather than a hint: absent or out-of-range values are refused
before the body is read, and the bound is the same one the recorder uses.
*/
function checkVoiceDuration(duration: number | null): void {
  if (duration === null) {
    throw new EngineError('a voice note requires its duration in seconds', 400);
  }
  if (!Number.isFinite(duration) || duration < 1) {
    throw new EngineError('a voice note requires a duration of at least one second', 400);
  }
  if (duration > VOICE_MAX_SECONDS) {
    throw new EngineError(`a voice note may last at most ${String(VOICE_MAX_SECONDS)} seconds`, 400);
  }
}

/**
A positive integer from the query string, or null when absent/unusable.

Digits only: `Number()` would also take `1e3`, `0x10` or a padded `" 7 "`,
and a quantity is meant to be the number the caller wrote.
*/
function parseQuantity(value: string | null): number | null {
  if (value === null || !/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

/**
The query string's integer, or `NaN` when it is not one. The sign stays, so a
marked channel id still parses; the caller's validator refuses a non-integer.
*/
function parseNumber(value: string | null): number {
  if (value === null || !/^-?\d+$/.test(value)) return NaN;
  return Number(value);
}

function parseCaption(value: string | null): string | null {
  const caption = (value ?? '').trim();
  if (caption.length === 0) return null;
  if (caption.length > MAX_CAPTION_LENGTH) {
    throw new EngineError(`caption must be at most ${MAX_CAPTION_LENGTH} characters`, 400);
  }
  return caption;
}

function parseFileName(value: string | null): string | null {
  // Control characters have no business in a Telegram file name; the browser
  // sends the original `File.name` here.
  const name = stripControlCharacters(value ?? '').trim();
  if (name.length === 0) return null;
  return name.slice(0, MAX_FILE_NAME_LENGTH);
}

function parseMime(value: string | null): string | null {
  const mime = (value ?? '').trim();
  if (mime.length === 0) return null;
  if (mime.length > MAX_MIME_LENGTH) {
    throw new EngineError('mime is too long', 400);
  }
  return mime;
}
