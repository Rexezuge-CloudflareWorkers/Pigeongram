import type { Thumbnail } from '@mtcute/core';

/**
Bubble-preview thumbnails: with `thumb: true` the media route serves a
preview-sized still instead of the whole file, so a bubble never waits on
the original.
*/

/**
The largest edge a bubble preview may have. A photo's thumbnail list also
carries its full-size image, so `thumb: true` picks the largest entry that
still fits a bubble; the viewer is what asks for the original.
*/
const PREVIEW_MAX_EDGE = 800;

function previewEdge(thumb: Thumbnail): number {
  return Math.max(thumb.width, thumb.height);
}

export function pickThumbnail(thumbnails: ReadonlyArray<Thumbnail>): Thumbnail | null {
  let largest: Thumbnail | null = null;
  let preview: Thumbnail | null = null;
  for (const thumb of thumbnails) {
    // Video thumbnails (animated profile previews) cannot be served as a poster.
    if (thumb.isVideo) continue;
    // The last static entry is the largest.
    largest = thumb;
    if (!Number.isFinite(thumb.width) || !Number.isFinite(thumb.height) || previewEdge(thumb) > PREVIEW_MAX_EDGE) continue;
    if (preview === null || previewEdge(thumb) > previewEdge(preview)) preview = thumb;
  }
  return preview ?? largest ?? thumbnails.at(-1) ?? null;
}
