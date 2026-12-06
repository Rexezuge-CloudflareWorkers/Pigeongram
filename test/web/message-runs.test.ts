import { describe, expect, it } from 'vitest';
import { messageRun } from '../../apps/web/src/message-runs';
import type { MessageDto } from '../../apps/web/src/types';

const BASE = Date.UTC(2026, 0, 5, 12, 0, 0);

function message(id: number, overrides: Partial<MessageDto> = {}): MessageDto {
  return {
    id,
    outgoing: false,
    senderId: '7',
    service: false,
    date: BASE + id * 60_000,
    ...overrides,
  } as MessageDto;
}

function runs(messages: MessageDto[], unreadDividerId: number | null = null) {
  const groups = messages.map((entry) => [entry]);
  return groups.map((_, index) => messageRun(groups, index, unreadDividerId));
}

describe('messageRun', () => {
  it('stacks consecutive bubbles from one sender', () => {
    expect(runs([message(1), message(2), message(3)])).toEqual(['first', 'middle', 'last']);
  });

  it('keeps a lone bubble single', () => {
    expect(runs([message(1)])).toEqual(['single']);
  });

  it('breaks on a different sender or direction', () => {
    expect(runs([message(1), message(2, { senderId: '8' }), message(3, { outgoing: true })])).toEqual(['single', 'single', 'single']);
  });

  it('breaks on a service message', () => {
    expect(runs([message(1), message(2, { service: true }), message(3)])).toEqual(['single', 'single', 'single']);
  });

  it('breaks on a long pause', () => {
    expect(runs([message(1), message(2, { date: BASE + 2 * 60_000 + 10 * 60_000 })])).toEqual(['single', 'single']);
  });

  it('breaks at the unread line', () => {
    expect(runs([message(1), message(2), message(3), message(4)], 3)).toEqual(['first', 'last', 'first', 'last']);
  });
});
