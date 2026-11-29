import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import QueryErrorNotice from '../src/components/query-error-notice';

test('query errors show safe detail text and a pending retry state', async () => {
  let finishRetry: (() => void) | undefined;
  const onRetry = vi.fn(() => new Promise<void>((resolve) => { finishRetry = resolve; }));
  render(<QueryErrorNotice title="Project data unavailable" error={new Error('Temporary outage')} onRetry={onRetry} />);

  expect(screen.getByRole('alert')).toHaveTextContent('Temporary outage');
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(screen.getByRole('button', { name: 'Retrying…' })).toBeDisabled();
  await act(async () => finishRetry?.());
  expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled();
});

test('query error copy failures leave selectable details and a clear message', async () => {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn().mockRejectedValue(new Error('Permission denied')) },
  });
  render(<QueryErrorNotice title="Request failed" error={new Error('Details to copy')} />);
  fireEvent.click(screen.getByRole('button', { name: 'Copy details' }));
  expect(await screen.findByRole('status')).toHaveTextContent('Copy unavailable. Select the error text');
  expect(screen.getByRole('alert')).toHaveTextContent('Details to copy');
});
