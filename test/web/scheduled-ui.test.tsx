import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScheduleSendDialog } from '../../apps/web/src/components/ScheduleSendDialog';
import { SendButton } from '../../apps/web/src/components/SendButton';
import { ScheduledMessagesDialog } from '../../apps/web/src/components/ScheduledMessagesDialog';
import type { MessageDto } from '../../apps/web/src/types';

afterEach(cleanup);

function message(): MessageDto {
  return {
    id: 8,
    chatId: 2,
    groupedId: null,
    senderId: 2,
    senderName: null,
    senderPhoto: null,
    outgoing: true,
    date: 1_900_000_000_000,
    pinned: false,
    editDate: null,
    text: 'queued 8',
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
  };
}

describe('ScheduleSendDialog', () => {
  it('hands the chosen future time back', () => {
    const onConfirm = vi.fn();
    render(<ScheduleSendDialog onClose={() => {}} onConfirm={onConfirm} returnFocus={() => {}} />);
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Send At'), { target: { value: '2099-01-01T10:00' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send Later' }));
    expect(onConfirm).toHaveBeenCalledWith(expect.any(Number));
    expect(onConfirm.mock.calls[0][0]).toBeGreaterThan(Date.now());
  });

  it('refuses a past time and closes without sending', () => {
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    render(<ScheduleSendDialog onClose={onClose} onConfirm={onConfirm} returnFocus={() => {}} />);
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Send At'), { target: { value: '2000-01-01T10:00' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send Later' }));
    expect(screen.getByText('Choose A Future Time.')).toBeDefined();
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalled();
  });
});

describe('SendButton scheduling option', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function renderButton(overrides: Partial<ComponentProps<typeof SendButton>> = {}) {
    const onScheduleDate = vi.fn();
    const onStartRecording = vi.fn();
    render(
      <SendButton
        canRecord={false}
        editing={false}
        disabled={false}
        scheduleEnabled
        onStartRecording={onStartRecording}
        onScheduleDate={onScheduleDate}
        {...overrides}
      />,
    );
    return { onScheduleDate, onStartRecording };
  }

  function pressAndHold(button: HTMLElement, ms = 500): void {
    fireEvent.pointerDown(button, { pointerType: 'touch', pointerId: 1, clientX: 10, clientY: 10 });
    act(() => {
      vi.advanceTimersByTime(ms);
    });
  }

  it('opens the menu on a hold and sends the time chosen in the dialog', () => {
    const { onScheduleDate } = renderButton();
    pressAndHold(screen.getByRole('button', { name: 'Send' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Schedule Message' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Send At'), { target: { value: '2099-01-01T10:00' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send Later' }));
    expect(onScheduleDate).toHaveBeenCalledWith(expect.any(Number));
    expect(onScheduleDate.mock.calls[0][0]).toBeGreaterThan(Date.now());
  });

  it('swallows the click that follows a hold so the draft is not sent', () => {
    const onSubmit = vi.fn();
    render(
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <SendButton
          canRecord={false}
          editing={false}
          disabled={false}
          scheduleEnabled
          onStartRecording={() => {}}
          onScheduleDate={() => {}}
        />
      </form>,
    );
    const button = screen.getByRole('button', { name: 'Send' });
    pressAndHold(button);
    fireEvent.pointerUp(button, { pointerType: 'touch', pointerId: 1 });
    fireEvent.click(button);
    expect(screen.getByRole('menu')).toBeDefined();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('does not swallow a later send after the menu is dismissed', () => {
    const onSubmit = vi.fn();
    render(
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <SendButton
          canRecord={false}
          editing={false}
          disabled={false}
          scheduleEnabled
          onStartRecording={() => {}}
          onScheduleDate={() => {}}
        />
      </form>,
    );
    const button = screen.getByRole('button', { name: 'Send' });
    pressAndHold(button);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Schedule Message' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));

    // The dialog plays its exit beat before unmounting.
    act(() => {
      vi.advanceTimersByTime(150);
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(button.hasAttribute('disabled')).toBe(false);
    fireEvent.click(button);
    expect(onSubmit).toHaveBeenCalled();
  });

  it('sends normally on a short press', () => {
    const onSubmit = vi.fn();
    render(
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <SendButton
          canRecord={false}
          editing={false}
          disabled={false}
          scheduleEnabled
          onStartRecording={() => {}}
          onScheduleDate={() => {}}
        />
      </form>,
    );
    const button = screen.getByRole('button', { name: 'Send' });
    pressAndHold(button, 100);
    fireEvent.pointerUp(button, { pointerType: 'touch', pointerId: 1 });
    fireEvent.click(button);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(onSubmit).toHaveBeenCalled();
  });

  it('cancels the hold when the finger moves', () => {
    renderButton();
    const button = screen.getByRole('button', { name: 'Send' });
    fireEvent.pointerDown(button, { pointerType: 'touch', pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(button, { pointerType: 'touch', pointerId: 1, clientX: 40, clientY: 10 });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('opens the menu with a right-click', () => {
    renderButton();
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Send' }));
    expect(screen.getByRole('menuitem', { name: 'Schedule Message' })).toBeDefined();
  });

  it('offers no menu when scheduling is unavailable', () => {
    const { onStartRecording } = renderButton({ scheduleEnabled: false, canRecord: true });
    const button = screen.getByRole('button', { name: 'Record Voice Message' });
    pressAndHold(button);
    fireEvent.contextMenu(button);
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(button);
    expect(onStartRecording).toHaveBeenCalled();
  });
});

describe('ScheduledMessagesDialog', () => {
  it('offers the three writes a queued message accepts', () => {
    const queued = message();
    const sendNow = vi.fn();
    const remove = vi.fn();
    const edited = vi.fn();
    render(
      <ScheduledMessagesDialog
        controller={{
          isOpen: true,
          messages: [queued],
          loading: false,
          error: null,
          busyIds: new Set(),
          retry: () => {},
          openList: () => {},
          close: () => {},
          apply: () => {},
          schedule: async () => {},
          sendNow,
          remove,
          edited,
        }}
      />,
    );
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Scheduled Messages')).toBeDefined();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send Now' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    expect(sendNow).toHaveBeenCalledWith(queued);
    expect(remove).toHaveBeenCalledWith(queued);
  });

  it('hands an edit back to the composer and shows errors beside rows', () => {
    const queued = message();
    const editing = vi.fn();
    render(
      <ScheduledMessagesDialog
        controller={{
          isOpen: true,
          messages: [queued],
          loading: false,
          error: 'refused',
          busyIds: new Set(),
          retry: () => {},
          openList: () => {},
          close: () => {},
          apply: () => {},
          schedule: async () => {},
          sendNow: async () => {},
          remove: async () => {},
          edited: editing,
        }}
      />,
    );
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('refused')).toBeDefined();
    expect(within(dialog).getByRole('button', { name: 'Send Now' }).hasAttribute('disabled')).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Edit' }));
    expect(editing).toHaveBeenCalledWith(queued);
  });

  it('disables the row actions while a write is in flight', () => {
    const queued = message();
    render(
      <ScheduledMessagesDialog
        controller={{
          isOpen: true,
          messages: [queued],
          loading: false,
          error: null,
          busyIds: new Set([queued.id]),
          retry: () => {},
          openList: () => {},
          close: () => {},
          apply: () => {},
          schedule: async () => {},
          sendNow: async () => {},
          remove: async () => {},
          edited: () => {},
        }}
      />,
    );
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Send Now' }).hasAttribute('disabled')).toBe(true);
  });

  it('shows an empty state', () => {
    render(
      <ScheduledMessagesDialog
        controller={{
          isOpen: true,
          messages: [],
          loading: false,
          error: null,
          busyIds: new Set(),
          retry: () => {},
          openList: () => {},
          close: () => {},
          apply: () => {},
          schedule: async () => {},
          sendNow: async () => {},
          remove: async () => {},
          edited: () => {},
        }}
      />,
    );
    expect(screen.getByText('No Scheduled Messages.')).toBeDefined();
  });
});
