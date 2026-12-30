import { describe, expect, it } from 'vitest';
import { hasEditableCaption, isEditableMessage } from '../../apps/web/src/message-editable';
import type { MessageDto, MessageMediaDto, MessagePollDto } from '../../apps/web/src/types';

function media(kind: MessageMediaDto['kind']): MessageMediaDto {
  return { kind, fileName: null, mime: null, size: null, width: null, height: null, duration: null };
}

const poll: MessagePollDto = {
  id: 'p1',
  question: 'Q?',
  answers: [],
  totalVoters: null,
  closed: false,
  quiz: false,
  multiple: false,
  revotingDisabled: false,
  hideResultsUntilClose: false,
  solution: null,
};

function message(overrides: Partial<MessageDto> = {}): MessageDto {
  return {
    id: 10,
    chatId: 2,
    groupedId: null,
    senderId: 2,
    senderName: 'Ada',
    senderPhoto: null,
    outgoing: true,
    date: 1_700_000_000_000,
    pinned: false,
    editDate: null,
    text: 'before',
    entities: [],
    reactions: [],
    service: false,
    media: null,
    webPage: null,
    poll: null,
    markup: null,
    replyKeyboard: null,
    reply: null,
    forward: null,
    views: null,
    comments: null,
    ...overrides,
  };
}

describe('isEditableMessage', () => {
  it('accepts a text message with body, and a link preview beside it as before', () => {
    expect(isEditableMessage(message())).toBe(true);
    expect(isEditableMessage(message({ text: '' }))).toBe(false);
    expect(
      isEditableMessage(
        message({
          webPage: {
            url: 'https://example.com/a',
            displayUrl: 'example.com/a',
            siteName: null,
            title: null,
            description: null,
            displaySize: 'small',
            photo: null,
          },
        }),
      ),
    ).toBe(true);
  });

  it.each(['photo', 'video', 'animation', 'document', 'audio', 'voice'] as const)(
    'accepts a captionless %s message (adding a caption is the edit)',
    (kind) => {
      expect(isEditableMessage(message({ media: media(kind), text: '' }))).toBe(true);
      expect(hasEditableCaption(message({ media: media(kind), text: '' }))).toBe(true);
    },
  );

  it.each(['sticker', 'widget', 'location', 'unsupported'] as const)('refuses a %s message', (kind) => {
    expect(isEditableMessage(message({ media: media(kind), text: 'caption' }))).toBe(false);
    expect(hasEditableCaption(message({ media: media(kind), text: 'caption' }))).toBe(false);
  });

  it('refuses a poll and a rich post whatever they carry', () => {
    expect(isEditableMessage(message({ poll, media: null }))).toBe(false);
    expect(isEditableMessage(message({ rich: { rtl: false, part: false, blocks: [] } }))).toBe(false);
  });

  it('names no editable caption for a text message', () => {
    expect(hasEditableCaption(message())).toBe(false);
    expect(hasEditableCaption(message({ media: null }))).toBe(false);
  });
});
