import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import CampaignDashboard from '../src/components/campaign-dashboard';

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  official: vi.fn(),
  officialQueryKey: vi.fn(() => ['/api/official-campaign']),
  queryKey: vi.fn(() => ['/api/projects']),
  refetch: vi.fn(),
  progress: vi.fn(),
  claimStatus: vi.fn(),
  completeHook: vi.fn(),
  complete: vi.fn(),
  invalidate: vi.fn(),
  walletSave: vi.fn(),
  walletRequestOtp: vi.fn(),
  walletVerifyOtp: vi.fn(),
  walletList: vi.fn(),
  walletQueryKey: vi.fn(() => ['/api/account/wallets']),
  blockchainQueryKey: vi.fn(() => ['/api/blockchain/networks']),
}));

vi.mock('@workspace/api-client-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@workspace/api-client-react')>()),
  useListPublicProjects: mocks.list,
  useGetDiscoveryConfig: () => ({ data: { projectSections: [
    { key: 'e_voting', title: 'E-Voting Airdrops', displayOrder: 0 },
    { key: 'upcoming', title: 'Upcoming Airdrops', displayOrder: 1 },
    { key: 'running', title: 'Running Airdrops', displayOrder: 2 },
    { key: 'inactive', title: 'Inactive Airdrops', displayOrder: 3 },
    { key: 'completed', title: 'Completed Airdrops', displayOrder: 4 },
  ] }, isLoading: false, isError: false }),
  useListPublicCommunityVotingCampaigns: () => ({ data: { items: [] }, isLoading: false, isError: false, refetch: vi.fn() }),
  useGetOfficialCampaign: mocks.official,
  useGetPublicProjectDetail: () => ({ data: undefined, isLoading: false, isError: false }),
  getGetOfficialCampaignQueryKey: mocks.officialQueryKey,
  getListPublicProjectsQueryKey: mocks.queryKey,
  useGetCampaignTaskProgress: mocks.progress,
  getGetCampaignTaskProgressQueryKey: (campaignId: string) => [`/api/project-desk/campaigns/${campaignId}/task-progress`],
  useGetCampaignClaimStatus: mocks.claimStatus,
  getGetCampaignClaimStatusQueryKey: (campaignId: string) => [`/api/project-desk/campaigns/${campaignId}/claim-status`],
  useCompleteCampaignTask: mocks.completeHook,
  useGetBlockchainNetworks: () => ({
    data: { items: [
      { id: 'ethereum', name: 'Ethereum', family: 'evm', chainId: '1', addressFormat: 'evm_hex', integrationStatus: 'configuration_required' },
      { id: 'polygon-pos', name: 'Polygon PoS', family: 'evm', chainId: '137', addressFormat: 'evm_hex', integrationStatus: 'configuration_required' },
    ] },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  getGetBlockchainNetworksQueryKey: mocks.blockchainQueryKey,
  useListAccountWallets: () => ({
    data: { items: [] },
    isLoading: false,
    isError: false,
    refetch: mocks.walletList,
  }),
  getListAccountWalletsQueryKey: mocks.walletQueryKey,
  useSaveAccountWallet: () => ({ mutateAsync: mocks.walletSave, isPending: false }),
  useRequestWalletAddressChangeOtp: () => ({ mutateAsync: mocks.walletRequestOtp, isPending: false }),
  useVerifyWalletAddressChangeOtp: () => ({ mutateAsync: mocks.walletVerifyOtp, isPending: false }),
}));

vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: mocks.invalidate }),
}));

vi.mock('@/lib/app-auth', () => ({
  useUser: () => ({ user: { id: 'test-user' } }),
}));

const campaign = (id: string, startsAt: string, endsAt: string) => ({
  id,
  status: id === 'completed' ? 'completed' : id === 'upcoming' ? 'upcoming' : 'active',
  discoveryStatus: id === 'completed' ? 'complete' : id === 'upcoming' || id === 'inactive' ? id : 'running',
  name: `Campaign ${id}`,
  description: 'Complete the approved campaign requirements to earn rewards.',
  startsAt,
  endsAt,
  network: id === 'upcoming' ? 'Polygon' : 'Ethereum',
  tokenSymbol: 'ALC',
  tasks: [{ id: `${id}-task-1`, type: 'other', name: 'Follow project', instructions: 'Follow the official account.', url: 'https://example.test/social', rewardAmount: '12', required: true }],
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
    socialLinks: [{ label: 'Telegram', url: 'https://t.me/example' }],
    additionalInformation: '',
    campaigns: [
      campaign('active', '2030-01-10T00:00:00.000Z', '2030-01-20T00:00:00.000Z'),
      campaign('upcoming', '2030-01-16T00:00:00.000Z', '2030-01-25T00:00:00.000Z'),
      campaign('inactive', '2030-01-10T00:00:00.000Z', '2030-01-25T00:00:00.000Z'),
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
  mocks.official.mockReturnValue({
    data: {
      name: 'Airdrop Launchpad',
      tokenSymbol: 'ALC',
      campaign: null,
      isEnabled: true,
      status: 'unconfigured',
      website: null,
      socialLinks: [],
      announcements: [],
    },
    isLoading: false,
    isError: false,
    refetch: mocks.refetch,
  });
  mocks.progress.mockReturnValue({
    data: {
      campaignId: 'active',
      tasks: [{ taskId: 'active-task-1', completedAt: '2030-01-15T00:00:00.000Z', actionOpenedAt: null }],
      completedCount: 1,
      earnedReward: '12',
      tokenSymbol: 'ALC',
    },
    isLoading: false,
    isError: false,
    refetch: mocks.refetch,
  });
  mocks.claimStatus.mockReturnValue({
    data: {
      campaignId: 'active',
      networkId: 'ethereum',
      network: 'Ethereum',
      tokenSymbol: 'ALC',
      gasPayer: 'project_owner',
      walletAddress: null,
      tasks: [{
        taskId: 'active-task-1',
        taskName: 'Follow project',
        rewardAmount: '12',
        completedAt: '2030-01-15T00:00:00.000Z',
        actionOpenedAt: null,
        status: 'available',
      }],
      completedCount: 1,
      completedReward: '12',
      eligibleCount: 1,
      eligibleReward: '12',
      processingReward: '0',
      claimedCount: 0,
      claimedReward: '0',
      maxAttempts: 2,
      attemptsUsed: 0,
      attemptsRemaining: 2,
      attempts: [],
      contractConfigured: false,
      transactionReady: false,
      blockReasonCode: 'wallet_required',
      blockReason: 'Connect a Ethereum wallet to prepare a claim.',
      gasFeeDisplay: 'The project owner pays the network fee.',
    },
    isLoading: false,
    isError: false,
    refetch: mocks.refetch,
  });
  mocks.complete.mockImplementation((variables, callbacks) => {
    callbacks?.onSuccess?.({
      campaignId: variables.campaignId,
      taskId: variables.taskId,
      recordedAt: '2030-01-15T00:00:00.000Z',
      verificationStatus: 'unverified',
      newlyRecorded: true,
    });
  });
  mocks.completeHook.mockReturnValue({ mutate: mocks.complete, isPending: false });
});

test('loads approved public campaigns with regular refresh and separates all four lifecycle states', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2030-01-15T00:00:00.000Z'));
  render(<CampaignDashboard />);

  expect(screen.getByTestId('status-official-campaign')).toHaveTextContent('setup required');
  expect(screen.getByTestId('text-official-setup-required')).toBeVisible();
  expect(mocks.list).toHaveBeenCalledWith({
    query: { queryKey: ['/api/projects'], enabled: true, staleTime: 60000, refetchInterval: 60000, refetchOnWindowFocus: true },
  });
  expect(screen.getByTestId('card-campaign-active')).toBeVisible();
  expect(screen.getByTestId('countdown-campaign-active')).toBeVisible();
  expect(screen.getByRole('tab', { name: /upcoming/i })).toHaveTextContent('1');
  expect(screen.getByRole('tab', { name: /running/i })).toHaveTextContent('1');
  expect(screen.getByRole('tab', { name: /inactive/i })).toHaveTextContent('1');
  expect(screen.getByRole('tab', { name: /completed/i })).toHaveTextContent('1');

  fireEvent.click(screen.getByTestId('tab-campaign-upcoming'));
  expect(screen.getByTestId('card-campaign-upcoming')).toBeVisible();
  expect(screen.getByTestId('countdown-campaign-upcoming')).toHaveAttribute('aria-label', expect.stringContaining('Ends in'));
  expect(screen.getByTestId('link-project-details-upcoming')).toHaveAttribute('href', '/project/project-1');
  expect(screen.getByTestId('button-view-campaign-upcoming')).toHaveAttribute('href', '/panel/user/campaign/upcoming?projectId=project-1');

  fireEvent.click(screen.getByTestId('tab-campaign-completed'));
  expect(screen.getByTestId('card-campaign-completed')).toBeVisible();
  expect(screen.getByTestId('link-project-details-completed')).toHaveAttribute('href', '/project/project-1');
  expect(screen.queryByTestId('countdown-campaign-completed')).not.toBeInTheDocument();

  fireEvent.click(screen.getByTestId('tab-campaign-inactive'));
  expect(screen.getByTestId('card-campaign-inactive')).toBeVisible();
  expect(screen.getByTestId('link-project-details-inactive')).toHaveAttribute('href', '/project/project-1');
  expect(screen.getByText('Not currently accepting participation')).toBeVisible();
  fireEvent.click(screen.getByTestId('tab-campaign-running'));
  expect(screen.getByTestId('link-project-details-active')).toHaveAttribute('href', '/project/project-1');
});

test('User Dashboard lists approved projects that do not have a public campaign yet', () => {
  mocks.list.mockReturnValue({
    data: {
      items: [
        ...projects.items,
        { ...projects.items[0], id: 'project-without-campaign', name: 'Project Without Campaign', campaigns: [] },
      ],
    },
    isLoading: false,
    isError: false,
    refetch: mocks.refetch,
  });
  render(<CampaignDashboard />);
  expect(screen.getByTestId('card-published-project-project-without-campaign')).toBeVisible();
  expect(screen.getByTestId('link-published-project-project-without-campaign')).toHaveAttribute('href', '/project/project-without-campaign');
});

test('pins the permanent ALC campaign above owner listings and shows its public news', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2030-01-15T00:00:00.000Z'));
  mocks.official.mockReturnValue({
    data: {
      name: 'Airdrop Launchpad',
      tokenSymbol: 'ALC',
      campaign: campaign('official-campaign', '2030-01-10T00:00:00.000Z', '2030-01-20T00:00:00.000Z'),
      isEnabled: true,
      status: 'active',
      website: 'https://launchpad.example.test',
      socialLinks: [{ label: 'Telegram', url: 'https://t.me/launchpad' }],
      announcements: [{
        id: 'announcement-1',
        title: 'Official campaign update',
        body: 'The configured campaign is open.',
        isPublished: true,
        publishedAt: '2030-01-14T00:00:00.000Z',
        createdAt: '2030-01-14T00:00:00.000Z',
      }],
    },
    isLoading: false,
    isError: false,
    refetch: mocks.refetch,
  });
  render(<CampaignDashboard />);

  const officialRow = screen.getByTestId('row-official-campaign');
  const exploreHeading = screen.getByRole('heading', { name: 'Explore More Airdrop Projects' });
  const ownerCampaign = screen.getByTestId('card-campaign-active');
  expect(officialRow).toHaveTextContent('Airdrop Launchpad');
  expect(officialRow).toHaveTextContent('/ALC');
  expect(officialRow).toHaveTextContent('Official campaign update');
  expect(officialRow).toHaveAttribute('data-testid', 'row-official-campaign');
  expect(officialRow).toHaveClass('bg-[#223e44]', 'text-[#edf2e9]');
  expect(officialRow.compareDocumentPosition(exploreHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(officialRow.compareDocumentPosition(ownerCampaign) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByTestId('link-official-campaign-detail')).toHaveAttribute('href', '/panel/user/campaign/official-campaign');
});

test('official campaign detail reuses task and claim panels and blocks progress while paused', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2030-01-15T00:00:00.000Z'));
  const officialCampaign = {
    ...campaign('official-campaign', '2030-01-10T00:00:00.000Z', '2030-01-20T00:00:00.000Z'),
    name: 'Airdrop Launchpad',
    tokenSymbol: 'ALC',
  };
  mocks.official.mockReturnValue({
    data: {
      name: 'Airdrop Launchpad',
      tokenSymbol: 'ALC',
      campaign: officialCampaign,
      isEnabled: false,
      status: 'paused',
      website: null,
      socialLinks: [],
      announcements: [],
    },
    isLoading: false,
    isError: false,
    refetch: mocks.refetch,
  });
  render(<CampaignDashboard campaignId="official-campaign" />);

  expect(screen.getByTestId('page-campaign-detail-official-campaign')).toBeVisible();
  expect(screen.getByTestId('task-campaign-official-campaign-0')).toHaveTextContent('12 ALC');
  expect(screen.getByTestId('status-official-campaign-inactive')).toBeVisible();
  expect(screen.getByTestId('notice-official-campaign-inactive')).toHaveTextContent('progress and claims are unavailable');
  expect(screen.queryByTestId('claim-panel-official-campaign')).not.toBeInTheDocument();
  expect(screen.queryByTestId('countdown-campaign-official-campaign')).not.toBeInTheDocument();

  fireEvent.click(screen.getByTestId('link-task-reference-official-campaign-0'));
  expect(mocks.complete).not.toHaveBeenCalled();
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
  expect(screen.getByTestId('button-view-campaign-active')).toHaveAttribute('href', '/panel/user/campaign/active?projectId=project-1');

  rerender(<CampaignDashboard campaignId="active" />);
  expect(screen.getByTestId('page-campaign-detail-active')).toBeVisible();
  expect(screen.getByTestId('task-campaign-active-0')).toHaveTextContent('12 ALC');
  expect(screen.getByTestId('referral-details-active')).toHaveTextContent('2 ALC');
  expect(screen.getByTestId('distribution-details-active')).toHaveTextContent('within 30 days');
  expect(screen.queryByTestId('countdown-campaign-active')).not.toBeInTheDocument();
  expect(screen.getByTestId('button-back-campaign-active')).toHaveAttribute('href', '/panel/user');
  expect(screen.getByTestId('status-task-active-task-1')).toHaveTextContent('Verified complete');
  expect(screen.getByTestId('task-reward-summary-active')).toHaveTextContent('12 ALC');
  expect(screen.getByTestId('claim-panel-active')).toBeVisible();
  expect(screen.getByTestId('claim-eligible-reward-active')).toHaveTextContent('12 ALC');
  expect(screen.getByTestId('claim-attempts-active')).toHaveTextContent('0/2 attempts used');
  expect(screen.getByTestId('claim-blocked-active')).toHaveTextContent('No transaction was sent');
  expect(screen.getByTestId('button-claim-disabled-active')).toBeDisabled();
  expect(screen.getByTestId('link-project-social-project-1-0')).toHaveAttribute('href', 'https://t.me/example');
});

test('task link clicks are recorded without completing the task or awarding a reward', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2030-01-15T00:00:00.000Z'));
  mocks.progress.mockReturnValue({
    data: {
      campaignId: 'active',
      tasks: [{ taskId: 'active-task-1', completedAt: null, actionOpenedAt: '2030-01-15T00:00:00.000Z' }],
      completedCount: 0,
      earnedReward: '0',
      tokenSymbol: 'ALC',
    },
    isLoading: false,
    isError: false,
    refetch: mocks.refetch,
  });
  const claimResult = mocks.claimStatus();
  mocks.claimStatus.mockReturnValue({
    ...claimResult,
    data: {
      ...claimResult.data,
      tasks: [{
        taskId: 'active-task-1',
        taskName: 'Follow project',
        rewardAmount: '12',
        completedAt: null,
        actionOpenedAt: '2030-01-15T00:00:00.000Z',
        status: 'unverified',
      }],
      completedCount: 0,
      completedReward: '0',
      eligibleCount: 0,
      eligibleReward: '0',
    },
  });
  render(<CampaignDashboard campaignId="active" />);
  await act(async () => {
    fireEvent.click(screen.getByTestId('link-task-reference-active-0'));
    await Promise.resolve();
  });

  expect(mocks.complete).toHaveBeenCalledWith(
    { campaignId: 'active', taskId: 'active-task-1' },
    expect.objectContaining({ onSuccess: expect.any(Function), onError: expect.any(Function) }),
  );
  expect(screen.getByTestId('status-task-action-success')).toHaveTextContent('This click does not complete the task or earn a reward');
  expect(screen.getByTestId('task-reward-summary-active')).toHaveTextContent('0 ALC');
  expect(screen.getByTestId('claim-eligible-reward-active')).toHaveTextContent('0 ALC');
  expect(screen.getByTestId('claim-unverified-tasks-active')).toHaveTextContent('Actions opened, not verified');
  expect(screen.getByTestId('link-project-social-project-1-0')).toBeVisible();
  expect(mocks.invalidate).toHaveBeenCalledWith({ queryKey: ['/api/project-desk/campaigns/active/task-progress', 'test-user'] });
  expect(screen.getByTestId('link-task-reference-active-0')).toHaveAttribute('href', 'https://example.test/social');
  expect(screen.getByTestId('link-project-social-project-1-0')).toBeVisible();
});

test('task progress errors show the actual message and allow a retry', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2030-01-15T00:00:00.000Z'));
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  mocks.complete.mockImplementationOnce((_variables, callbacks) => {
    callbacks?.onError?.(new Error('Campaign is no longer accepting task completions.'));
  });
  render(<CampaignDashboard campaignId="active" />);
  fireEvent.click(screen.getByTestId('link-task-reference-active-0'));

  expect(screen.getByTestId('status-task-action-error')).toHaveTextContent('Campaign is no longer accepting task completions.');
  await act(async () => {
    fireEvent.click(screen.getByTestId('button-copy-task-action-error'));
    await Promise.resolve();
  });
  expect(writeText).toHaveBeenCalledWith('Campaign is no longer accepting task completions.');
  expect(screen.getByTestId('button-copy-task-action-error')).toHaveTextContent('Copied');
  await act(async () => {
    fireEvent.click(screen.getByTestId('button-retry-task-action'));
    await Promise.resolve();
  });
  expect(screen.getByTestId('status-task-action-success')).toBeVisible();
});

test('claim status errors show readable details with retry and copy actions', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  const requestId = 'claim-status-request-123';
  mocks.claimStatus.mockReturnValue({
    data: undefined,
    isLoading: false,
    isError: true,
    error: {
      message: 'Request failed',
      data: { error: { code: 'CLAIM_STATUS_UNAVAILABLE', message: 'Claim status could not load.', requestId } },
    },
    refetch: mocks.refetch,
  });
  render(<CampaignDashboard campaignId="active" />);

  expect(screen.getByTestId('claim-panel-error-active')).toHaveTextContent('Claim status could not load.');
  expect(screen.getByTestId('claim-panel-error-active')).toHaveTextContent(requestId);
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Copy details' }));
    await Promise.resolve();
  });
  expect(writeText).toHaveBeenCalledWith(expect.stringContaining(requestId));
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await Promise.resolve();
  });
  expect(mocks.refetch).toHaveBeenCalled();
});

test('an upcoming campaign countdown targets its end date before and after it opens', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2030-01-15T23:59:58.000Z'));
  render(<CampaignDashboard />);
  fireEvent.click(screen.getByTestId('tab-campaign-upcoming'));
  expect(screen.getByTestId('countdown-campaign-upcoming')).toHaveAttribute('aria-label', expect.stringContaining('Ends in'));

  act(() => { vi.advanceTimersByTime(2000); });
  fireEvent.click(screen.getByTestId('tab-campaign-running'));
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

test('shows verified progress and server-calculated reward eligibility on the official campaign card', () => {
  const officialCampaign = campaign('active', '2030-01-10T00:00:00.000Z', '2030-01-20T00:00:00.000Z');
  mocks.official.mockReturnValue({
    data: {
      name: 'Airdrop Launchpad',
      tokenSymbol: 'ALC',
      campaign: officialCampaign,
      isEnabled: true,
      status: 'active',
      website: null,
      socialLinks: [],
      announcements: [],
    },
    isLoading: false,
    isError: false,
    refetch: mocks.refetch,
  });
  render(<CampaignDashboard />);

  expect(screen.getByTestId('official-campaign-verified-progress')).toHaveTextContent('1 of 1 tasks verified');
  expect(screen.getByTestId('official-campaign-claim-status')).toHaveTextContent('12 ALC eligible');
  expect(mocks.claimStatus).toHaveBeenCalledWith('active', {
    query: {
      enabled: true,
      queryKey: ['/api/project-desk/campaigns/active/claim-status', 'test-user'],
      staleTime: 30_000,
    },
  });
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

test('opens the task QR modal with exact URL and honest verification copy without granting rewards', async () => {
  render(<CampaignDashboard campaignId="active" />);

  expect(screen.getByRole('heading', { name: 'Complete Your Tasks & Earn Rewards!' })).toBeVisible();
  expect(screen.getByText(/verify your participation to become eligible/i)).toBeVisible();

  fireEvent.click(screen.getByTestId('button-task-qr-active-0'));
  expect(screen.getByTestId('modal-task-qr')).toBeVisible();
  expect(screen.getByTestId('text-task-qr-url')).toHaveTextContent('https://example.test/social');
  expect(screen.getByTestId('text-task-qr-notice')).toHaveTextContent('does not complete the task or grant a reward');
  await waitFor(() => expect(screen.getByTestId('img-task-qr')).toHaveAttribute('src', expect.stringContaining('data:image/svg+xml')));
  expect(mocks.complete).not.toHaveBeenCalled();

  fireEvent.keyDown(window, { key: 'Escape' });
  expect(screen.queryByTestId('modal-task-qr')).not.toBeInTheDocument();
});
