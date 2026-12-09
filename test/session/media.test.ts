import { Long, WebPageMedia } from '@mtcute/core';
import type { FileLocation, tl } from '@mtcute/core';
import type { TelegramClient } from '@mtcute/core/client.js';
import { describe, expect, it, vi } from 'vitest';
import type { DownloadParams } from '../../packages/backend-services/src/session/media-stream';
import { MEDIA_WINDOW_BYTES } from '../../packages/backend-services/src/session/config';
import { readAvatar, readAvatarVersion, streamMessageMedia } from '../../packages/backend-services/src/session/media';
import { MediaTargetCache } from '../../packages/backend-services/src/session/media-targets';

/**
The window arithmetic of the media downloads: which aligned offset a browser
range resolves to, how many bytes the response promises, and where the
bytes come from. The stream mechanics live in `media-stream.test.ts`; here
the client is a synthetic file, so a wrong offset shows up as wrong bytes.
*/

const SIZE = 10_000;
const CHUNK = 1000;

function byteAt(at: number): number {
  return at % 251;
}

/**
The bytes of the synthetic file in `[from, from + count)`.
*/
function bytesAt(from: number, count: number): Uint8Array {
  return Uint8Array.from({ length: count }, (_, index) => byteAt(from + index));
}

const VIDEO = {
  type: 'video',
  mimeType: 'video/mp4',
  fileSize: SIZE,
  thumbnails: [{ isVideo: false, fileSize: 50 }],
};

const PHOTO = { type: 'photo', fileSize: SIZE, thumbnails: [] as unknown[] };

/**
A client whose `downloadAsIterable` serves the synthetic file from the
requested offset, recording every download's params. `size` defaults to the
module's small fixture so cases that need to cross a 1 MB part block can
pass their own.
*/
function fakeClient(
  media: unknown,
  peer: unknown = null,
  size = SIZE,
): { client: TelegramClient; requests: DownloadParams[]; locations: FileLocation[] } {
  const requests: DownloadParams[] = [];
  const locations: FileLocation[] = [];
  const client = {
    async getMessages(): Promise<unknown[]> {
      return [{ media }];
    },
    async getPeer(): Promise<unknown> {
      return peer;
    },
    downloadAsIterable(location: FileLocation, params: DownloadParams) {
      requests.push(params);
      locations.push(location);
      const start = params.offset ?? 0;
      return (async function* () {
        for (let at = start; at < size; at += CHUNK) {
          const chunk = bytesAt(at, Math.min(CHUNK, size - at));
          await params.throttle?.(chunk.byteLength);
          yield chunk;
        }
      })();
    },
  };
  return { client: client as unknown as TelegramClient, requests, locations };
}

async function body(download: { stream: ReadableStream<Uint8Array> }): Promise<Uint8Array> {
  return new Uint8Array(await new Response(download.stream).arrayBuffer());
}

/**
A `messageMediaWebPage` whose page photo is the synthetic file, so a preview
download reads the same bytes as any other media. `page` can drop the photo
(the shape a preview without an image arrives as).
*/
function webpageMedia(page: Record<string, unknown> = {}): WebPageMedia {
  const raw = {
    _: 'messageMediaWebPage',
    webpage: {
      _: 'webPage',
      id: Long.fromNumber(7),
      url: 'https://example.com/article',
      displayUrl: 'example.com/article',
      hash: 0,
      photo: {
        _: 'photo',
        id: Long.fromNumber(1234),
        accessHash: Long.fromNumber(5678),
        fileReference: new Uint8Array([1, 2, 3]),
        date: 1_700_000_000,
        dcId: 2,
        sizes: [{ _: 'photoSize', type: 'x', w: 320, h: 200, size: SIZE }],
      },
      ...page,
    },
  } as unknown as tl.RawMessageMediaWebPage;
  return new WebPageMedia(raw);
}

/**
A document-backed video carrying alternative qualities: the primary plus
one larger and one smaller alt, so `max` and index selection are visible
as distinct file sizes on the streams the engine opens. `type`, `raw` and
`media` are the raw TL pieces the engine reads; everything else is the
file-location surface the rest of the harness (`VIDEO`-shaped media)
already speaks. The alt vector also carries the files Telegram sends beside
the qualities (an HLS manifest and storyboards) and a second codec at the
same resolution, so the tests prove both are kept out of the index.
*/
function videoWithAlternatives(): Record<string, unknown> {
  const document = (id: number, w: number, h: number, size: number, codec?: string) => ({
    _: 'document',
    id: Long.fromNumber(id),
    accessHash: Long.fromNumber(id),
    fileReference: new Uint8Array([id % 256]),
    date: 1_700_000_000,
    mimeType: 'video/mp4',
    size,
    dcId: 2,
    attributes: [{ _: 'documentAttributeVideo', w, h, duration: 12, supportsStreaming: true, videoCodec: codec }],
  });
  const nonVideo = (id: number, mimeType: string, size: number, attributes: unknown[]) => ({
    _: 'document',
    id: Long.fromNumber(id),
    accessHash: Long.fromNumber(id),
    fileReference: new Uint8Array([id % 256]),
    date: 1_700_000_000,
    mimeType,
    size,
    dcId: 2,
    attributes,
  });
  const primary = document(1, 1280, 720, 9000);
  const rawMedia = {
    _: 'messageMediaDocument',
    document: primary,
    altDocuments: [
      nonVideo(4, 'application/x-mpegurl', 50_000, [{ _: 'documentAttributeFilename', fileName: 'video.m3u8' }]),
      document(2, 1920, 1080, 9500, 'h264'),
      nonVideo(5, 'application/x-tgstoryboard', 40_000, [{ _: 'documentAttributeImageSize', w: 80, h: 80 }]),
      document(6, 1920, 1080, 9600, 'h265'),
      nonVideo(7, 'application/x-tgstoryboardmap', 30_000, [{ _: 'documentAttributeFilename', fileName: 'storyboard.mapping' }]),
      document(3, 640, 360, 8000, 'h264'),
    ],
  };
  return {
    ...VIDEO,
    type: 'video',
    raw: primary,
    media: rawMedia,
    mimeType: 'video/mp4',
    fileSize: 9000,
    thumbnails: [{ isVideo: false, fileSize: 50 }],
  };
}

describe('streamMessageMedia', () => {
  it('serves a whole video with its exact size', async () => {
    const { client, requests } = fakeClient(VIDEO);
    const download = await streamMessageMedia(client, 1, 2);

    expect(download).toMatchObject({ mime: 'video/mp4', size: SIZE, length: SIZE, status: 200, contentRange: null });
    await expect(body(download)).resolves.toEqual(bytesAt(0, SIZE));
    expect(requests[0]).toMatchObject({ offset: 0, fileSize: SIZE });
  });

  it('serves a voice note as audio with its measured size', async () => {
    const voice = { type: 'voice', mimeType: 'audio/ogg', fileSize: SIZE, thumbnails: [] as unknown[] };
    const { client } = fakeClient(voice);

    const download = await streamMessageMedia(client, 1, 2);

    expect(download).toMatchObject({ mime: 'audio/ogg', size: SIZE, length: SIZE, status: 200 });
    await expect(body(download)).resolves.toEqual(bytesAt(0, SIZE));
  });

  it('answers a bounded range with the requested bytes and 206 metadata', async () => {
    const { client, requests } = fakeClient(VIDEO);
    const download = await streamMessageMedia(client, 1, 2, { range: { start: 5, end: 9 } });

    expect(download).toMatchObject({ status: 206, length: 5, contentRange: `bytes 5-9/${SIZE}` });
    await expect(body(download)).resolves.toEqual(bytesAt(5, 5));
    expect(requests[0]?.offset).toBe(0);
  });

  it('serves an open-ended tail range from the aligned offset', async () => {
    const { client, requests } = fakeClient(VIDEO);
    const download = await streamMessageMedia(client, 1, 2, { range: { start: 5000, end: null } });

    expect(download).toMatchObject({ status: 206, length: 5000, contentRange: `bytes 5000-9999/${SIZE}` });
    await expect(body(download)).resolves.toEqual(bytesAt(5000, 5000));
    // Telegram parts must start on a 1 MB block; the extra prefix is dropped.
    expect(requests[0]?.offset).toBe(0);
  });

  it('starts a mid-file range on the part boundary below the request', async () => {
    // The shape that produced `LIMIT_INVALID`: the browser seeks 64 KB before
    // the second 1 MB boundary. Aligning to the part the download actually
    // uses (128 KB for a file this size) lands closer than the 1 MB block and
    // still never lets a part cross that block.
    const size = 3 * 1024 * 1024;
    const start = 1024 * 1024 + 983_040;
    const { client, requests } = fakeClient({ ...VIDEO, fileSize: size }, null, size);

    const download = await streamMessageMedia(client, 1, 2, { range: { start, end: start + 99 } });

    expect(download).toMatchObject({
      status: 206,
      length: 100,
      contentRange: `bytes ${start}-${start + 99}/${size}`,
    });
    expect(requests[0]?.offset).toBe(15 * 128 * 1024);
    expect(requests[0]?.partSize).toBe(128);
    await expect(body(download)).resolves.toEqual(bytesAt(start, 100));
  });

  it('uses the smallest part for a short ranged window', async () => {
    const size = 3 * 1024 * 1024;
    const { client, requests } = fakeClient({ ...VIDEO, fileSize: size }, null, size);

    // A even shorter window keeps the prefetch bounded: one 128 KB part
    // instead of the whole 1 MB block the file's size would otherwise use.
    await streamMessageMedia(client, 1, 2, { range: { start: 0, end: 1 } }, 4 * 1024 * 1024);

    expect(requests[0]).toMatchObject({ offset: 0, partSize: 128 });
  });

  it('serves a suffix range from the end of the file', async () => {
    const { client, requests } = fakeClient(VIDEO);
    const download = await streamMessageMedia(client, 1, 2, { range: { suffix: 500 } });

    expect(download).toMatchObject({ status: 206, length: 500, contentRange: `bytes ${SIZE - 500}-${SIZE - 1}/${SIZE}` });
    await expect(body(download)).resolves.toEqual(bytesAt(SIZE - 500, 500));
    expect(requests[0]?.offset).toBe(SIZE - 500 - ((SIZE - 500) % (128 * 1024)));
  });

  it('aligns to the media window it is given', async () => {
    const { client, requests } = fakeClient(VIDEO);

    const download = await streamMessageMedia(client, 1, 2, { range: { start: 5000, end: 5099 } }, 4096);

    expect(requests[0]?.offset).toBe(4096);
    await expect(body(download)).resolves.toEqual(bytesAt(5000, 100));
  });

  it('rejects a range that starts past the file', async () => {
    const { client } = fakeClient(VIDEO);
    await expect(streamMessageMedia(client, 1, 2, { range: { start: SIZE, end: null } })).rejects.toThrow('outside the file');
  });

  it('serves photos whole, with no content-length promise', async () => {
    const { client } = fakeClient(PHOTO);
    // A range on a photo falls back to the full file: the size list is good
    // for bounds, not for a `content-range`.
    const download = await streamMessageMedia(client, 1, 2, { range: { start: 5, end: 9 } });

    expect(download).toMatchObject({ mime: 'image/jpeg', size: null, length: SIZE, status: 200, contentRange: null });
    await expect(body(download)).resolves.toEqual(bytesAt(0, SIZE));
  });

  it('streams the thumbnail for a poster request', async () => {
    const { client, requests } = fakeClient(VIDEO);
    const download = await streamMessageMedia(client, 1, 2, { thumb: true });

    expect(download).toMatchObject({ mime: 'image/jpeg', size: null, length: 50, status: 200 });
    // The thumbnail location, not the video's.
    expect(requests[0]?.fileSize).toBe(50);
  });

  it('serves a photo bubble the largest preview within the preview box', async () => {
    const photo = {
      type: 'photo',
      fileSize: SIZE,
      thumbnails: [
        { isVideo: false, width: 100, height: 100, fileSize: 10 },
        { isVideo: false, width: 800, height: 800, fileSize: 80 },
        // A photo's size list carries its full-size entry too, which the
        // bubble must not pick.
        { isVideo: false, width: 1280, height: 1280, fileSize: 128 },
      ],
    };
    const { client, requests } = fakeClient(photo);
    const download = await streamMessageMedia(client, 1, 2, { thumb: true });

    expect(download).toMatchObject({ mime: 'image/jpeg', size: null, length: 80, status: 200 });
    expect(requests[0]?.fileSize).toBe(80);
  });

  it('keeps the largest thumbnail when none fits the preview box', async () => {
    const photo = {
      type: 'photo',
      fileSize: SIZE,
      thumbnails: [
        { isVideo: false, width: 960, height: 960, fileSize: 96 },
        { isVideo: false, width: 1280, height: 1280, fileSize: 128 },
      ],
    };
    const { client, requests } = fakeClient(photo);
    const download = await streamMessageMedia(client, 1, 2, { thumb: true });

    expect(download).toMatchObject({ length: 128, status: 200 });
    expect(requests[0]?.fileSize).toBe(128);
  });

  it("streams a link preview's photo through the same route", async () => {
    const { client } = fakeClient(webpageMedia());
    const download = await streamMessageMedia(client, 1, 2);

    // A preview photo is a photo: served whole, as JPEG, with no
    // content-length promise derived from Telegram's size list.
    expect(download).toMatchObject({ mime: 'image/jpeg', size: null, length: SIZE, status: 200, contentRange: null });
    await expect(body(download)).resolves.toEqual(bytesAt(0, SIZE));
  });

  it('rejects a link preview without a photo', async () => {
    const { client } = fakeClient(webpageMedia({ photo: undefined }));
    await expect(streamMessageMedia(client, 1, 2)).rejects.toThrow('no downloadable media');
  });

  it('streams the alternative quality named by its index', async () => {
    const { client, locations } = fakeClient(videoWithAlternatives());
    const download = await streamMessageMedia(client, 1, 2, { quality: 1 });

    // Index 1 is the first alternative (1920x1080, 9500 bytes), not the
    // primary and not the same-resolution HEVC copy listed beside it.
    expect(locations[0]?.fileSize).toBe(9500);
    expect(download).toMatchObject({ mime: 'video/mp4', size: 9500, length: 9500, status: 200 });
  });

  it('resolves max to the largest variant for downloads', async () => {
    const { client, locations } = fakeClient(videoWithAlternatives());
    const download = await streamMessageMedia(client, 1, 2, { quality: 'max' });

    // The HLS manifest and storyboard documents are larger, but not videos.
    expect(locations[0]?.fileSize).toBe(9500);
    expect(download).toMatchObject({ size: 9500, length: 9500, status: 200 });
  });

  it('indexes only real video alternatives', async () => {
    const { client, locations } = fakeClient(videoWithAlternatives());
    const smallest = await streamMessageMedia(client, 1, 2, { quality: 2 });

    expect(locations[0]?.fileSize).toBe(8000);
    expect(smallest).toMatchObject({ size: 8000, length: 8000, status: 200 });
    // Without the non-video alt documents this would select a storyboard.
    await expect(streamMessageMedia(client, 1, 2, { quality: 3 })).rejects.toThrow('out of range');
  });

  it('serves the primary when a quality is requested but no alternative exists', async () => {
    const { client, locations } = fakeClient(VIDEO);
    const download = await streamMessageMedia(client, 1, 2, { quality: 'max' });

    expect(locations[0]).toBe(VIDEO);
    expect(download).toMatchObject({ size: SIZE, length: SIZE, status: 200 });
  });

  it('serves a ranged alternative with its own size in content-range', async () => {
    const { client, locations } = fakeClient(videoWithAlternatives(), null, 9500);
    const download = await streamMessageMedia(client, 1, 2, { quality: 1, range: { start: 100, end: 199 } });

    expect(locations[0]?.fileSize).toBe(9500);
    expect(download).toMatchObject({ status: 206, length: 100, contentRange: 'bytes 100-199/9500' });
  });

  it('resolves a message once for the many ranges of one video', async () => {
    const { client } = fakeClient(VIDEO);
    const getMessages = vi.spyOn(client, 'getMessages');
    const cache = new MediaTargetCache();

    await streamMessageMedia(client, 1, 2, { range: { start: 0, end: 9 } }, MEDIA_WINDOW_BYTES, cache);
    await streamMessageMedia(client, 1, 2, { range: { start: 10, end: 19 } }, MEDIA_WINDOW_BYTES, cache);

    expect(getMessages).toHaveBeenCalledTimes(1);
  });

  it('streams a rich-message photo by id without using the message media cache', async () => {
    const photo = { ...PHOTO, id: Long.fromNumber(77) };
    const richMessage = { photos: { values: () => [photo] } };
    const { client } = fakeClient(null);
    vi.spyOn(client, 'getMessages').mockResolvedValue([{ media: null, richMessage }] as never);
    const cache = new MediaTargetCache();

    const download = await streamMessageMedia(client, 1, 2, { photoId: '77' }, MEDIA_WINDOW_BYTES, cache);
    expect(await body(download)).toEqual(bytesAt(0, SIZE));
    expect(cache.get(1, 2)).toBeNull();
    await expect(streamMessageMedia(client, 1, 2, { photoId: '88' }, MEDIA_WINDOW_BYTES, cache)).rejects.toMatchObject({
      status: 404,
    });
  });

  it('streams a rich-message document by id without using the message media cache', async () => {
    const document = { ...VIDEO, raw: { id: Long.fromNumber(43) } };
    const richMessage = { documents: { values: () => [document] } };
    const { client } = fakeClient(null);
    vi.spyOn(client, 'getMessages').mockResolvedValue([{ media: null, richMessage }] as never);
    const cache = new MediaTargetCache();

    const download = await streamMessageMedia(client, 1, 2, { documentId: '43' }, MEDIA_WINDOW_BYTES, cache);
    expect(await body(download)).toEqual(bytesAt(0, SIZE));
    expect(cache.get(1, 2)).toBeNull();
    await expect(streamMessageMedia(client, 1, 2, { documentId: '44' }, MEDIA_WINDOW_BYTES, cache)).rejects.toMatchObject({
      status: 404,
    });
  });

  it('streams a service-action photo by id', async () => {
    const photo = { ...PHOTO, id: Long.fromNumber(4242) };
    const { client } = fakeClient(null);
    vi.spyOn(client, 'getMessages').mockResolvedValue([
      { media: null, richMessage: null, action: { type: 'photo_changed', photo } },
    ] as never);

    const download = await streamMessageMedia(client, 1, 2, { photoId: '4242' }, MEDIA_WINDOW_BYTES);
    expect(await body(download)).toEqual(bytesAt(0, SIZE));
    await expect(streamMessageMedia(client, 1, 2, { photoId: '88' }, MEDIA_WINDOW_BYTES)).rejects.toMatchObject({
      status: 404,
    });
  });

  it('streams a suggested service photo by id', async () => {
    const photo = { ...PHOTO, id: Long.fromNumber(4243) };
    const { client } = fakeClient(null);
    vi.spyOn(client, 'getMessages').mockResolvedValue([
      { media: null, richMessage: null, action: { type: 'photo_suggested', photo } },
    ] as never);

    const download = await streamMessageMedia(client, 1, 2, { photoId: '4243' }, MEDIA_WINDOW_BYTES);
    expect(await body(download)).toEqual(bytesAt(0, SIZE));
  });

  it('streams a star-gift sticker by document id', async () => {
    const sticker = { ...VIDEO, raw: { id: Long.fromNumber(800) } };
    const { client } = fakeClient(null);
    vi.spyOn(client, 'getMessages').mockResolvedValue([
      { media: null, richMessage: null, action: { type: 'star_gift_sent', gift: { sticker } } },
    ] as never);

    const download = await streamMessageMedia(client, 1, 2, { documentId: '800' }, MEDIA_WINDOW_BYTES);
    expect(await body(download)).toEqual(bytesAt(0, SIZE));
    await expect(streamMessageMedia(client, 1, 2, { documentId: '44' }, MEDIA_WINDOW_BYTES)).rejects.toMatchObject({
      status: 404,
    });
  });

  it('forgets a cached message when the download fails', async () => {
    const { client } = fakeClient(VIDEO);
    const getMessages = vi.spyOn(client, 'getMessages');
    let fail = true;
    vi.spyOn(client, 'downloadAsIterable').mockImplementation(() => {
      if (fail) throw Object.assign(new Error('File ref expired'), { text: 'FILEREF_UPGRADE_NEEDED' });
      return (async function* () {
        yield new Uint8Array([1]);
      })();
    });
    const cache = new MediaTargetCache();

    const first = await streamMessageMedia(client, 1, 2, {}, MEDIA_WINDOW_BYTES, cache);
    await expect(first.stream.getReader().read()).rejects.toThrow('File ref expired');

    fail = false;
    await streamMessageMedia(client, 1, 2, {}, MEDIA_WINDOW_BYTES, cache).then((download) => download.stream.cancel());

    expect(getMessages).toHaveBeenCalledTimes(2);
  });
});

describe('readAvatar', () => {
  it('reads the requested profile photo size whole, with its version token', async () => {
    const photo = { small: { fileSize: 40, uniqueFileId: 'small-1' }, big: { fileSize: 50, uniqueFileId: 'big-1' } };
    const { client, requests } = fakeClient(PHOTO, { photo });

    const avatar = await readAvatar(client, 1, 'big');

    expect(avatar.mime).toBe('image/jpeg');
    expect(avatar.version).toBe('big-1');
    expect(avatar.bytes.byteLength).toBe(SIZE);
    // The whole photo, not a window of it.
    expect(requests).toHaveLength(1);
    expect(requests[0]?.offset).toBeUndefined();
  });

  it('names the photo without reading its bytes', async () => {
    const photo = { small: { fileSize: 40, uniqueFileId: 'small-1' }, big: { fileSize: 50, uniqueFileId: 'big-1' } };
    const { client, requests } = fakeClient(PHOTO, { photo });

    expect(await readAvatarVersion(client, 1, 'small')).toBe('small-1');
    // The version identifies the bytes without fetching them.
    expect(requests).toHaveLength(0);
  });
});
