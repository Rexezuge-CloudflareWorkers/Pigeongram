import type { Message } from '@mtcute/core';
import type { RichMediaFactsDto } from '../types';
import { idText } from './dto-id';

/**
File facts for rich media blocks: the photo/document lists a rich message
carries ride inside the message payload mtcute already parsed, so enriching a
block from them costs no extra Telegram traffic and no writes. A block whose
file the message did not carry names no facts.
*/

export function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
Looks a file up in one of the rich message's own id maps (photos/documents).
Both are `LongMap`s keyed by the raw `Long` the block carries; the values
fallback covers a map-like shape without a compatible `get`.
*/
function lookupById(map: unknown, rawId: unknown, id: string | null): unknown {
  if (id === null || map === null || map === undefined) return null;
  const candidate = map as { get?: (key: never) => unknown; values?: () => Iterable<unknown> };
  if (typeof candidate.get === 'function') {
    try {
      const found = candidate.get(rawId as never);
      if (found !== undefined && found !== null) return found;
    } catch {
      // Fall through to the scan.
    }
  }
  if (typeof candidate.values === 'function') {
    try {
      for (const value of candidate.values()) {
        const record = value as { id?: unknown; raw?: { id?: unknown } } | null;
        const valueId = record?.id ?? record?.raw?.id;
        if (valueId !== undefined && valueId !== null && idText(valueId) === id) return value;
      }
    } catch {
      // A map that cannot be scanned names no facts.
    }
  }
  return null;
}

function factsOf(value: unknown): Partial<RichMediaFactsDto> {
  if (value === null || typeof value !== 'object') return {};
  const record = value as Record<string, unknown>;
  const width = numberOrNull(record.width);
  const height = numberOrNull(record.height);
  const duration = numberOrNull(record.duration);
  const size = numberOrNull(record.fileSize);
  const fileName = typeof record.fileName === 'string' ? record.fileName : null;
  const mime = typeof record.mimeType === 'string' ? record.mimeType : null;
  return {
    ...(fileName !== null && { fileName }),
    ...(mime !== null && { mime }),
    ...(size !== null && { size }),
    ...(width !== null && { width }),
    ...(height !== null && { height }),
    ...(duration !== null && { duration }),
  };
}

/**
The file facts for one media block, read from the rich message the block rode
in on. A block whose file the message did not carry names no facts.
*/
export function mediaFacts(
  message: Message | null,
  rawId: unknown,
  id: string | null,
  source: 'photos' | 'documents',
): Partial<RichMediaFactsDto> {
  try {
    const rich = message?.richMessage as { photos?: unknown; documents?: unknown } | null | undefined;
    if (rich === null || rich === undefined) return {};
    // The maps are lazy getters over the raw lists: a photo with no sizes (or
    // a document mtcute cannot parse) throws here, and facts are enrichment,
    // never worth losing the whole message over.
    return factsOf(lookupById(source === 'photos' ? rich.photos : rich.documents, rawId, id));
  } catch {
    return {};
  }
}
