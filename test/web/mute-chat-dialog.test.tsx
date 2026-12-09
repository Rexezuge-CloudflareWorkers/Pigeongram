import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MuteChatDialog } from '../../apps/web/src/components/MuteChatDialog';

afterEach(cleanup);

function renderDialog(onConfirm: (muteUntil: number | null) => void, onCancel: () => void = () => {}): void {
  render(
    <MuteChatDialog target={{ chatId: 2, title: 'Bob' }} busy={false} onConfirm={onConfirm} onCancel={onCancel} returnFocus={() => {}} />,
  );
}

describe('MuteChatDialog', () => {
  it('mutes forever when no duration is chosen', () => {
    const onConfirm = vi.fn();
    renderDialog(onConfirm);

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Notifications From Bob Will Be Silenced For The Selected Period.')).toBeDefined();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mute' }));

    expect(onConfirm).toHaveBeenCalledWith(null);
  });

  it('hands back the absolute expiry of the chosen duration', () => {
    const onConfirm = vi.fn();
    renderDialog(onConfirm);

    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByLabelText('8 Hours'));
    const before = Math.floor(Date.now() / 1000);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mute' }));

    const muteUntil = onConfirm.mock.calls[0]?.[0] as number;
    expect(muteUntil).toBeGreaterThanOrEqual(before + 28_800);
    expect(muteUntil).toBeLessThanOrEqual(before + 28_801);
  });

  it('cancels without confirming', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    renderDialog(onConfirm, onCancel);

    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));

    expect(onCancel).toHaveBeenCalledOnce();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
