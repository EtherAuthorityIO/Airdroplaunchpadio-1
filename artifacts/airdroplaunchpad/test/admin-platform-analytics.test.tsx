import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { AdminPlatformAnalytics } from '../src/components/platform-analytics';

const mocks = vi.hoisted(() => ({ admin: vi.fn(), mutateAsync: vi.fn(), invalidate: vi.fn() }));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: mocks.invalidate }) }));
vi.mock('recharts', async () => {
  const actual = await vi.importActual<typeof import('recharts')>('recharts');
  return { ...actual, ResponsiveContainer: ({ children }: { children: React.ReactElement }) => <div>{children}</div> };
});
vi.mock('@workspace/api-client-react', () => ({
  getGetAdminPlatformAnalyticsQueryKey: (p?: unknown) => ['admin-analytics', p],
  getGetPublicPlatformAnalyticsQueryKey: (p?: unknown) => ['analytics', p],
  useGetAdminPlatformAnalytics: mocks.admin,
  useGetPublicPlatformAnalytics: vi.fn(),
  useUpdatePlatformAnalyticsSettings: () => ({ mutateAsync: mocks.mutateAsync, isPending: false }),
}));

const zero = { visitors: 0, newVisitors: 0, returningVisitors: 0, newUsers: 0, activeUsers: 0, taskCompletions: 0, claimActivities: 0, verifiedClaims: 0, userActivity: 0 };
const make = (over: object = {}) => ({
  from: '2026-01-01', to: '2026-01-31', interval: 'day', timezone: 'UTC', generatedAt: '2026-03-07T10:15:00.000Z',
  trackingEnabled: true, trackingStartedAt: '2026-03-05T08:00:00.000Z',
  summary: { ...zero, visitors: 0, newUsers: 12 }, totals: { visitors: 57, registeredUsers: 312, taskCompletions: 1408, claimActivities: 77, verifiedClaims: 19 },
  campaigns: { total: 14, upcoming: 3, running: 7, inactive: 1, completed: 3, claimLive: 2 },
  points: [{ date: '2026-01-10', counts: { ...zero, newUsers: 12 } }], definitions: [], ...over,
});

beforeEach(() => {
  mocks.admin.mockReset(); mocks.mutateAsync.mockReset(); mocks.invalidate.mockReset();
  mocks.admin.mockReturnValue({ data: make(), isLoading: false, isError: false, refetch: vi.fn() });
});

test('custom dates validate and apply with interval', () => {
  render(<AdminPlatformAnalytics />);
  expect(mocks.admin).toHaveBeenLastCalledWith({ days: 30, interval: 'day' }, expect.anything());
  fireEvent.change(screen.getByTestId('select-analytics-interval'), { target: { value: 'week' } });
  expect(mocks.admin).toHaveBeenLastCalledWith({ days: 30, interval: 'week' }, expect.anything());
  fireEvent.click(screen.getByTestId('button-range-mode-custom'));
  fireEvent.change(screen.getByTestId('input-analytics-from'), { target: { value: '2026-02-10' } });
  fireEvent.change(screen.getByTestId('input-analytics-to'), { target: { value: '2026-02-01' } });
  fireEvent.click(screen.getByTestId('button-apply-analytics-range'));
  expect(screen.getByTestId('text-analytics-range-error')).toHaveTextContent('on or before');
  fireEvent.change(screen.getByTestId('input-analytics-from'), { target: { value: '2024-01-01' } });
  fireEvent.click(screen.getByTestId('button-apply-analytics-range'));
  expect(screen.getByTestId('text-analytics-range-error')).toHaveTextContent('366');
  fireEvent.change(screen.getByTestId('input-analytics-from'), { target: { value: '2026-01-01' } });
  fireEvent.click(screen.getByTestId('button-apply-analytics-range'));
  expect(mocks.admin).toHaveBeenLastCalledWith({ from: '2026-01-01', to: '2026-02-01', interval: 'week' }, expect.anything());
});

test('ranges before tracking start show visitors as not measured, other records measured', () => {
  render(<AdminPlatformAnalytics />);
  expect(screen.getByTestId('admin-summary-unique-visitors')).toHaveTextContent('Not measured');
  expect(screen.getByTestId('metric-new-visitors')).toHaveTextContent('Not measured');
  expect(screen.getByTestId('admin-summary-new-users')).toHaveTextContent('12');
  expect(screen.getByTestId('text-visitor-not-measured')).toBeInTheDocument();
});

test('tracking toggle sends the opposite state', async () => {
  mocks.mutateAsync.mockResolvedValue({ enabled: false });
  render(<AdminPlatformAnalytics />);
  fireEvent.click(screen.getByTestId('button-toggle-visitor-tracking'));
  await waitFor(() => expect(mocks.mutateAsync).toHaveBeenCalledWith({ data: { enabled: false } }));
  await waitFor(() => expect(screen.getByTestId('status-tracking-toggle')).toHaveTextContent('paused'));
});

test('server coverage: paused day plots unmeasured, partial is flagged, none summary', () => {
  mocks.admin.mockReturnValue({ data: make({
    from: '2026-03-06', to: '2026-03-09', trafficCoverage: 'partial', summary: { ...zero, visitors: 9 },
    points: [
      { date: '2026-03-07', trafficMeasured: false, counts: { ...zero, taskCompletions: 4 } },
      { date: '2026-03-08', trafficMeasured: true, trafficPartial: true, counts: { ...zero, visitors: 9 } },
    ],
  }), isLoading: false, isError: false, refetch: vi.fn() });
  render(<AdminPlatformAnalytics />);
  expect(screen.getByTestId('row-analytics-2026-03-07')).toHaveTextContent('Not measured');
  expect(screen.getByTestId('row-analytics-2026-03-07')).toHaveTextContent('4');
  expect(screen.getByTestId('badge-partial-2026-03-08')).toBeInTheDocument();
  expect(screen.getByTestId('text-visitor-partial-points')).toBeInTheDocument();
  expect(screen.getByTestId('metric-daily-visitors')).toHaveTextContent('9');
  expect(screen.getByTestId('admin-summary-unique-visitors')).toHaveTextContent('9');
});

test('server trafficCoverage none overrides dates', () => {
  mocks.admin.mockReturnValue({ data: make({ from: '2026-03-06', to: '2026-03-09', trafficCoverage: 'none', points: [{ date: '2026-03-08', trafficMeasured: false, counts: { ...zero, newUsers: 3 } }] }), isLoading: false, isError: false, refetch: vi.fn() });
  render(<AdminPlatformAnalytics />);
  expect(screen.getByTestId('admin-summary-unique-visitors')).toHaveTextContent('Not measured');
  expect(screen.getByTestId('metric-daily-visitors')).toHaveTextContent('Not measured');
  expect(screen.getByTestId('text-visitor-not-measured')).toBeInTheDocument();
});
