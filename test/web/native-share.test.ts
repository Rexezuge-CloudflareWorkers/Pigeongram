import { describe, expect, it } from 'vitest';
import { nativeSharePayload } from '../../apps/web/src/native-share';
import type { MessageDto } from '../../apps/web/src/types';

function message(overrides: Partial<MessageDto>): MessageDto {
  return {
    chatId: 7,
    id: 5,
    text: '',
    service: false,
    media: null,
    ...overrides,
  } as MessageDto;
}

describe('native share payloads', () => {
  it('shares a downloadable file through the same-origin max-quality route', () => {
    const payload = nativeSharePayload(
      message({
        text: '  Report  ',
        media: { kind: 'document', fileName: 'report.pdf', mime: 'application/pdf' } as MessageDto['media'],
      }),
      null,
    );
    expect(payload?.fileName).toBe('report.pdf');
    expect(payload?.text).toBe('Report');
    const url = new URL(payload?.url ?? '');
    expect(url.origin).toBe(location.origin);
    expect(url.pathname).toBe('/user/file');
    expect(url.searchParams.get('chatId')).toBe('7');
    expect(url.searchParams.get('messageId')).toBe('5');
    expect(url.searchParams.get('quality')).toBe('max');
    expect(url.searchParams.get('download')).toBe('1');
  });

  it('shares text with a public link once', () => {
    const link = 'https://t.me/example/5';
    expect(nativeSharePayload(message({ text: '  Hello  ' }), link)).toEqual({ text: `Hello\n\n${link}` });
    expect(nativeSharePayload(message({ text: `Hello ${link}` }), link)).toEqual({ text: `Hello ${link}` });
    expect(nativeSharePayload(message({ text: '' }), link)).toEqual({ text: link });
  });

  it('refuses service messages and messages with nothing to share', () => {
    expect(nativeSharePayload(message({ service: true, text: 'joined' }), 'https://t.me/example/1')).toBeNull();
    expect(nativeSharePayload(message({ text: ' '.repeat(3) }), null)).toBeNull();
  });
});
