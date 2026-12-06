import { beforeEach, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import AirdropCalendar from '../src/components/airdrop-calendar';
import { isYmd, isSafeHttps } from '../src/lib/calendar-utils';

const mocks = vi.hoisted(() => ({ events: vi.fn(), projects: vi.fn(), networks: vi.fn() }));

vi.mock('@workspace/api-client-react', () => ({
  useListCalendarEvents: mocks.events,
  useListCalendarProjects: mocks.projects,
  useGetBlockchainNetworks: mocks.networks,
  getListCalendarEventsQueryKey: (p?: unknown) => ['/api/calendar/events', p],
  getListCalendarProjectsQueryKey: (p?: unknown) => ['/api/calendar/projects', p],
  getGetBlockchainNetworksQueryKey: () => ['/api/blockchain/networks'],
}));

const now = new Date('2025-03-10T12:00:00Z');
const ev = (i: number, date = '2025-03-12', kind: 'starting' | 'ending' = 'starting') => ({
  campaignId: `c${i}`, projectId: `p${i}`, projectName: `Project ${i}`, campaignName: `Drop ${i}`,
  startsAt: '2025-03-12T00:00:00Z', endsAt: '2025-04-02T00:00:00Z', status: 'running', claimStatus: 'not_started', date, kind,
});
const row = (i: number, extra: Record<string, unknown> = {}) => ({
  campaignId: `r${i}`, projectId: `p${i}`, projectName: `Row ${i}`, campaignName: `Drop ${i}`, companyName: null, website: 'https://example.org',
  shortDescription: 'Short info', startsAt: '2025-03-01T00:00:00Z', endsAt: '2025-03-30T00:00:00Z', network: 'Ethereum', airdropType: 'mainnet',
  statusOverride: null, claimStatus: 'not_started', claimUrl: null, calendarEnabled: true, status: 'running', updatedAt: '2025-03-01T00:00:00Z', ...extra,
});
const ok = (data: unknown) => ({ data, isLoading: false, isError: false, isFetching: false, refetch: vi.fn() });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.networks.mockReturnValue(ok({ items: [{ id: 'eth', name: 'Ethereum' }] }));
  mocks.events.mockReturnValue(ok({ timezone: 'UTC', items: [ev(1), ev(2), ev(3), ev(4), ev(5, '2025-03-12', 'ending')] }));
  mocks.projects.mockImplementation((p: { status: string; offset: number }) => ok({
    items: p.status === 'running' ? Array.from({ length: 20 }, (_, i) => row(p.offset + i)) : [],
    total: p.status === 'running' ? 45 : 0, offset: p.offset, limit: 20,
  }));
});

const lastEventParams = () => mocks.events.mock.calls.at(-1)![0];

test('calendar dates reject rollover days and external links reject embedded credentials', () => {
  expect(isYmd('2025-02-29')).toBe(false);
  expect(isYmd('2025-04-31')).toBe(false);
  expect(isYmd('2024-02-29')).toBe(true);
  expect(isSafeHttps('https://user:secret@example.org/claim')).toBe(false);
  expect(isSafeHttps('https://example.org/claim')).toBe(true);
});

test('a network filter failure has readable details and a retry', () => {
  const refetch = vi.fn();
  mocks.networks.mockReturnValue({ isError: true, isLoading: false, error: new Error('Networks temporarily unavailable'), refetch });
  render(<AirdropCalendar now={now} />);
  expect(screen.getByText('Blockchain filters could not load.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /retry/i }));
  expect(refetch).toHaveBeenCalledOnce();
});

test('navigates months and switches 1/3/4 month and custom ranges', () => {
  render(<AirdropCalendar now={now} />);
  expect(lastEventParams()).toMatchObject({ from: '2025-03-01', to: '2025-03-31', dateField: 'overlap' });
  fireEvent.click(screen.getByTestId('button-calendar-next'));
  expect(lastEventParams()).toMatchObject({ from: '2025-04-01', to: '2025-04-30' });
  fireEvent.click(screen.getByTestId('button-calendar-prev'));
  fireEvent.click(screen.getByTestId('button-calendar-prev'));
  expect(lastEventParams()).toMatchObject({ from: '2025-02-01', to: '2025-02-28' });
  fireEvent.click(screen.getByTestId('button-calendar-today'));
  fireEvent.click(screen.getByTestId('button-span-3'));
  expect(lastEventParams()).toMatchObject({ from: '2025-03-01', to: '2025-05-31' });
  expect(screen.getByTestId('grid-month-2025-05')).toBeInTheDocument();
  fireEvent.click(screen.getByTestId('button-span-4'));
  expect(lastEventParams()).toMatchObject({ to: '2025-06-30' });
  fireEvent.change(screen.getByTestId('input-calendar-month'), { target: { value: '2026-01' } });
  expect(lastEventParams()).toMatchObject({ from: '2026-01-01', to: '2026-04-30' });
  fireEvent.click(screen.getByTestId('button-span-custom'));
  fireEvent.change(screen.getByTestId('input-custom-from'), { target: { value: '2025-01-01' } });
  fireEvent.change(screen.getByTestId('input-custom-to'), { target: { value: '2026-03-01' } });
  fireEvent.click(screen.getByTestId('button-apply-custom'));
  expect(screen.getByTestId('text-custom-error')).toHaveTextContent('366');
  fireEvent.change(screen.getByTestId('input-custom-to'), { target: { value: '2025-02-10' } });
  fireEvent.click(screen.getByTestId('button-apply-custom'));
  expect(lastEventParams()).toMatchObject({ from: '2025-01-01', to: '2025-02-10' });
});

test('shows three chips plus overflow dialog and tap info', () => {
  render(<AirdropCalendar now={now} />);
  const cell = screen.getByTestId('cell-2025-03-12');
  expect(within(cell).getAllByRole('link').length).toBe(3);
  fireEvent.click(within(cell).getByTestId('button-more-2025-03-12'));
  const dialog = screen.getByTestId('dialog-day-events');
  expect(within(dialog).getByTestId('link-day-event-c5-ending')).toHaveAttribute('href', '/project/p5');
  fireEvent.click(screen.getByTestId('button-close-day-events'));
  expect(screen.queryByTestId('dialog-day-events')).toBeNull();
  fireEvent.click(screen.getByTestId('button-event-info-c1-starting-2025-03-12'));
  const info = screen.getByTestId('panel-event-info-c1-starting-2025-03-12');
  expect(within(info).getByText('Running')).toBeInTheDocument();
  expect(within(info).getByText('Claim Not Started')).toBeInTheDocument();
});

test('filters apply to events and rows; status filter renders only that group; date selection filters rows', () => {
  render(<AirdropCalendar now={now} />);
  expect(screen.getByTestId('group-upcoming')).toBeInTheDocument();
  fireEvent.change(screen.getByTestId('select-calendar-status'), { target: { value: 'complete' } });
  fireEvent.change(screen.getByTestId('select-calendar-claim'), { target: { value: 'live' } });
  fireEvent.change(screen.getByTestId('select-calendar-type'), { target: { value: 'testnet' } });
  fireEvent.change(screen.getByTestId('select-calendar-network'), { target: { value: 'Ethereum' } });
  fireEvent.change(screen.getByTestId('select-calendar-datefield'), { target: { value: 'ending' } });
  const expected = { status: 'complete', claimStatus: 'live', airdropType: 'testnet', network: 'Ethereum', dateField: 'ending' };
  expect(lastEventParams()).toMatchObject(expected);
  expect(screen.queryByTestId('group-upcoming')).toBeNull();
  expect(screen.getByTestId('heading-group-complete')).toHaveTextContent('Completed Airdrop');
  expect(mocks.projects).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('button-toggle-group-complete'));
  expect(mocks.projects.mock.calls.at(-1)![0]).toMatchObject(expected);
  fireEvent.click(screen.getByTestId('button-select-date-2025-03-12'));
  expect(mocks.projects.mock.calls.at(-1)![0]).toMatchObject({ from: '2025-03-12', to: '2025-03-12' });
});

test('status rows load only when opened, then paginate and offer Claim Now only for live https claims', () => {
  mocks.projects.mockImplementation((p: { status: string; offset: number }) => ok({
    items: p.status === 'running' ? Array.from({ length: 20 }, (_, i) => row(p.offset + i, i === 0 ? { claimStatus: 'live', claimUrl: 'https://claim.example.org' } : i === 1 ? { claimStatus: 'live', claimUrl: null } : {})) : [],
    total: p.status === 'running' ? 45 : 0, offset: p.offset, limit: 20,
  }));
  render(<AirdropCalendar now={now} />);
  expect(mocks.projects).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('button-toggle-group-running'));
  const group = screen.getByTestId('group-running');
  expect(within(group).getByTestId('link-row-claim-r0')).toHaveAttribute('href', 'https://claim.example.org');
  expect(within(group).queryByTestId('link-row-claim-r1')).toBeNull();
  expect(screen.getByTestId('text-group-count-running')).toHaveTextContent('20 of 45');
  fireEvent.click(screen.getByTestId('button-show-more-running'));
  expect(mocks.projects.mock.calls.some(([p]) => p.offset === 20 && p.limit === 20 && p.status === 'running')).toBe(true);
  expect(screen.getByTestId('text-group-count-running')).toHaveTextContent('40 of 45');
  fireEvent.click(screen.getByTestId('button-show-less-running'));
  expect(screen.getByTestId('text-group-count-running')).toHaveTextContent('20 of 45');
  fireEvent.click(screen.getByTestId('button-toggle-group-upcoming'));
  expect(screen.getByTestId('empty-group-upcoming')).toBeInTheDocument();
});

test('shows error with retry', () => {
  const refetch = vi.fn();
  mocks.events.mockReturnValue({ data: undefined, isLoading: false, isError: true, isFetching: false, error: new Error('boom'), refetch });
  render(<AirdropCalendar now={now} />);
  expect(screen.getByText('Calendar events could not load.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Retry/ }));
  expect(refetch).toHaveBeenCalled();
});
