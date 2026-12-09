import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ChatDto, DialogDto } from '../../apps/web/src/types';
import { useShellChatBlocking } from '../../apps/web/src/useShellChatBlocking';

/**
The shell's block ask: blocking opens the confirmation, unblocking writes at
once, and a chat outside the blockable rule asks for nothing.
*/

function chat(overrides: Partial<ChatDto> = {}): ChatDto {
  return {
    id: 2,
    kind: 'user',
    title: 'Bob',
    username: 'bob',
    photo: null,
    canSendMessages: true,
    canDeleteMessages: true,
    canPinMessages: true,
    canLeave: false,
    canEditProfile: false,
    canBlock: true,
    canSetAutoDelete: false,
    presence: null,
    ...overrides,
  };
}

function dialog(withChat: ChatDto): DialogDto {
  return {
    chat: withChat,
    lastMessage: null,
    unread: 0,
    readInboxMaxId: 0,
    readOutboxMaxId: 0,
    pinned: false,
    muted: false,
    archived: false,
    autoDeletePeriodSeconds: null,
  };
}

function harness(selectedChat: ChatDto | null, listed: ChatDto | undefined) {
  const setBlocked = vi.fn(async () => {});
  const findDialog = vi.fn((chatId: number) => (listed !== undefined && listed.id === chatId ? dialog(listed) : undefined));
  const hook = renderHook(() => useShellChatBlocking({ selected: selectedChat, findDialog, setBlocked }));
  return { ...hook, setBlocked };
}

describe('useShellChatBlocking', () => {
  it('asks for confirmation before blocking from the list', async () => {
    const { result, setBlocked } = harness(null, chat());

    act(() => result.current.requestFromList(2));
    expect(result.current.dialogProps.target).toEqual({ chatId: 2, title: 'Bob' });
    expect(setBlocked).not.toHaveBeenCalled();

    await act(async () => {
      await result.current.dialogProps.onConfirm();
    });
    expect(setBlocked).toHaveBeenCalledWith(2, true);
    expect(result.current.dialogProps.target).toBeNull();
  });

  it('unblocks directly, without a confirmation', () => {
    const { result, setBlocked } = harness(null, chat({ blocked: true }));

    act(() => result.current.requestFromList(2));

    expect(setBlocked).toHaveBeenCalledWith(2, false);
    expect(result.current.dialogProps.target).toBeNull();
  });

  it('asks from the open thread and withholds the ask outside the rule', () => {
    const selected = chat();
    const { result, setBlocked } = harness(selected, selected);

    act(() => result.current.requestFromThread());
    expect(result.current.dialogProps.target).toEqual({ chatId: 2, title: 'Bob' });
    act(() => result.current.dialogProps.onCancel());
    expect(result.current.dialogProps.target).toBeNull();

    const group = chat({ id: 3, kind: 'supergroup', canBlock: false });
    const bare = harness(group, group);
    act(() => bare.result.current.requestFromList(3));
    expect(bare.result.current.dialogProps.target).toBeNull();
    expect(setBlocked).not.toHaveBeenCalled();
  });
});
