import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BlockUserDialog } from '../../apps/web/src/components/BlockUserDialog';

/**
The block confirmation: it names the peer, blocks on confirm and closes on
cancel without asking the bridge for anything.
*/

afterEach(cleanup);

describe('BlockUserDialog', () => {
  it('confirms the block and closes on cancel', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <BlockUserDialog
        target={{ chatId: 2, title: 'Bob' }}
        busy={false}
        onConfirm={onConfirm}
        onCancel={onCancel}
        returnFocus={() => {}}
      />,
    );

    expect(screen.getByRole('dialog', { name: 'Block This User?' })).toBeDefined();
    expect(screen.getByText(/Will No Longer Be Able To Message You/)).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Block User' }));
    expect(onConfirm).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it('renders nothing without a target', async () => {
    render(<BlockUserDialog target={null} busy={false} onConfirm={() => {}} onCancel={() => {}} returnFocus={() => {}} />);

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});
