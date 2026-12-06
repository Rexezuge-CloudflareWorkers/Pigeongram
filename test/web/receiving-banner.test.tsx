import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReceivingBanner } from '../../apps/web/src/components/ReceivingBanner';

describe('ReceivingBanner', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('announces the fresh read over a restored chat list', () => {
    render(<ReceivingBanner visible />);

    const status = screen.getByRole('status');
    expect(status.textContent).toContain('Receiving');
    // The spinner is decorative; the status text carries the meaning.
    expect(status.querySelector('[aria-hidden="true"]')).not.toBeNull();
  });

  it('renders nothing once the list is settled', () => {
    render(<ReceivingBanner visible={false} />);

    expect(screen.queryByRole('status')).toBeNull();
  });

  it('holds its exit beat before leaving the list', () => {
    vi.useFakeTimers();
    const { rerender } = render(<ReceivingBanner visible />);

    rerender(<ReceivingBanner visible={false} />);
    expect(screen.getByRole('status').className).toContain('is-exiting');

    act(() => {
      vi.advanceTimersByTime(160);
    });
    expect(screen.queryByRole('status')).toBeNull();
  });
});
