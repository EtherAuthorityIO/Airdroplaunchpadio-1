import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import DeferredAirdropCalendar from '../src/components/deferred-airdrop-calendar';

const mocks = vi.hoisted(() => ({ calendar: vi.fn() }));

vi.mock('../src/components/airdrop-calendar', () => ({
  default: (props: { id: string; active?: boolean }) => {
    mocks.calendar(props);
    return <div data-testid="calendar-loaded">Loaded {props.id}</div>;
  },
}));

beforeEach(() => mocks.calendar.mockClear());

test('calendar content and its data component stay unloaded until requested', async () => {
  render(<DeferredAirdropCalendar id="home-calendar" />);
  expect(screen.getByRole('heading', { name: 'Airdrop Calendar' })).toBeInTheDocument();
  expect(mocks.calendar).not.toHaveBeenCalled();
  expect(screen.queryByTestId('calendar-loaded')).not.toBeInTheDocument();

  fireEvent.click(screen.getByTestId('button-toggle-calendar-home-calendar'));
  expect(await screen.findByTestId('calendar-loaded')).toHaveTextContent('home-calendar-content');
  expect(mocks.calendar).toHaveBeenCalledTimes(1);
});

test('calendar page can open the calendar immediately when defaultOpen is set', async () => {
  render(<DeferredAirdropCalendar id="calendar-page" defaultOpen />);
  expect(await screen.findByTestId('calendar-loaded')).toHaveTextContent('calendar-page-content');
  expect(mocks.calendar).toHaveBeenCalledTimes(1);
});
