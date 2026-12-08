import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import AdminOperationsPanel from '../src/components/admin-operations-panel';

const mocks = vi.hoisted(() => ({
  invalidateQueries: vi.fn(),
  updateStatus: vi.fn(),
  updateRole: vi.fn(),
  updateOrder: vi.fn(),
  updateFooter: vi.fn(),
  createAnnouncement: vi.fn(),
  updateAnnouncement: vi.fn(),
  publishAnnouncement: vi.fn(),
  deleteAnnouncement: vi.fn(),
  createRunningNews: vi.fn(),
  updateRunningNews: vi.fn(),
  deleteRunningNews: vi.fn(),
  updateRunningNewsOrder: vi.fn(),
  campaignA: {
    campaignId: '0b468d2d-19f6-4bcb-874c-0fc3dafc373a',
    projectName: 'North Project',
    campaignName: 'Second Campaign',
    network: 'Ethereum',
    tokenSymbol: 'NTH',
    status: 'active',
    displayOrder: 0,
    listedAt: '2026-01-01T00:00:00.000Z',
    rewardPriority: '100',
  },
  campaignB: {
    campaignId: '7a14ce37-9f7c-463b-ab30-46aa3f595ed7',
    projectName: 'West Project',
    campaignName: 'First Campaign',
    network: 'Polygon PoS',
    tokenSymbol: 'WST',
    status: 'upcoming',
    displayOrder: 1,
    listedAt: '2026-02-01T00:00:00.000Z',
    rewardPriority: '50',
  },
}));

vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: mocks.invalidateQueries }),
}));

vi.mock('@workspace/api-client-react', () => ({
  getGetAdminOverviewQueryKey: () => ['admin-overview'],
  getGetAdminCampaignReportQueryKey: () => ['admin-report'],
  getGetAdminCampaignOrderQueryKey: () => ['campaign-order'],
  getListAdminUsersQueryKey: () => ['admin-users'],
  getGetAdminFooterSettingsQueryKey: () => ['admin-footer'],
  getGetPublicFooterSettingsQueryKey: () => ['public-footer'],
  getListAdminDashboardAnnouncementsQueryKey: () => ['admin-announcements'],
  getListAdminRunningNewsQueryKey: () => ['admin-running-news'],
  getListPublicRunningNewsQueryKey: () => ['public-running-news'],
  getListPublicProjectsQueryKey: () => ['public-projects'],
  useGetAdminOverview: () => ({ data: {
    registeredUsers: 12, activeUsers: 10, suspendedUsers: 2, projectOwners: 3,
    pendingOwnerRequests: 1, projectsPendingReview: 2, approvedProjects: 4,
    campaignsPendingReview: 1, activeCampaigns: 5, upcomingCampaigns: 2,
    completedCampaigns: 1, claimAttempts: 8, verifiedClaims: 4,
    referralRewardsAccrued: 6, openSupportConversations: 2,
    generatedAt: '2026-11-29T12:00:00.000Z',
  }, isLoading: false, isError: false, refetch: vi.fn() }),
  useGetAdminCampaignReport: () => ({ data: { items: [], generatedAt: '2026-11-29T12:00:00.000Z' }, isLoading: false, isError: false, refetch: vi.fn() }),
  useGetAdminCampaignOrder: () => ({ data: { mode: 'automatic', items: [mocks.campaignA, mocks.campaignB] }, isLoading: false, isError: false, refetch: vi.fn() }),
  useListAdminUsers: () => ({ data: {
    items: [{
      clerkUserId: 'member-1', email: 'member@example.test', emailVerified: true,
      countryName: 'India', role: 'user', status: 'active', marketingSubscribed: false,
      createdAt: '2026-01-01T00:00:00.000Z', canManageRole: false,
    }],
    page: 1, pageSize: 25, total: 1,
  }, isLoading: false, isError: false, isFetching: false, refetch: vi.fn() }),
  useUpdateAdminUserStatus: () => ({ mutate: mocks.updateStatus, isPending: false }),
  useUpdateAdminUserRole: () => ({ mutate: mocks.updateRole, isPending: false }),
  useUpdateAdminCampaignOrder: () => ({ mutate: mocks.updateOrder, isPending: false }),
  useListAdminDashboardAnnouncements: () => ({ data: { items: [] }, isLoading: false, isError: false, refetch: vi.fn() }),
  useCreateAdminDashboardAnnouncement: () => ({ mutate: mocks.createAnnouncement, isPending: false }),
  useUpdateAdminDashboardAnnouncement: () => ({ mutate: mocks.updateAnnouncement, isPending: false }),
  usePublishAdminDashboardAnnouncement: () => ({ mutate: mocks.publishAnnouncement, isPending: false }),
  useDeleteAdminDashboardAnnouncement: () => ({ mutate: mocks.deleteAnnouncement, isPending: false }),
  useListAdminRunningNews: () => ({ data: { items: [] }, isLoading: false, isError: false, refetch: vi.fn() }),
  useCreateAdminRunningNewsItem: () => ({ mutate: mocks.createRunningNews, isPending: false }),
  useUpdateAdminRunningNewsItem: () => ({ mutate: mocks.updateRunningNews, isPending: false }),
  useDeleteAdminRunningNewsItem: () => ({ mutate: mocks.deleteRunningNews, isPending: false }),
  useUpdateAdminRunningNewsOrder: () => ({ mutate: mocks.updateRunningNewsOrder, isPending: false }),
  useGetAdminFooterSettings: () => ({ data: {
    socialLinks: [], telegramSupportUrl: null, telegramChannelUrl: 'https://t.me/launchpad_news', telegramGroupUrl: 'https://t.me/launchpad_group', supportEmail: null,
    footerText: 'Airdrop Launchpad campaign information.',
  }, isLoading: false, isError: false, refetch: vi.fn() }),
  useUpdateAdminFooterSettings: () => ({ mutate: mocks.updateFooter, isPending: false }),
}));

beforeEach(() => {
  mocks.invalidateQueries.mockReset();
  mocks.updateStatus.mockReset();
  mocks.updateRole.mockReset();
  mocks.updateOrder.mockReset();
  mocks.updateFooter.mockReset();
  mocks.createAnnouncement.mockReset();
  mocks.updateAnnouncement.mockReset();
  mocks.publishAnnouncement.mockReset();
  mocks.deleteAnnouncement.mockReset();
  mocks.createRunningNews.mockReset();
  mocks.updateRunningNews.mockReset();
  mocks.deleteRunningNews.mockReset();
  mocks.updateRunningNewsOrder.mockReset();
});

test('Admin overview displays actual server-provided account metrics', () => {
  render(<AdminOperationsPanel />);
  expect(screen.getByText('Registered users').parentElement).toHaveTextContent('12');
  expect(screen.getByText('Approved projects').parentElement).toHaveTextContent('4');
  expect(screen.queryByTestId('button-export-campaign-report')).not.toBeInTheDocument();
});

test('Admin account controls submit status changes to the backend', () => {
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  render(<AdminOperationsPanel />);
  fireEvent.click(screen.getByTestId('button-admin-tab-users'));
  fireEvent.click(screen.getByTestId('button-user-status-member-1'));
  expect(mocks.updateStatus).toHaveBeenCalledWith({
    userId: 'member-1',
    data: { status: 'suspended' },
  });
});

test('manual campaign order submits the complete reordered list', () => {
  render(<AdminOperationsPanel />);
  fireEvent.click(screen.getByTestId('button-admin-tab-campaigns'));
  fireEvent.click(screen.getByRole('button', { name: 'Manual order' }));
  fireEvent.click(screen.getByRole('button', { name: 'Move First Campaign up' }));
  fireEvent.click(screen.getByTestId('button-save-campaign-order'));
  expect(mocks.updateOrder).toHaveBeenCalledWith({
    data: {
      mode: 'manual',
      orderedCampaignIds: [mocks.campaignB.campaignId, mocks.campaignA.campaignId],
    },
  });
});

test('Admin can clear one Telegram link without clearing the other', () => {
  render(<AdminOperationsPanel />);
  fireEvent.click(screen.getByTestId('button-admin-tab-footer'));
  fireEvent.click(screen.getByRole('button', { name: 'Edit footer' }));
  fireEvent.change(screen.getByTestId('input-telegram-channel-url'), { target: { value: '' } });
  fireEvent.click(screen.getByTestId('button-save-footer'));
  expect(mocks.updateFooter).toHaveBeenCalledWith({
    data: expect.objectContaining({
      telegramChannelUrl: null,
      telegramGroupUrl: 'https://t.me/launchpad_group',
    }),
  });
});

test('Admin announcement controls are available as their own panel section', () => {
  render(<AdminOperationsPanel />);
  fireEvent.click(screen.getByTestId('button-admin-tab-announcements'));
  expect(screen.getByTestId('section-admin-announcements')).toBeInTheDocument();
});

test('Admin can open the separate Running News Bar menu', () => {
  render(<AdminOperationsPanel />);
  fireEvent.click(screen.getByTestId('button-admin-tab-running-news'));
  expect(screen.getByTestId('section-admin-running-news')).toBeInTheDocument();
});
