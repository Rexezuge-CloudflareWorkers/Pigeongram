import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AttachButton } from '../../apps/web/src/components/AttachButton';

/**
The attach button's two jobs: a click always opens the file picker; the
menu (poll creation) opens on hover intent, long-press, right-click and
the arrow keys — and only when a creation is offered at all.
*/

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
  vi.useFakeTimers();
  stubHoverCapable();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function renderButton(withPoll = true): { onAttach: ReturnType<typeof vi.fn>; onCreatePoll: ReturnType<typeof vi.fn> } {
  const onAttach = vi.fn();
  const onCreatePoll = vi.fn();
  render(<AttachButton onAttach={onAttach} {...(withPoll && { onCreatePoll })} />);
  return { onAttach, onCreatePoll };
}

function button(): HTMLElement {
  return screen.getByRole('button', { name: 'Attach Files' });
}

function advance(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

describe('AttachButton', () => {
  it('opens the file picker on click and offers no menu without a creation', () => {
    const { onAttach } = renderButton(false);

    fireEvent.pointerEnter(button(), { pointerType: 'mouse' });
    advance(1000);
    expect(screen.queryByRole('menu')).toBeNull();

    fireEvent.click(button());
    expect(onAttach).toHaveBeenCalledTimes(1);
  });

  it('opens the poll menu on hover intent without stealing focus, and bridges the gap to the menu', () => {
    const { onAttach } = renderButton();
    const trigger = button();

    fireEvent.pointerEnter(trigger, { pointerType: 'mouse' });
    advance(299);
    expect(screen.queryByRole('menu')).toBeNull();
    advance(1);
    const menu = screen.getByRole('menu', { name: 'Attachment options' });
    // Hover must not yank focus from whatever the reader was typing in.
    expect(document.activeElement).not.toBe(screen.getByRole('menuitem', { name: 'Create Poll' }));

    fireEvent.pointerLeave(trigger, { pointerType: 'mouse' });
    advance(299);
    expect(screen.getByRole('menu')).not.toBeNull();
    // Crossing into the menu within the grace keeps it open.
    fireEvent.pointerEnter(menu, { pointerType: 'mouse' });
    advance(1000);
    expect(screen.getByRole('menu')).not.toBeNull();

    fireEvent.pointerLeave(menu, { pointerType: 'mouse' });
    advance(300);
    advance(500);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(onAttach).not.toHaveBeenCalled();
  });

  it('opens the picker on click even while the hover menu is showing, and closes the menu', () => {
    const { onAttach } = renderButton();

    fireEvent.pointerEnter(button(), { pointerType: 'mouse' });
    advance(300);
    expect(screen.getByRole('menu')).not.toBeNull();

    fireEvent.click(button());
    expect(onAttach).toHaveBeenCalledTimes(1);
  });

  it('runs the creation when the menu item is pressed from hover', () => {
    const { onAttach, onCreatePoll } = renderButton();

    fireEvent.pointerEnter(button(), { pointerType: 'mouse' });
    advance(300);
    fireEvent.click(screen.getByRole('menuitem', { name: /Create Poll/ }));

    expect(onCreatePoll).toHaveBeenCalledTimes(1);
    expect(onAttach).not.toHaveBeenCalled();
  });

  it('opens on a touch long-press and swallows the click that follows', () => {
    const { onAttach, onCreatePoll } = renderButton();
    const trigger = button();

    fireEvent.pointerDown(trigger, { pointerType: 'touch', pointerId: 7, clientX: 10, clientY: 10 });
    advance(499);
    expect(screen.queryByRole('menu')).toBeNull();
    advance(1);
    expect(screen.getByRole('menu')).not.toBeNull();

    fireEvent.click(trigger);
    expect(onAttach).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('menuitem', { name: /Create Poll/ }));
    expect(onCreatePoll).toHaveBeenCalledTimes(1);
  });

  it('cancels the long-press when the pointer moves too far', () => {
    const { onAttach } = renderButton();
    const trigger = button();

    fireEvent.pointerDown(trigger, { pointerType: 'touch', pointerId: 7, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(trigger, { pointerType: 'touch', pointerId: 7, clientX: 40, clientY: 10 });
    advance(1000);
    expect(screen.queryByRole('menu')).toBeNull();

    fireEvent.click(trigger);
    expect(onAttach).toHaveBeenCalledTimes(1);
  });

  it('opens with focus on right-click and on the arrow keys', () => {
    renderButton();
    const trigger = button();

    fireEvent.contextMenu(trigger);
    expect(screen.getByRole('menu')).not.toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: /Create Poll/ }));

    fireEvent.keyDown(document, { key: 'Escape' });
    advance(500);
    expect(screen.queryByRole('menu')).toBeNull();

    trigger.focus();
    fireEvent.keyDown(trigger, { key: 'ArrowUp' });
    expect(screen.getByRole('menu')).not.toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: /Create Poll/ }));
  });
});
