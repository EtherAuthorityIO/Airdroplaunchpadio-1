import { beforeEach, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AdminCalendarPanel from '../src/components/admin-calendar-panel';

const mocks = vi.hoisted(() => ({ list: vi.fn(), networks: vi.fn(), update: vi.fn(), remove: vi.fn() }));
vi.mock('@workspace/api-client-react', () => ({
  useListAdminCalendarCampaigns: mocks.list,
  useGetBlockchainNetworks: mocks.networks,
  useUpdateAdminCalendarCampaign: () => ({ mutateAsync: mocks.update }),
  useRemoveAdminCalendarCampaign: () => ({ mutateAsync: mocks.remove }),
  getListAdminCalendarCampaignsQueryKey: (p?: unknown) => ['/api/admin/calendar/campaigns', ...(p ? [p] : [])],
  getGetBlockchainNetworksQueryKey: () => ['/api/blockchain/networks'],
  getListCalendarEventsQueryKey: () => ['/api/calendar/events'],
  getListCalendarProjectsQueryKey: () => ['/api/calendar/projects'],
  getListDiscoveryCampaignsQueryKey: () => ['/api/discovery'],
  getListPublicProjectsQueryKey: () => ['/api/projects'],
  getGetPublicProjectDetailQueryKey: (id: string) => [`/api/projects/${id}`],
  getListAdminProjectsQueryKey: () => ['/api/admin/projects'],
  getListAdminProjectCampaignsQueryKey: () => ['/api/admin/campaigns'],
}));

const item = (extra: Record<string, unknown> = {}) => ({
  campaignId: 'c1', projectId: 'p1', projectName: 'Orbit', campaignName: 'Season 1', companyName: 'Orbit Labs', website: 'https://orbit.example',
  shortDescription: 'Testnet points', startsAt: '2025-03-01T00:00:00.000Z', endsAt: '2025-04-01T00:00:00.000Z', network: 'Ethereum', airdropType: 'testnet',
  statusOverride: null, claimStatus: 'not_started', claimUrl: null, calendarEnabled: true, status: 'running', updatedAt: '2025-03-01T00:00:00.000Z', ...extra,
});
const setup = (data: unknown) => {
  mocks.list.mockReturnValue({ data: { items: [data], total: 1, offset: 0, limit: 50 }, isLoading: false, isError: false, isFetching: false, refetch: vi.fn() });
  const client = new QueryClient();
  const spy = vi.spyOn(client, 'invalidateQueries');
  render(<QueryClientProvider client={client}><AdminCalendarPanel /></QueryClientProvider>);
  return spy;
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.networks.mockReturnValue({ data: { items: [{ id: 'eth', name: 'Ethereum' }] }, isLoading: false });
  mocks.update.mockResolvedValue(item());
  mocks.remove.mockResolvedValue(undefined);
});

test('deactivate sends the full generated input with inactive override and invalidates', async () => {
  const spy = setup(item());
  fireEvent.click(screen.getByTestId('button-toggle-active-c1'));
  await waitFor(() => expect(mocks.update).toHaveBeenCalled());
  expect(mocks.update.mock.calls[0][0]).toEqual({ campaignId: 'c1', data: {
    projectName: 'Orbit', campaignName: 'Season 1', website: 'https://orbit.example', shortDescription: 'Testnet points',
    startsAt: '2025-03-01T00:00:00.000Z', endsAt: '2025-04-01T00:00:00.000Z', network: 'Ethereum', airdropType: 'testnet',
    statusOverride: 'inactive', claimStatus: 'not_started', claimUrl: null, calendarEnabled: true,
  } });
  await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: ['/api/projects/p1'] }));
  expect(spy).toHaveBeenCalledWith({ queryKey: ['/api/calendar/events'] });
});

test('removal requires confirmation explaining preservation', async () => {
  setup(item());
  fireEvent.click(screen.getByTestId('button-remove-calendar-c1'));
  expect(screen.getByTestId('confirm-remove-c1')).toHaveTextContent('financial history are preserved');
  fireEvent.click(screen.getByTestId('button-confirm-remove-c1'));
  await waitFor(() => expect(mocks.remove).toHaveBeenCalledWith({ campaignId: 'c1' }));
  expect(await screen.findByTestId('text-calendar-admin-status')).toHaveTextContent('preserved');
});

test('restore enrolls with calendarEnabled true; missing type opens editor', async () => {
  setup(item({ calendarEnabled: false }));
  fireEvent.click(screen.getByTestId('button-enroll-calendar-c1'));
  await waitFor(() => expect(mocks.update.mock.calls[0][0].data.calendarEnabled).toBe(true));
});

test('legacy record without type requires selection before save, editor saves and shows errors with copy', async () => {
  mocks.update.mockRejectedValueOnce(new Error('400 claimUrl required'));
  setup(item({ airdropType: null, calendarEnabled: false }));
  fireEvent.click(screen.getByTestId('button-enroll-calendar-c1'));
  expect(mocks.update).not.toHaveBeenCalled();
  expect(screen.getByTestId('form-calendar-c1')).toBeInTheDocument();
  fireEvent.click(screen.getByTestId('button-cal-save'));
  expect(screen.getByTestId('list-cal-validation')).toHaveTextContent('airdrop type');
  fireEvent.change(screen.getByTestId('select-cal-type'), { target: { value: 'mainnet' } });
  fireEvent.change(screen.getByTestId('select-cal-status'), { target: { value: 'complete' } });
  fireEvent.click(screen.getByTestId('button-cal-save'));
  await waitFor(() => expect(mocks.update).toHaveBeenCalled());
  expect(mocks.update.mock.calls[0][0].data).toMatchObject({ airdropType: 'mainnet', statusOverride: 'complete', startsAt: '2025-03-01T00:00:00.000Z' });
  expect(await screen.findByTestId('alert-calendar-admin-error')).toHaveTextContent('400 claimUrl required');
  expect(screen.getByTestId('button-copy-calendar-admin-error')).toBeInTheDocument();
});
