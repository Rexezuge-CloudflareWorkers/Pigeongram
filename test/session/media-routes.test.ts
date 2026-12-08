import { describe, expect, it, vi } from 'vitest';
import type { AvatarCache } from '../../packages/backend-services/src/session/avatar-cache';
import type { TelegramDriver } from '../../packages/backend-services/src/session/driver';
import { RangeNotSatisfiableError } from '../../packages/backend-services/src/session/errors';
import type { MediaDownload } from '../../packages/backend-services/src/session/media';
import {
  avatarResponse,
  fileResponse,
  stickerResponse,
  uploadGroupResponse,
} from '../../packages/backend-services/src/session/media-routes';
import type { UploadGroupSpec } from '../../packages/backend-services/src/session/upload-spec';

/**
The HTTP half of `/user/file` and `/user/avatar`: which `Range` forms reach the
download, and which headers make a `<video>` seek. The engine test suite
covers the malformed-coordinate 400s; these cases lock the 200/206 contract.
*/

function download(overrides: Partial<MediaDownload> = {}): MediaDownload {
  return {
    stream: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2, 3, 4]));
        controller.close();
      },
    }),
    mime: 'video/mp4',
    size: 1000,
    length: 4,
    status: 200,
    contentRange: null,
    etag: '"file-1"',
    ...overrides,
  };
}

function stubDriver(media: MediaDownload): { driver: TelegramDriver; streamMessageMedia: ReturnType<typeof vi.fn> } {
  const streamMessageMedia = vi.fn(async () => media);
  return { driver: { streamMessageMedia } as unknown as TelegramDriver, streamMessageMedia };
}

function target(path: string, headers: Record<string, string> = {}, method = 'GET'): { request: Request; url: URL } {
  const url = new URL(`https://session-engine.internal${path}`);
  return { request: new Request(url, { method, headers }), url };
}

describe('fileResponse', () => {
  it('serves a whole file with range support advertised', async () => {
    const { driver, streamMessageMedia } = stubDriver(download());
    const { request, url } = target('/user/file?chatId=1&messageId=2');

    const response = await fileResponse(driver, request, url);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('video/mp4');
    expect(response.headers.get('content-length')).toBe('4');
    expect(response.headers.get('content-disposition')).toBe('inline');
    expect(response.headers.get('accept-ranges')).toBe('bytes');
    expect(response.headers.get('content-range')).toBeNull();
    expect(response.headers.get('etag')).toBe('"file-1"');
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4]));
    expect(streamMessageMedia).toHaveBeenCalledWith(1, 2, {});
  });

  it('forces inline image media into a browser download when requested', async () => {
    const { url, request } = target('/user/file?chatId=1&messageId=2&download=1');
    const { driver: imageDriver } = stubDriver(download({ mime: 'image/jpeg' }));

    const response = await fileResponse(imageDriver, request, url);

    expect(response.headers.get('content-disposition')).toBe('attachment');
    expect(response.headers.get('content-length')).toBe('4');
  });

  it('keeps ordinary image media inline', async () => {
    const { request, url } = target('/user/file?chatId=1&messageId=2');
    const response = await fileResponse(stubDriver(download({ mime: 'image/jpeg' })).driver, request, url);

    expect(response.headers.get('content-disposition')).toBe('inline');
  });

  it('serves a voice note inline so the player can stream it', async () => {
    const { driver } = stubDriver(download({ mime: 'audio/ogg' }));
    const { request, url } = target('/user/file?chatId=1&messageId=2');

    const response = await fileResponse(driver, request, url);

    expect(response.headers.get('content-type')).toBe('audio/ogg');
    expect(response.headers.get('content-disposition')).toBe('inline');
    expect(response.headers.get('accept-ranges')).toBe('bytes');
  });

  it('forwards a bounded range and its 206 metadata', async () => {
    const media = download({ status: 206, length: 100, contentRange: 'bytes 100-199/1000' });
    const { driver, streamMessageMedia } = stubDriver(media);
    const { request, url } = target('/user/file?chatId=1&messageId=2', { range: 'bytes=100-199' });

    const response = await fileResponse(driver, request, url);

    expect(response.status).toBe(206);
    expect(response.headers.get('content-range')).toBe('bytes 100-199/1000');
    expect(streamMessageMedia).toHaveBeenCalledWith(1, 2, { range: { start: 100, end: 199 } });
  });

  it('forwards an open-ended range, the form a seeking player sends', async () => {
    const { driver, streamMessageMedia } = stubDriver(download({ status: 206, length: 600, contentRange: 'bytes 400-999/1000' }));
    const { request, url } = target('/user/file?chatId=1&messageId=2', { range: 'bytes=400-' });

    await fileResponse(driver, request, url);

    expect(streamMessageMedia).toHaveBeenCalledWith(1, 2, { range: { start: 400, end: null } });
  });

  it('ignores malformed and multi-part ranges instead of failing the player', async () => {
    const ranges = ['bytes=abc', 'bytes=0-1,5-9', 'items=0-1', 'bytes=10-5'];
    for (const range of ranges) {
      const { driver, streamMessageMedia } = stubDriver(download());
      const { request, url } = target('/user/file?chatId=1&messageId=2', { range });
      const response = await fileResponse(driver, request, url);
      expect(response.status, range).toBe(200);
      expect(streamMessageMedia, range).toHaveBeenCalledWith(1, 2, {});
    }
  });

  it('forwards a numeric stream quality and max for downloads', async () => {
    const { driver, streamMessageMedia } = stubDriver(download());
    const quality = target('/user/file?chatId=1&messageId=2&quality=1');
    await fileResponse(driver, quality.request, quality.url);
    expect(streamMessageMedia).toHaveBeenCalledWith(1, 2, { quality: 1 });

    const max = target('/user/file?chatId=1&messageId=2&quality=max');
    await fileResponse(driver, max.request, max.url);
    expect(streamMessageMedia).toHaveBeenLastCalledWith(1, 2, { quality: 'max' });
  });

  it('rejects an invalid quality value', async () => {
    const { driver } = stubDriver(download());
    const { request, url } = target('/user/file?chatId=1&messageId=2&quality=nope');
    await expect(fileResponse(driver, request, url)).rejects.toMatchObject({ status: 400 });
  });

  it('refuses a numeric parameter that is not plain digits', async () => {
    // `Number()` would take `1e3`, `0x10` and a padded `" 1 "`; a query
    // parameter is the digits the caller wrote.
    const { driver } = stubDriver(download());
    for (const chatId of ['1e3', '0x10', '%201', '1.5', 'Infinity', '-0']) {
      const { request, url } = target(`/user/file?chatId=${chatId}&messageId=2`);
      await expect(fileResponse(driver, request, url), chatId).rejects.toMatchObject({ status: 400 });
    }
    for (const messageId of ['2e3', '0x10', '2.5']) {
      const { request, url } = target(`/user/file?chatId=1&messageId=${messageId}`);
      await expect(fileResponse(driver, request, url), messageId).rejects.toMatchObject({ status: 400 });
    }
  });

  it('passes a rich-message photo id to the stream and rejects a malformed one', async () => {
    const { driver, streamMessageMedia } = stubDriver(download({ mime: 'image/jpeg' }));
    const { request, url } = target('/user/file?chatId=1&messageId=2&photoId=77');
    await fileResponse(driver, request, url);
    expect(streamMessageMedia).toHaveBeenCalledWith(1, 2, { photoId: '77' });

    const bad = target('/user/file?chatId=1&messageId=2&photoId=abc');
    await expect(fileResponse(driver, bad.request, bad.url)).rejects.toMatchObject({ status: 400 });
  });

  it('passes a rich-message document id to the stream and rejects a malformed one', async () => {
    const { driver, streamMessageMedia } = stubDriver(download({ mime: 'video/mp4' }));
    const { request, url } = target('/user/file?chatId=1&messageId=2&documentId=43');
    await fileResponse(driver, request, url);
    expect(streamMessageMedia).toHaveBeenCalledWith(1, 2, { documentId: '43' });

    const bad = target('/user/file?chatId=1&messageId=2&documentId=abc');
    await expect(fileResponse(driver, bad.request, bad.url)).rejects.toMatchObject({ status: 400 });
  });

  it('answers a poster request from the thumbnail', async () => {
    const { driver, streamMessageMedia } = stubDriver(download({ mime: 'image/jpeg', length: null }));
    const { request, url } = target('/user/file?chatId=1&messageId=2&thumb=1');

    const response = await fileResponse(driver, request, url);

    expect(response.headers.get('content-type')).toBe('image/jpeg');
    expect(response.headers.get('content-length')).toBeNull();
    expect(streamMessageMedia).toHaveBeenCalledWith(1, 2, { thumb: true });
  });

  it('answers a range outside the file with 416 and the file size', async () => {
    const streamMessageMedia = vi.fn(async () => {
      throw new RangeNotSatisfiableError(1000);
    });
    const driver = { streamMessageMedia } as unknown as TelegramDriver;
    const { request, url } = target('/user/file?chatId=1&messageId=2', { range: 'bytes=5000-' });

    const response = await fileResponse(driver, request, url);

    expect(response.status).toBe(416);
    expect(response.headers.get('content-range')).toBe('bytes */1000');
    expect(response.headers.get('accept-ranges')).toBe('bytes');
  });

  it('forwards a suffix range instead of serving the whole file', async () => {
    const media = download({ status: 206, length: 500, contentRange: 'bytes 500-999/1000' });
    const { driver, streamMessageMedia } = stubDriver(media);
    const { request, url } = target('/user/file?chatId=1&messageId=2', { range: 'bytes=-500' });

    await fileResponse(driver, request, url);

    expect(streamMessageMedia).toHaveBeenCalledWith(1, 2, { range: { suffix: 500 } });
  });

  it('re-requests the whole file when If-Range names another entity', async () => {
    const first = download({ status: 206, length: 100, contentRange: 'bytes 100-199/1000' });
    const whole = download();
    const streamMessageMedia = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(whole);
    const driver = { streamMessageMedia } as unknown as TelegramDriver;
    const { request, url } = target('/user/file?chatId=1&messageId=2', {
      range: 'bytes=100-199',
      'if-range': '"file-0"',
    });

    const response = await fileResponse(driver, request, url);

    expect(response.status).toBe(200);
    expect(streamMessageMedia).toHaveBeenLastCalledWith(1, 2, {});
  });

  it('answers a matching If-None-Match with 304', async () => {
    const { driver } = stubDriver(download());
    const { request, url } = target('/user/file?chatId=1&messageId=2', { 'if-none-match': '"file-0", "file-1"' });

    const response = await fileResponse(driver, request, url);

    expect(response.status).toBe(304);
    expect(response.headers.get('etag')).toBe('"file-1"');
  });

  it('answers HEAD with the headers and no body', async () => {
    const { driver, streamMessageMedia } = stubDriver(download({ status: 206, length: 100, contentRange: 'bytes 0-99/1000' }));
    const { request, url } = target('/user/file?chatId=1&messageId=2', { range: 'bytes=0-99' }, 'HEAD');

    const response = await fileResponse(driver, request, url);

    expect(response.status).toBe(206);
    expect(response.headers.get('content-range')).toBe('bytes 0-99/1000');
    expect(await response.text()).toBe('');
    expect(streamMessageMedia).toHaveBeenCalledOnce();
  });
});

describe('uploadGroupResponse', () => {
  it('parses the manifest, hands the raw body to the driver and returns every message', async () => {
    const manifest = Buffer.from(
      JSON.stringify([
        { kind: 'document', size: 2, fileName: 'a.txt', mime: 'text/plain' },
        { kind: 'document', size: 3, fileName: 'b.txt', mime: 'text/plain' },
      ]),
    ).toString('base64url');
    const sendUploadGroup = vi.fn(async (_spec: UploadGroupSpec, _body: ReadableStream<Uint8Array>) => [{ id: 2 }, { id: 1 }]);
    const driver = { sendUploadGroup } as unknown as TelegramDriver;
    const { url } = target(`/user/upload-group?chatId=1&manifest=${manifest}`);
    const upload = new Request(url, {
      method: 'POST',
      body: 'abcde',
      headers: { 'content-type': 'application/octet-stream', 'content-length': '5' },
    });

    const response = await uploadGroupResponse(driver, upload, url, { maxUploadBytes: 100 });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ messages: [{ id: 2 }, { id: 1 }] });
    expect(sendUploadGroup).toHaveBeenCalledTimes(1);
    expect(sendUploadGroup.mock.calls[0]?.[0]).toMatchObject({
      chatId: 1,
      items: [
        { kind: 'document', size: 2, fileName: 'a.txt' },
        { kind: 'document', size: 3, fileName: 'b.txt' },
      ],
    });
    // The route wraps the request stream in a byte-counting reader, so the
    // driver no longer sees the original stream object.
    expect(sendUploadGroup.mock.calls[0]?.[1]).toBeInstanceOf(ReadableStream);
  });

  it('400s a body longer than the manifest declares', async () => {
    const sendUploadGroup = vi.fn(async (_spec: UploadGroupSpec, body: ReadableStream<Uint8Array>) => {
      const reader = body.getReader();
      try {
        while (!(await reader.read()).done) {
          // Drain so the counting stream sees the whole body.
        }
      } catch {
        // The stream reports the mismatch as a typed 400.
      }
      return [];
    });
    const driver = { sendUploadGroup } as unknown as TelegramDriver;
    const manifest = Buffer.from(JSON.stringify([{ kind: 'document', size: 2, fileName: 'a.txt', mime: 'text/plain' }])).toString(
      'base64url',
    );
    const { url } = target(`/user/upload-group?chatId=1&manifest=${manifest}`);
    const upload = new Request(url, {
      method: 'POST',
      body: 'a much longer body than the manifest declares',
      headers: { 'content-type': 'application/octet-stream' },
    });

    await expect(uploadGroupResponse(driver, upload, url, { maxUploadBytes: 100 })).rejects.toMatchObject({ status: 400 });
  });

  it('400s an invalid manifest before the driver sees it', async () => {
    const sendUploadGroup = vi.fn();
    const driver = { sendUploadGroup } as unknown as TelegramDriver;
    const { url } = target('/user/upload-group?chatId=1&manifest=!!!');
    const upload = new Request(url, { method: 'POST', body: 'x' });

    await expect(uploadGroupResponse(driver, upload, url, { maxUploadBytes: 100 })).rejects.toMatchObject({ status: 400 });
    expect(sendUploadGroup).not.toHaveBeenCalled();
  });
});

describe('avatarResponse', () => {
  /**
  A cache the test can inspect: the real one is the engine's SQLite.
  */
  function fakeCache(): { cache: AvatarCache; stored: Map<string, string> } {
    const stored = new Map<string, string>();
    const cache = {
      read: (version: string, size: string) => {
        const bytes = stored.get(`${version}:${size}`);
        return bytes === undefined ? null : { mime: 'image/jpeg', bytes: new TextEncoder().encode(bytes) };
      },
      write: (version: string, size: string, _mime: string, bytes: Uint8Array): void => {
        stored.set(`${version}:${size}`, new TextDecoder().decode(bytes));
      },
    } as unknown as AvatarCache;
    return { cache, stored };
  }

  it('serves the cached bytes and keeps them for a day', async () => {
    const readAvatarVersion = vi.fn(async () => 'version-1');
    const readAvatar = vi.fn(async () => ({ mime: 'image/jpeg', bytes: new Uint8Array([1, 2, 3]), version: 'version-1' }));
    const driver = { readAvatarVersion, readAvatar } as unknown as TelegramDriver;
    const { cache, stored } = fakeCache();
    const { url } = target('/user/avatar?chatId=7&size=big');

    const response = await avatarResponse(driver, cache, url);

    expect(readAvatarVersion).toHaveBeenCalledWith(7, 'big');
    expect(readAvatar).toHaveBeenCalledWith(7, 'big');
    expect(response.headers.get('content-type')).toBe('image/jpeg');
    expect(response.headers.get('cache-control')).toBe('private, max-age=86400');
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    // The bytes are kept, so the next request never reaches Telegram again.
    expect(stored.has('version-1:big')).toBe(true);
  });

  it('answers from the cache without asking Telegram for the bytes', async () => {
    const readAvatarVersion = vi.fn(async () => 'version-1');
    const readAvatar = vi.fn(async () => ({ mime: 'image/jpeg', bytes: new Uint8Array([1]), version: 'version-1' }));
    const driver = { readAvatarVersion, readAvatar } as unknown as TelegramDriver;
    const { cache } = fakeCache();
    const { url } = target('/user/avatar?chatId=7&size=small');
    await avatarResponse(driver, cache, url);

    const cached = await avatarResponse(driver, cache, url);

    expect(readAvatar).toHaveBeenCalledTimes(1);
    expect(cached.headers.get('content-type')).toBe('image/jpeg');
  });
});

describe('stickerResponse', () => {
  function stickerDriver(media: MediaDownload): {
    driver: TelegramDriver;
    streamSticker: ReturnType<typeof vi.fn>;
  } {
    const streamSticker = vi.fn(async () => media);
    return { driver: { streamSticker } as unknown as TelegramDriver, streamSticker };
  }

  it('serves the preview bytes inline with the route cache', async () => {
    const { driver, streamSticker } = stickerDriver(download({ mime: 'image/webp', size: null }));
    const { url } = target('/user/sticker?documentId=42&thumb=1');

    const response = await stickerResponse(driver, url);

    expect(streamSticker).toHaveBeenCalledWith('42', true);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/webp');
    expect(response.headers.get('cache-control')).toBe('private, max-age=86400');
    expect(response.headers.get('content-disposition')).toBe('inline');
  });

  it('asks for the whole sticker when no thumbnail was requested', async () => {
    const { driver, streamSticker } = stickerDriver(download({ mime: 'image/webp' }));
    const { url } = target('/user/sticker?documentId=42');

    await stickerResponse(driver, url);

    expect(streamSticker).toHaveBeenCalledWith('42', false);
  });

  it('400s a request that names no usable document id', async () => {
    const { driver } = stickerDriver(download());

    for (const query of ['', '?documentId=', '?documentId=abc', '?documentId=1.5']) {
      const { url } = target(`/user/sticker${query}`);
      await expect(stickerResponse(driver, url)).rejects.toMatchObject({ status: 400 });
    }
  });
});
