import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { NewsletterSignup } from '../src/components/newsletter-signup';

const mocks = vi.hoisted(() => ({ mutate: vi.fn(), callbacks: {} as Record<string, (value: any) => void> }));
vi.mock('@workspace/api-client-react', () => ({
  useCreateNewsletterSubscription: (options: { mutation: Record<string, (value: any) => void> }) => {
    mocks.callbacks = options.mutation;
    return { mutate: mocks.mutate, isPending: false };
  },
}));

beforeEach(() => {
  mocks.mutate.mockReset();
  mocks.callbacks = {};
});

test('newsletter signup requires explicit consent and submits a normalized email', () => {
  render(<NewsletterSignup />);
  expect(screen.getByText('Subscribe to receive the latest airdrop updates, new project announcements, important alerts, and platform news directly in your inbox.')).toBeInTheDocument();
  fireEvent.change(screen.getByTestId('input-newsletter-email'), { target: { value: '  Person@Example.com ' } });
  fireEvent.click(screen.getByTestId('checkbox-newsletter-consent'));
  fireEvent.click(screen.getByTestId('button-newsletter-subscribe'));
  expect(mocks.mutate).toHaveBeenCalledWith({ data: { email: 'person@example.com', consent: true } });
});

test('newsletter form reports confirmation instructions after the API accepts a request', () => {
  render(<NewsletterSignup />);
  fireEvent.change(screen.getByTestId('input-newsletter-email'), { target: { value: 'person@example.com' } });
  fireEvent.click(screen.getByTestId('checkbox-newsletter-consent'));
  fireEvent.click(screen.getByTestId('button-newsletter-subscribe'));
  act(() => mocks.callbacks.onSuccess?.({ message: 'Check your inbox to confirm this subscription.' }));
  expect(screen.getByRole('status')).toHaveTextContent('Check your inbox to confirm this subscription.');
});
