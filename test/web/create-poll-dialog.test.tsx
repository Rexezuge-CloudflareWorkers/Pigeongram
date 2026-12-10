import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CreatePollDialog } from '../../apps/web/src/components/CreatePollDialog';
import type { PollDraft } from '../../apps/web/src/types';

/**
The poll dialog: the form's own validation mirrors the bridge's, a quiz
marks its correct answer, and a refusal keeps the typed form (and the
caller's idempotency key) for the retry.
*/

afterEach(cleanup);

function renderDialog(onConfirm: (draft: PollDraft) => Promise<void>) {
  const onClose = vi.fn();
  render(<CreatePollDialog randomId="4242" onClose={onClose} onConfirm={onConfirm} returnFocus={() => {}} />);
  return { onClose };
}

function fill(question: string, answers: string[]): void {
  fireEvent.change(screen.getByLabelText(/Question/), { target: { value: question } });
  const inputs = screen.getAllByPlaceholderText('Answer');
  answers.forEach((answer, index) => {
    fireEvent.change(inputs[index]!, { target: { value: answer } });
  });
}

function createButton(): HTMLElement {
  return screen.getByRole('button', { name: 'Create Poll' });
}

describe('CreatePollDialog', () => {
  it('stays un-creatable until the question and two distinct answers exist', () => {
    renderDialog(async () => {});
    expect(createButton()).toHaveProperty('disabled', true);

    fill('Tea or coffee?', ['', 'Coffee']);
    expect(createButton()).toHaveProperty('disabled', true);

    fill('Tea or coffee?', ['Tea', 'Tea']);
    expect(createButton()).toHaveProperty('disabled', true);

    fill('Tea or coffee?', ['Tea', 'Coffee']);
    expect(createButton()).toHaveProperty('disabled', false);
  });

  it('adds and removes answers between two and ten', () => {
    renderDialog(async () => {});

    fireEvent.click(screen.getByRole('button', { name: /Add Option/ }));
    expect(screen.getAllByPlaceholderText('Answer')).toHaveLength(3);

    const remove = screen.getAllByRole('button', { name: 'Remove option' });
    fireEvent.click(remove[2]!);
    expect(screen.getAllByPlaceholderText('Answer')).toHaveLength(2);
    // Two is the floor: neither remaining remove takes a press.
    for (const button of screen.getAllByRole('button', { name: 'Remove option' })) {
      expect(button).toHaveProperty('disabled', true);
    }
  });

  it('creates a plain poll with the trimmed form and the caller random id, then closes', async () => {
    const onConfirm = vi.fn(async () => {});
    const { onClose } = renderDialog(onConfirm);

    fill('  Tea or coffee? ', [' Tea ', 'Coffee']);
    fireEvent.click(createButton());

    await waitFor(() =>
      expect(onConfirm).toHaveBeenCalledWith({
        question: 'Tea or coffee?',
        answers: ['Tea', 'Coffee'],
        multiple: false,
        randomId: '4242',
      }),
    );
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('creates a quiz with the marked correct answer and solution, multiple forced off', async () => {
    const onConfirm = vi.fn(async () => {});
    renderDialog(onConfirm);

    fill('Capital of France?', ['London', 'Paris']);
    fireEvent.click(screen.getByRole('switch', { name: 'Quiz' }));

    expect(screen.getByRole('switch', { name: 'Allow Multiple Answers' })).toHaveProperty('disabled', true);
    const radios = screen.getAllByRole('radio', { name: 'Correct answer' });
    expect(radios).toHaveLength(2);
    fireEvent.click(radios[1]!);
    fireEvent.change(screen.getByLabelText(/Solution/), { target: { value: 'Paris, obviously.' } });

    fireEvent.click(createButton());

    await waitFor(() =>
      expect(onConfirm).toHaveBeenCalledWith({
        question: 'Capital of France?',
        answers: ['London', 'Paris'],
        quiz: true,
        correctIndex: 1,
        solution: 'Paris, obviously.',
        randomId: '4242',
      }),
    );
  });

  it('keeps the form and the random id after a refusal, and retries with the same key', async () => {
    const onConfirm = vi.fn(async () => {
      throw new Error('MEDIA_INVALID');
    });
    const { onClose } = renderDialog(onConfirm);

    fill('Tea or coffee?', ['Tea', 'Coffee']);
    fireEvent.click(createButton());

    await waitFor(() => expect(screen.getByText('MEDIA_INVALID')).not.toBeNull());
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/Question/)).toHaveProperty('value', 'Tea or coffee?');
    expect(createButton()).toHaveProperty('disabled', false);

    fireEvent.click(createButton());
    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(2));
    expect(onConfirm).toHaveBeenLastCalledWith(expect.objectContaining({ randomId: '4242' }));
  });
});
