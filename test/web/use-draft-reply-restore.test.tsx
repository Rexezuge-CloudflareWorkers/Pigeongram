import { act, cleanup, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { useDraftReplyRestore } from '../../apps/web/src/useDraftReplyRestore';
import type { ChatDto, DraftDto, MessageDto } from '../../apps/web/src/types';

/**
The draft's reply half restores into the composer, but a selection the reader
made — and then cleared by sending, cancelling or editing — must not be
resurrected by the still-unsynced draft naming the same target.
*/

function message(overrides: Partial<MessageDto> = {}): MessageDto {
  return {
    id: 10,
    chatId: 1,
    groupedId: null,
    senderId: 2,
    senderName: 'Alice',
    senderPhoto: null,
    outgoing: false,
    date: 1,
    pinned: false,
    editDate: null,
    text: 'Hello',
    entities: [],
    rich: null,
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

const chat = { id: 1 } as unknown as ChatDto;

function draft(overrides: Partial<DraftDto> = {}): DraftDto {
  return { chatId: 1, text: 'half typed', replyToMsgId: 10, date: 100, ...overrides };
}

interface HarnessProps {
  draft: DraftDto | null;
  editing: MessageDto | null;
  messages: readonly MessageDto[];
}

function useHarness({ draft: draftProp, editing, messages }: HarnessProps) {
  const [replyingTo, setReplyingTo] = useState<{ chatId: number; message: MessageDto } | null>(null);
  useDraftReplyRestore(chat, draftProp, editing, replyingTo, new Map(messages.map((entry) => [entry.id, entry])), setReplyingTo);
  return { replyingTo, setReplyingTo };
}

function renderRestore(props: HarnessProps) {
  return renderHook((current: HarnessProps) => useHarness(current), { initialProps: props });
}

function select(hook: ReturnType<typeof renderRestore>, target: MessageDto): void {
  act(() => hook.result.current.setReplyingTo({ chatId: 1, message: target }));
}

function clear(hook: ReturnType<typeof renderRestore>): void {
  act(() => hook.result.current.setReplyingTo(null));
}

afterEach(() => {
  cleanup();
});

describe('useDraftReplyRestore', () => {
  it('restores a draft reply once the window holds the message', () => {
    const hook = renderRestore({ draft: draft(), editing: null, messages: [] });
    expect(hook.result.current.replyingTo).toBeNull();

    hook.rerender({ draft: draft(), editing: null, messages: [message()] });

    expect(hook.result.current.replyingTo?.message.id).toBe(10);
  });

  it('does not resurrect a hand-picked reply after the send clears it', () => {
    const target = message();
    const hook = renderRestore({ draft: null, editing: null, messages: [target] });
    select(hook, target);

    // Typing syncs a draft naming the hand-picked target, then the send
    // clears the selection while that draft is still the held one.
    hook.rerender({ draft: draft({ date: 200 }), editing: null, messages: [target] });
    clear(hook);

    expect(hook.result.current.replyingTo).toBeNull();

    // A late echo of the pre-send save (same target, newer timestamp) must
    // not bring the quote back either.
    hook.rerender({ draft: draft({ date: 300 }), editing: null, messages: [target] });
    expect(hook.result.current.replyingTo).toBeNull();
  });

  it('keeps a cancelled restored reply cancelled', () => {
    const hook = renderRestore({ draft: draft(), editing: null, messages: [message()] });
    expect(hook.result.current.replyingTo?.message.id).toBe(10);

    clear(hook);

    expect(hook.result.current.replyingTo).toBeNull();
  });

  it('lets the reader pick the same message again after clearing it', () => {
    const target = message();
    const hook = renderRestore({ draft: null, editing: null, messages: [target] });
    select(hook, target);
    hook.rerender({ draft: draft({ date: 200 }), editing: null, messages: [target] });
    clear(hook);
    expect(hook.result.current.replyingTo).toBeNull();

    select(hook, target);

    expect(hook.result.current.replyingTo?.message.id).toBe(10);
  });

  it('restores a draft saved after the clear', () => {
    const target = message();
    const hook = renderRestore({ draft: null, editing: null, messages: [target] });
    select(hook, target);
    hook.rerender({ draft: draft({ date: 200 }), editing: null, messages: [target] });
    clear(hook);
    expect(hook.result.current.replyingTo).toBeNull();

    hook.rerender({ draft: draft({ date: Date.now() + 60_000 }), editing: null, messages: [target] });

    expect(hook.result.current.replyingTo?.message.id).toBe(10);
  });

  it('restores nothing while an edit owns the box', () => {
    const hook = renderRestore({ draft: draft(), editing: message({ id: 11 }), messages: [message()] });

    expect(hook.result.current.replyingTo).toBeNull();
  });
});
