import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import CampaignDashboard from '../src/components/campaign-dashboard';

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  queryKey: vi.fn(() => ['/api/projects']),
  refetch: vi.fn(),
}));

vi.mock('@workspace/api-client-react', () => ({
  useListPublicProjects: mocks.list,
  getListPublicProjectsQueryKey: mocks.queryKey,
}));

const campaign = (id: string, startsAt: string, endsAt: string) => ({
  id,
  name: `Campaign ${id}`,
  description: 'Complete the approved campaign requirements to earn rewards.',
  startsAt,
  endsAt,
  network: id === 'upcoming' ? 'Polygon' : 'Ethereum',
  tokenSymbol: 'ALC',
  tasks: [{ type: 'other', name: 'Follow project', instructions: 'Follow the official account.', url: null, rewardAmount: '12', required: true }],
  referralRewardDetails: 'Earn 2 ALC for each qualified referral.',
  tokenDistributionDetails: 'Rewards are distributed within 30 days.',
  gasPayer: 'project_owner',
});

const projects = {
  items: [{
    id: 'project-1',
    name: 'Example Project',
    description: 'A verified project.',
    logoPath: null,
    bannerPath: null,
    tokenName: 'Airdrop Launchpad Credit',
    tokenSymbol: 'ALC',
    tokenDetails: 'Utility token details.',
    tokenContractAddress: '0x1234',
    network: 'Ethereum',
    smartContractDetails: 'Verified contract.',
    website: 'https://example.test',
    socialLinks: {},
    additionalInformation: '',
    campaigns: [
      campaign('active', '2030-01-10T00:00:00.000Z', '2030-01-20T00:00:00.000Z'),
      campaign('upcoming', '2030-01-16T00:00:00.000Z', '2030-01-25T00:00:00.000Z'),
      campaign('completed', '2030-01-01T00:00:00.000Z', '2030-01-14T00:00:00.000Z'),
    ],
  }],
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
  mocks.list.mockReturnValue({
    data: projects,
    isLoading: false,
    isError: false,
    refetch: mocks.refetch,
  });
});

test('loads approved public campaigns with regular refresh and separates each time window', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2030-01-15T00:00:00.000Z'));
  render(<CampaignDashboard />);

  expect(mocks.list).toHaveBeenCalledWith({
    query: { queryKey: ['/api/projects'], refetchInterval: 30000 },
  });
  expect(screen.getByTestId('card-campaign-active')).toBeVisible();
  expect(screen.getByTestId('countdown-campaign-active')).toBeVisible();
  expect(screen.getByRole('tab', { name: /upcoming/i })).toHaveTextContent('1');
  expect(screen.getByRole('tab', { name: /completed/i })).toHaveTextContent('1');

  fireEvent.click(screen.getByTestId('tab-campaign-upcoming'));
  expect(screen.getByTestId('card-campaign-upcoming')).toBeVisible();
  expect(screen.getByTestId('countdown-campaign-upcoming')).toHaveAttribute('aria-label', expect.stringContaining('Starts in'));

  fireEvent.click(screen.getByTestId('tab-campaign-completed'));
  expect(screen.getByTestId('card-campaign-completed')).toBeVisible();
  expect(screen.queryByTestId('countdown-campaign-completed')).not.toBeInTheDocument();
});

test('the campaign countdown disappears after its end time and details show configured rewards', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2030-01-19T23:59:58.000Z'));
  const { rerender } = render(<CampaignDashboard />);

  expect(screen.getByTestId('countdown-campaign-active')).toBeVisible();
  act(() => { vi.advanceTimersByTime(2000); });
  expect(screen.getByTestId('tab-campaign-completed')).toHaveTextContent('2');
  fireEvent.click(screen.getByTestId('tab-campaign-completed'));
  expect(screen.getByTestId('card-campaign-active')).toBeVisible();
  expect(screen.queryByTestId('countdown-campaign-active')).not.toBeInTheDocument();
  expect(screen.getByTestId('button-view-campaign-active')).toHaveAttribute('href', '/panel/user/campaign/active');

  rerender(<CampaignDashboard campaignId="active" />);
  expect(screen.getByTestId('page-campaign-detail-active')).toBeVisible();
  expect(screen.getByTestId('task-campaign-active-0')).toHaveTextContent('12 ALC');
  expect(screen.getByTestId('referral-details-active')).toHaveTextContent('2 ALC');
  expect(screen.getByTestId('distribution-details-active')).toHaveTextContent('within 30 days');
  expect(screen.queryByTestId('countdown-campaign-active')).not.toBeInTheDocument();
  expect(screen.getByTestId('button-back-campaign-active')).toHaveAttribute('href', '/panel/user');
});

test('an upcoming countdown changes from campaign start to campaign end when it opens', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2030-01-15T23:59:58.000Z'));
  render(<CampaignDashboard />);
  fireEvent.click(screen.getByTestId('tab-campaign-upcoming'));
  expect(screen.getByTestId('countdown-campaign-upcoming')).toHaveAttribute('aria-label', expect.stringContaining('Starts in'));

  act(() => { vi.advanceTimersByTime(2000); });
  fireEvent.click(screen.getByTestId('tab-campaign-active'));
  expect(screen.getByTestId('countdown-campaign-upcoming')).toHaveAttribute('aria-label', expect.stringContaining('Ends in'));
});

test('search and network controls filter campaign listings and clear filters', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2030-01-15T00:00:00.000Z'));
  render(<CampaignDashboard />);
  fireEvent.change(screen.getByTestId('select-campaign-network'), { target: { value: 'Polygon' } });
  fireEvent.click(screen.getByTestId('tab-campaign-upcoming'));
  expect(screen.getByTestId('card-campaign-upcoming')).toBeVisible();
  fireEvent.change(screen.getByTestId('input-search-campaigns'), { target: { value: 'no match' } });
  expect(screen.getByTestId('empty-filtered-campaigns')).toBeVisible();
  fireEvent.click(screen.getByTestId('button-clear-campaign-filters'));
  expect(screen.getByTestId('card-campaign-upcoming')).toBeVisible();
});

test('shows loading and error states with retry', () => {
  mocks.list.mockReturnValueOnce({ data: undefined, isLoading: true, isError: false, refetch: mocks.refetch });
  const { rerender } = render(<CampaignDashboard />);
  expect(screen.getByLabelText('Loading campaigns')).toBeVisible();

  mocks.list.mockReturnValueOnce({ data: undefined, isLoading: false, isError: true, refetch: mocks.refetch });
  rerender(<CampaignDashboard />);
  expect(screen.getByText('Campaign directory unavailable')).toBeVisible();
  fireEvent.click(screen.getByTestId('button-retry-campaigns'));
  expect(mocks.refetch).toHaveBeenCalledOnce();
});
