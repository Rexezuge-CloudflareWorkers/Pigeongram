import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ReceivingBanner } from '../../apps/web/src/components/ReceivingBanner';

describe('ReceivingBanner', () => {
  it('announces the fresh read over a restored chat list', () => {
    render(<ReceivingBanner />);

    const status = screen.getByRole('status');
    expect(status.textContent).toContain('Receiving');
    // The spinner is decorative; the status text carries the meaning.
    expect(status.querySelector('[aria-hidden="true"]')).not.toBeNull();
  });
});
