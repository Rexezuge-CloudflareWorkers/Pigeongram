import { describe, expect, it } from 'vitest';
import { senderOf } from '../../apps/web/src/message-sender';
import type { ChatDto, MessageDto } from '../../apps/web/src/types';

/**
Who a one-line preview names as the sender.
*/

const chat = { id: 2, title: 'Channel' } as ChatDto;

function message(overrides: Partial<MessageDto> = {}): MessageDto {
  return { outgoing: false, senderName: 'Alice', ...overrides } as MessageDto;
}

describe('senderOf', () => {
  it('names the reader for an outgoing message', () => {
    expect(senderOf(message({ outgoing: true, senderName: 'Alice' }), chat, 'You')).toBe('You');
  });

  it('names the sender of an incoming message', () => {
    expect(senderOf(message(), chat, 'You')).toBe('Alice');
  });

  it("falls back to the chat's title when Telegram names no sender", () => {
    expect(senderOf(message({ senderName: null }), chat, 'You')).toBe('Channel');
  });
});
