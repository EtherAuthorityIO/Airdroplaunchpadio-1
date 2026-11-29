import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import FormErrorNotice from '../src/components/form-error-notice';

test('validation errors can be copied and report clipboard failures', async () => {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn().mockRejectedValue(new Error('Permission denied')) },
  });
  render(<FormErrorNotice message="Choose a valid campaign end time." />);

  expect(screen.getByRole('alert')).toHaveTextContent('Choose a valid campaign end time.');
  fireEvent.click(screen.getByRole('button', { name: 'Copy details' }));
  expect(await screen.findByRole('status')).toHaveTextContent('Clipboard unavailable');
});
