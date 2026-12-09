import { describe, expect, it } from 'vitest';
import { applyDraftDialog } from '../../apps/web/src/state/draft';
import type { ChatDto, DialogDto, DraftDto } from '../../apps/web/src/types';

/**
The chat-list draft fold: a draft replaces the row's state without moving
it, and clearing it gives the row its last message back.
*/
const CHAT: ChatDto = {
  id: 7,
  kind: 'user',
  title: 'Ada',
  username: null,
  photo: null,
  canSendMessages: true,
  canDeleteMessages: true,
  canPinMessages: true,
  canLeave: false,
  canBlock: false,
  canSetAutoDelete: true,
  canEditProfile: false,
  presence: null,
};

function dialog(draft: DraftDto | null = null): DialogDto {
  return {
    chat: CHAT,
    lastMessage: null,
    unread: 0,
    readInboxMaxId: 0,
    readOutboxMaxId: 0,
    pinned: false,
    muted: false,
    autoDeletePeriodSeconds: null,
    draft,
    archived: false,
  };
}

const DRAFT: DraftDto = { chatId: 7, text: 'half typed', replyToMsgId: 42, date: 123 };

describe('applyDraftDialog', () => {
  it('sets and clears the row draft', () => {
    const withDraft = applyDraftDialog([dialog()], 7, DRAFT);
    expect(withDraft[0]?.draft).toEqual(DRAFT);
    const cleared = applyDraftDialog(withDraft, 7, null);
    expect(cleared[0]?.draft).toBeNull();
  });

  it('is a no-op for an unknown chat or an unchanged draft', () => {
    const rows = [dialog(DRAFT)];
    expect(applyDraftDialog(rows, 8, null)).toBe(rows);
    expect(applyDraftDialog(rows, 7, DRAFT)).toBe(rows);
  });
});
