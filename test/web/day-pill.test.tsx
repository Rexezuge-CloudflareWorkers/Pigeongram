import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DAY_PILL_IDLE_MS, dayLabelAtTop } from '../../apps/web/src/day-pill';
import { DayPill } from '../../apps/web/src/components/DayPill';

/**
A DOM node with only the geometry and text the picker reads.
*/
function node(top: number, text: string | null = null): HTMLElement {
  return {
    getBoundingClientRect: () => ({ top }) as DOMRect,
    textContent: text,
  } as unknown as HTMLElement;
}

function position(element: HTMLElement, top: number): void {
  element.getBoundingClientRect = () => ({ top }) as DOMRect;
}

function Harness() {
  const scrollRef = useRef<HTMLDivElement>(null);
  return (
    <div>
      <div ref={scrollRef} data-testid="scroller">
        <div data-day-separator data-testid="yesterday">
          Yesterday
        </div>
        <div data-day-separator data-testid="today">
          Today
        </div>
      </div>
      <DayPill scrollRef={scrollRef} scope="chat" />
    </div>
  );
}

function pill(): HTMLElement {
  const element = document.querySelector<HTMLElement>('.day-pill');
  if (!element) throw new Error('day pill missing');
  return element;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('dayLabelAtTop', () => {
  it('picks the last separator at or above the viewport top', () => {
    const container = node(0);
    expect(dayLabelAtTop(container, [node(-120, 'Yesterday'), node(80, 'Today')])).toBe('Yesterday');
    expect(dayLabelAtTop(container, [node(-120, 'Yesterday'), node(-2, 'Today')])).toBe('Today');
    expect(dayLabelAtTop(container, [node(-120, ' Yesterday '), node(-2, '')])).toBe('Yesterday');
  });

  it('hides while the first separator is still in view', () => {
    expect(dayLabelAtTop(node(0), [node(30, 'Today')])).toBeNull();
    expect(dayLabelAtTop(node(0), [])).toBeNull();
  });
});

describe('DayPill', () => {
  it('shows the day at the top while scrolling and dismisses it when idle', () => {
    render(<Harness />);
    const scroller = screen.getByTestId('scroller');
    const yesterday = screen.getByTestId('yesterday');
    const today = screen.getByTestId('today');
    position(scroller, 0);
    position(yesterday, -120);
    position(today, 200);

    expect(pill().dataset.visible).toBe('false');

    fireEvent.scroll(scroller);
    expect(pill().textContent).toBe('Yesterday');
    expect(pill().dataset.visible).toBe('true');

    position(today, -2);
    fireEvent.scroll(scroller);
    expect(pill().textContent).toBe('Today');
    expect(pill().dataset.visible).toBe('true');

    act(() => {
      vi.advanceTimersByTime(DAY_PILL_IDLE_MS);
    });
    expect(pill().dataset.visible).toBe('false');

    fireEvent.scroll(scroller);
    expect(pill().dataset.visible).toBe('true');
  });
});
