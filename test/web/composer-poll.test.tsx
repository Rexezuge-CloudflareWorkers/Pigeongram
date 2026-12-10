import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Composer } from '../../apps/web/src/components/Composer';
import type { ActiveReplyKeyboard } from '../../apps/web/src/reply-keyboard';
import type { PollDraft } from '../../apps/web/src/types';

/**
The composer's poll entry points: the attach menu's Create Poll and a
bot's `request_poll` reply-keyboard button both open the one dialog, and
the dialog's confirm reaches the caller's create with the reply target.
Without an offered create, neither entry exists.
*/

const POLL_KEYBOARD: ActiveReplyKeyboard = {
  messageId: 5,
  keyboard: {
    kind: 'keyboard',
    rows: [[{ text: 'Make A Poll', style: null, kind: 'request_poll' }]],
    oneTime: false,
    placeholder: null,
  },
};

function stubHoverCapable(): void {
  Object.defineProperty(globalThis, 'matchMedia', {
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: true,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
}

beforeEach(() => {
  stubHoverCapable();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

interface RenderOptions {
  onCreatePoll?: (draft: PollDraft, replyTo?: number) => Promise<void>;
  replyKeyboard?: ActiveReplyKeyboard | null;
}

function renderComposer(options: RenderOptions = {}) {
  const onCreatePoll = options.onCreatePoll;
  render(
    <Composer
      placeholder="Message"
      replyTarget={null}
      onCancelReply={() => {}}
      onSend={async () => {}}
      onAttach={async () => {}}
      {...(onCreatePoll !== undefined && { onCreatePoll })}
      {...(options.replyKeyboard !== undefined && options.replyKeyboard !== null && { replyKeyboard: options.replyKeyboard })}
      onPressReplyKeyboard={() => {}}
    />,
  );
}

function fillDialog(): void {
  fireEvent.change(screen.getByLabelText(/Question/), { target: { value: 'Tea or coffee?' } });
  const inputs = screen.getAllByPlaceholderText('Answer');
  fireEvent.change(inputs[0]!, { target: { value: 'Tea' } });
  fireEvent.change(inputs[1]!, { target: { value: 'Coffee' } });
}

describe('Composer poll creation', () => {
  it('opens the dialog from the attach hover menu and creates through the caller', async () => {
    vi.useFakeTimers();
    const onCreatePoll = vi.fn(async () => {});
    renderComposer({ onCreatePoll });

    fireEvent.pointerEnter(screen.getByRole('button', { name: 'Attach Files' }), { pointerType: 'mouse' });
    act(() => {
      vi.advanceTimersByTime(300);
    });
    fireEvent.click(screen.getByRole('menuitem', { name: /Create Poll/ }));

    expect(screen.getByRole('dialog')).not.toBeNull();
    vi.useRealTimers();
    fillDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Create Poll' }));

    await waitFor(() =>
      expect(onCreatePoll).toHaveBeenCalledWith(
        expect.objectContaining({
          question: 'Tea or coffee?',
          answers: ['Tea', 'Coffee'],
          randomId: expect.stringMatching(/^[1-9]\d*$/),
        }),
        undefined,
      ),
    );
  });

  it('opens the dialog from a request_poll reply-keyboard button', async () => {
    const onCreatePoll = vi.fn(async () => {});
    renderComposer({ onCreatePoll, replyKeyboard: POLL_KEYBOARD });

    fireEvent.click(screen.getByRole('button', { name: 'Show Bot Keyboard' }));
    const pollButton = screen.getByRole('button', { name: 'Make A Poll' });
    expect(pollButton).toHaveProperty('disabled', false);
    fireEvent.click(pollButton);

    expect(screen.getByRole('dialog')).not.toBeNull();
    fillDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Create Poll' }));
    await waitFor(() => expect(onCreatePoll).toHaveBeenCalledTimes(1));
  });

  it('keeps the poll button disabled and the attach button plain where creation is not offered', () => {
    vi.useFakeTimers();
    renderComposer({ replyKeyboard: POLL_KEYBOARD });

    fireEvent.click(screen.getByRole('button', { name: 'Show Bot Keyboard' }));
    expect(screen.getByRole('button', { name: 'Make A Poll' })).toHaveProperty('disabled', true);

    fireEvent.pointerEnter(screen.getByRole('button', { name: 'Attach Files' }), { pointerType: 'mouse' });
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
