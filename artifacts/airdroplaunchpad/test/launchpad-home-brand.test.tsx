import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { Router } from 'wouter';
import LaunchpadHome from '../src/pages/launchpad-home';

const mocks = vi.hoisted(() => ({ analytics: vi.fn(), footer: vi.fn(), faqs: vi.fn() }));

vi.mock('@/components/campaign-dashboard', () => ({ default: () => null }));
vi.mock('@/components/community-activity-stream', () => ({ default: () => null }));
vi.mock('@/components/public-footer', () => ({ default: () => null }));
vi.mock('@/components/airdrop-calendar', () => ({ default: () => null }));
vi.mock('@/components/running-news-bar', () => ({ default: () => <div data-testid="running-news-bar" /> }));
vi.mock('@/lib/app-auth', () => ({ useUser: () => ({ user: null }), useAuth: () => ({ signOut: vi.fn() }) }));
vi.mock('recharts', async () => {
  const actual = await vi.importActual<typeof import('recharts')>('recharts');
  return { ...actual, ResponsiveContainer: ({ children }: { children: React.ReactElement }) => <div>{children}</div> };
});
vi.mock('@workspace/api-client-react', () => ({
  getGetDiscoveryConfigQueryKey: () => ['discovery-config'],
  getGetOfficialCampaignQueryKey: () => ['official-campaign'],
  getListDiscoveryCampaignsQueryKey: () => ['discovery-campaigns'],
  getListPublicProjectsQueryKey: () => ['/api/projects'],
  getGetPublicFooterSettingsQueryKey: () => ['footer'],
  getGetPublicPlatformAnalyticsQueryKey: (p?: unknown) => ['analytics', p],
  getListPublicFaqsQueryKey: () => ['public-faqs'],
  useGetPublicFooterSettings: mocks.footer,
  useGetPublicPlatformAnalytics: mocks.analytics,
  useListPublicFaqs: mocks.faqs,
  useGetDiscoveryConfig: () => ({ data: { sections: [] }, isLoading: false, isError: false, refetch: vi.fn() }),
  useGetOfficialCampaign: () => ({ data: { name: 'Airdrop Launchpad', campaign: null }, isLoading: false, isError: false, refetch: vi.fn() }),
  useListDiscoveryCampaigns: () => ({ data: { items: [] }, isLoading: false, isError: false, refetch: vi.fn() }),
  useListPublicProjects: () => ({ data: { items: [] }, isLoading: false, isError: false, refetch: vi.fn() }),
  useListPublicCommunityVotingCampaigns: () => ({ data: { items: [] }, isLoading: false, isError: false, refetch: vi.fn() }),
  useListMyNotifications: () => { throw new Error('public homepage must not load the notification inbox'); },
}));

const zero = { visitors: 0, newVisitors: 0, returningVisitors: 0, newUsers: 0, activeUsers: 0, taskCompletions: 0, claimActivities: 0, verifiedClaims: 0, userActivity: 0 };
const report = {
  from: '2026-03-01', to: '2026-03-07', interval: 'day', timezone: 'UTC', generatedAt: '2026-03-07T10:15:00.000Z',
  trackingEnabled: true, trackingStartedAt: '2026-03-05T08:00:00.000Z',
  summary: { ...zero, visitors: 41, newVisitors: 30, returningVisitors: 11, newUsers: 6, activeUsers: 9, taskCompletions: 23, claimActivities: 4, verifiedClaims: 1, userActivity: 40 },
  totals: { visitors: 57, registeredUsers: 312, taskCompletions: 1408, claimActivities: 77, verifiedClaims: 19 },
  campaigns: { total: 14, upcoming: 3, running: 7, inactive: 1, completed: 3, claimLive: 2 },
  points: [
    { date: '2026-03-04', counts: { ...zero, newUsers: 2, taskCompletions: 5 } },
    { date: '2026-03-07', counts: { ...zero, visitors: 17, taskCompletions: 8, claimActivities: 3, userActivity: 12 } },
  ],
  definitions: ['Visitors are first-party browser IDs.'],
};

beforeEach(() => {
  mocks.analytics.mockReset();
  mocks.footer.mockReset();
  mocks.analytics.mockReturnValue({ data: report, isLoading: false, isError: false, isFetching: false, refetch: vi.fn() });
  mocks.footer.mockReturnValue({ data: { telegramChannelUrl: null, telegramGroupUrl: null }, isLoading: false, isError: false });
  mocks.faqs.mockReturnValue({ data: { items: [] }, isLoading: false, isError: false, refetch: vi.fn() });
});

test('shows Airdrop Launchpad identity, exact hero copy, benefits, CTAs and no bell', () => {
  render(<Router><LaunchpadHome /></Router>);
  expect(screen.getByTestId('link-home-brand')).toHaveTextContent('Airdrop Launchpad');
  expect(screen.queryByText(/Drop\s*Connect/i)).not.toBeInTheDocument();
  expect(screen.queryByText(/Find the drop/)).not.toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Discover Airdrops. Unlock Opportunities. Stay Ahead.');
  expect(screen.getByText('Find promising crypto projects, explore airdrop opportunities, and stay informed at every stage.')).toBeInTheDocument();
  for (const benefit of [
    'Explore project details, official links, networks, and available campaign information in one place.',
    'Stay updated with upcoming, running, inactive, and completed airdrop campaigns.',
    'Find available campaign tasks, participation details, and project-specific opportunities.',
    'Discover community activity, project updates, and platform insights.',
  ]) expect(screen.getByText(benefit)).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Explore More Airdrop Projects' })).toBeInTheDocument();
  expect(screen.getByTestId('link-header-official-campaign')).toHaveAttribute('href', '/#official-campaign-home');
  expect(screen.getByTestId('official-campaign-home')).toHaveAttribute('id', 'official-campaign-home');
  expect(screen.getByTestId('link-hero-explore')).toHaveAttribute('href', '/discover');
  expect(screen.getByTestId('link-hero-explore')).toHaveTextContent('Explore Airdrops');
  expect(screen.getByTestId('link-hero-calendar')).toHaveAttribute('href', '/calendar');
  expect(screen.getByTestId('link-hero-calendar')).toHaveTextContent('View Airdrop Calendar');
  expect(screen.getByTestId('link-register')).toHaveAttribute('href', '/sign-up');
  expect(screen.getByTestId('running-news-bar')).toBeInTheDocument();
  expect(screen.queryByTestId('button-header-notifications')).not.toBeInTheDocument();
  expect(screen.getByTestId('button-hero-telegram-disabled')).toBeDisabled();
  expect(screen.getByTestId('text-hero-telegram-reason')).toHaveTextContent('not configured');
  for (let step = 1; step <= 5; step += 1) expect(screen.getByTestId(`card-step-${step}`)).toBeInTheDocument();
});

test('loads only the lightweight one-day preview initially; detailed analytics load on request', async () => {
  render(<Router><LaunchpadHome /></Router>);
  expect(mocks.analytics).toHaveBeenCalledTimes(1);
  expect(mocks.analytics).toHaveBeenCalledWith({ days: 1 }, expect.objectContaining({
    query: expect.objectContaining({
      queryKey: ['analytics', { days: 1 }],
      staleTime: 30_000,
    }),
  }));
  expect(screen.getByText('New users · today UTC')).toBeInTheDocument();
  expect(screen.getByText('Tasks completed · today UTC')).toBeInTheDocument();
  expect(screen.getByTestId('preview-new-users')).toHaveTextContent('6');
  expect(screen.getByTestId('preview-task-completions')).toHaveTextContent('23');
  expect(screen.getByTestId('preview-running-campaigns')).toHaveTextContent('7');
  expect(screen.queryByTestId('chart-platform-activity')).not.toBeInTheDocument();
  expect(screen.queryByTestId('metric-clusters')).not.toBeInTheDocument();
  expect(screen.queryByTestId('panel-home-analytics')).not.toBeInTheDocument();
  const scrollIntoView = vi.fn();
  HTMLElement.prototype.scrollIntoView = scrollIntoView;
  fireEvent.click(screen.getByTestId('button-toggle-home-analytics'));
  expect(await screen.findByTestId('metric-hero-visitors', {}, { timeout: 5000 })).toHaveTextContent('41');
  expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
  const details = screen.getByTestId('panel-home-analytics');
  expect(screen.getByTestId('home-analytics-details-region')).toContainElement(details);
  expect(details.closest('section[aria-labelledby="home-hero-title"]')).toBeNull();
  expect(screen.getByTestId('metric-clusters')).toHaveClass('sm:grid-cols-2', 'xl:grid-cols-4');
  expect(screen.getByTestId('cluster-visitors').querySelector('.mt-3.grid')).toHaveClass('grid-cols-1', 'sm:grid-cols-2');
  expect(mocks.analytics).toHaveBeenCalledWith({ days: 7 }, expect.anything());
  expect(screen.getByTestId('metric-daily-visitors')).toHaveTextContent('17');
  expect(screen.getByTestId('metric-total-visitors')).toHaveTextContent('57');
  expect(screen.getByTestId('metric-new-users')).toHaveTextContent('6');
  expect(screen.getByTestId('metric-total-tasks')).toHaveTextContent('1,408');
  expect(screen.getByTestId('metric-daily-tasks')).toHaveTextContent('8');
  expect(screen.getByTestId('metric-total-claims')).toHaveTextContent('77');
  expect(screen.getByTestId('metric-claim-live')).toHaveTextContent('2');
  expect(screen.getByTestId('metric-campaigns-running')).toHaveTextContent('7');
  expect(screen.getByText('Total Claim Activities (attempts)')).toBeInTheDocument();
  expect(screen.getAllByText(/attempts, not payments/).length).toBeGreaterThan(0);
  expect(screen.getByText(/Current inventory, not filtered by period/)).toBeInTheDocument();
  expect(screen.getByTestId('text-analytics-updated')).toHaveTextContent('07 Mar 2026, 10:15 UTC');
  expect(screen.getByTestId('text-visitor-partial-coverage')).toBeInTheDocument();
  // Day before tracking start is "Not measured" for visitors in the table, while tasks remain measured.
  expect(screen.getByTestId('row-analytics-2026-03-04')).toHaveTextContent('Not measured');
  expect(screen.getByTestId('row-analytics-2026-03-04')).toHaveTextContent('5');
  fireEvent.click(screen.getByTestId('button-toggle-home-analytics'));
  expect(screen.queryByTestId('panel-home-analytics')).not.toBeInTheDocument();
  fireEvent.click(screen.getByTestId('button-toggle-home-analytics'));
  expect(await screen.findByTestId('panel-home-analytics')).toBeInTheDocument();
});

test('range changes request the matching period after analytics is opened', async () => {
  render(<Router><LaunchpadHome /></Router>);
  expect(mocks.analytics).toHaveBeenCalledTimes(1);
  expect(mocks.analytics).toHaveBeenLastCalledWith({ days: 1 }, expect.anything());
  fireEvent.click(screen.getByTestId('button-toggle-home-analytics'));
  expect(await screen.findByTestId('button-range-7', {}, { timeout: 5000 })).toBeInTheDocument();
  expect(mocks.analytics).toHaveBeenLastCalledWith({ days: 7 }, expect.anything());
  fireEvent.click(screen.getByTestId('button-range-30'));
  expect(mocks.analytics).toHaveBeenLastCalledWith({ days: 30 }, expect.objectContaining({ query: expect.objectContaining({ refetchInterval: 30000 }) }));
  fireEvent.click(screen.getByTestId('button-range-1'));
  expect(mocks.analytics).toHaveBeenLastCalledWith({ days: 1 }, expect.anything());
  expect(screen.getByTestId('button-range-1')).toHaveAttribute('aria-pressed', 'true');
});

test('shows a retryable preview error instead of fabricated numbers', () => {
  const refetch = vi.fn();
  mocks.analytics.mockReturnValue({ data: undefined, isLoading: false, isError: true, error: new Error('boom'), refetch });
  render(<Router><LaunchpadHome /></Router>);
  expect(screen.getByTestId('status-home-analytics-preview-error')).toHaveTextContent('No figures are shown.');
  expect(screen.queryByTestId('preview-new-users')).not.toBeInTheDocument();
  expect(screen.queryByTestId('metric-hero-visitors')).not.toBeInTheDocument();
  fireEvent.click(screen.getByTestId('button-retry-home-analytics-preview'));
  expect(refetch).toHaveBeenCalledOnce();
});

test('shows a skeleton for the pending lightweight preview', () => {
  mocks.analytics.mockReturnValue({ data: undefined, isLoading: true, isFetching: true, isError: false, refetch: vi.fn() });
  render(<Router><LaunchpadHome /></Router>);
  expect(screen.getByTestId('status-home-analytics-preview-loading')).toHaveAttribute('aria-busy', 'true');
  expect(screen.queryByTestId('preview-new-users')).not.toBeInTheDocument();
});

test('homepage structure remains mobile-safe with stacked hero and preview grids', () => {
  render(<Router><LaunchpadHome /></Router>);
  expect(screen.getByRole('heading', { level: 1 })).toHaveClass('max-w-[14ch]');
  expect(screen.getByTestId('home-analytics-preview')).toHaveClass('grid-cols-1');
  expect(screen.getByTestId('home-analytics-preview')).toHaveClass('sm:grid-cols-3');
});
