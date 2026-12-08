import { act, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { LiveCountdown } from '../src/components/live-countdown';

beforeEach(() => {
  vi.useRealTimers();
});

test('shows four boxed time units and recalculates from the configured end timestamp', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-08T00:00:00.000Z'));
  const { unmount } = render(<LiveCountdown endsAt="2026-12-19T23:59:59.000Z" testId="timer-campaign" />);

  expect(screen.getByTestId('timer-campaign-days')).toHaveTextContent('11');
  expect(screen.getByTestId('timer-campaign-hours')).toHaveTextContent('23');
  expect(screen.getByTestId('timer-campaign-minutes')).toHaveTextContent('59');
  expect(screen.getByTestId('timer-campaign-seconds')).toHaveTextContent('59');

  act(() => { vi.advanceTimersByTime(1000); });
  expect(screen.getByTestId('timer-campaign-seconds')).toHaveTextContent('58');
  expect(screen.getByTestId('timer-campaign')).toHaveAttribute('aria-label', expect.stringContaining('Ends in'));

  unmount();
  expect(vi.getTimerCount()).toBe(0);
});

test('uses the end of a UTC date-only value and replaces an elapsed timer with Ended', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-19T23:59:58.000Z'));
  render(<LiveCountdown endsAt="2026-12-19" testId="timer-date-only" />);
  expect(screen.getByTestId('timer-date-only-seconds')).toHaveTextContent('02');

  act(() => { vi.advanceTimersByTime(2000); });
  expect(screen.getByRole('status')).toHaveTextContent('Ended');
});

test('does not display a countdown for invalid end dates', () => {
  render(<LiveCountdown endsAt="not-a-date" testId="timer-invalid" />);
  expect(screen.queryByTestId('timer-invalid')).not.toBeInTheDocument();
});
