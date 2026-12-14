import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { Router } from 'wouter';
import { PublicProjectPage } from '../src/components/discovery';

const mocks = vi.hoisted(() => ({
  detail: vi.fn(), recordView: vi.fn(), progress: vi.fn(), claim: vi.fn(),
  complete: vi.fn(), invalidate: vi.fn(), votingCampaigns: vi.fn(),
  user: null as { id: string; primaryEmailAddress?: { verification: { status: string } } } | null,
}));

vi.mock('@/lib/app-auth', () => ({ useUser: () => ({ user: mocks.user }) }));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: mocks.invalidate }) }));
vi.mock('../src/components/wallet-management-panel', () => ({ default: () => <div data-testid="wallet-management-test-stub" /> }));
vi.mock('wouter', async (importOriginal) => {
  const actual = await importOriginal<typeof import('wouter')>();
  return { ...actual, useParams: () => ({ projectId: 'project-123' }) };
});
vi.mock('@workspace/api-client-react', () => ({
  getGetPublicProjectDetailQueryKey: (id: string) => ['/api/projects', id],
  getGetCampaignTaskProgressQueryKey: (id: string) => [`/api/campaign/${id}/progress`],
  getGetCampaignClaimStatusQueryKey: (id: string) => [`/api/campaign/${id}/claim`],
  useGetPublicProjectDetail: mocks.detail,
  useListPublicCommunityVotingCampaigns: mocks.votingCampaigns,
  useGetCampaignTaskProgress: mocks.progress,
  useGetCampaignClaimStatus: mocks.claim,
  useCompleteCampaignTask: () => ({ mutate: mocks.complete, isPending: false }),
  useRecordProjectView: () => ({ mutate: mocks.recordView }),
}));

beforeEach(() => {
  mocks.detail.mockReset();
  mocks.recordView.mockReset();
  mocks.progress.mockReturnValue({ data: undefined, isLoading: false, isError: false, refetch: vi.fn() });
  mocks.claim.mockReturnValue({ data: undefined, isLoading: false, isError: false, refetch: vi.fn() });
  mocks.complete.mockReset();
  mocks.invalidate.mockReset();
  mocks.votingCampaigns.mockReturnValue({ data: { items: [] }, isLoading: false, isError: false });
  mocks.user = null;
  mocks.detail.mockReturnValue({ data: undefined, isLoading: true, isError: false, refetch: vi.fn() });
});

test('project details load automatically when the dedicated route opens', () => {
  render(<Router><PublicProjectPage /></Router>);
  expect(mocks.detail).toHaveBeenCalledWith('project-123', expect.objectContaining({ query: expect.objectContaining({ enabled: true }) }));
  expect(screen.getByTestId('status-project-detail-loading')).toBeInTheDocument();
  expect(screen.getByTestId('link-project-back')).toHaveAttribute('href', '/discover');
});

const projectDetail = {
  project: {
    id: 'project-123', name: 'Northstar Protocol', description: 'A clear project description.',
    companyName: 'Northstar Labs', category: 'Infrastructure', logoPath: null, bannerPath: null,
    projectImages: [], projectDocuments: [], tokenName: 'Northstar', tokenSymbol: 'NST',
    tokenDetails: 'Utility token.', tokenDeployed: false, tokenContractAddress: null, network: 'Ethereum',
    smartContractDetails: 'Contract details.', website: 'https://northstar.example',
    documentationUrl: null, socialLinks: [], isFeatured: false, isVerified: true, adminLabels: [],
    likedByViewer: false, likeCount: 8, listedAt: '2030-01-01T00:00:00.000Z', updatedAt: '2030-01-01T00:00:00.000Z',
  },
  campaigns: [{
    project: {
      id: 'project-123', name: 'Northstar Protocol', logoPath: null, website: 'https://northstar.example',
      socialLinks: [],
    },
    campaign: {
      id: 'campaign-abc', name: 'Genesis season', description: 'A short campaign overview.',
      startsAt: '2020-01-01T00:00:00.000Z', endsAt: '2040-01-01T00:00:00.000Z',
      timezone: null, campaignInstructions: null, eligibilityConditions: null, participationLimit: null,
      network: 'Ethereum', airdropType: 'mainnet', tokenSymbol: 'NST',
      tasks: [{ id: 'task-x', type: 'x', name: 'Follow Northstar on X', instructions: 'Follow the official Northstar account.', url: 'https://x.com/northstar', rewardAmount: '17.5', required: true }],
      referralRewardAmount: '0', referralRewardDetails: null, tokenDistributionDetails: 'After verification.',
      gasPayer: 'project_owner', discoveryStatus: 'running', statusOverride: null, fundingExhausted: false,
      displayOrder: 0, isPinned: false, adminLabels: [], totalRewardPerParticipant: '17.5',
      taskRewardAllocation: '17.5', referralRewardAllocation: '0', totalAllocatedTokens: '1000',
      availableRewards: '500', claimAvailability: 'contract_not_configured',
    },
    metrics: { participants: 14, uniqueVisitors: 21, likes: 8, taskCompletions: 4, successfulClaims: 0 },
  }],
  metrics: {
    projectId: 'project-123', participants: 14, uniqueVisitors: 21, likes: 8, taskCompletions: 4,
    successfulClaims: 0, taskRewardsAllocated: null, referralRewardsAccrued: null, totalRewardsClaimed: null,
    remainingRewardBalance: null, engagementLastSevenDays: 3, generatedAt: '2030-01-15T00:00:00.000Z',
  },
};

test('renders campaign actions first, with configured rewards and a signed-out progress prompt', () => {
  mocks.detail.mockReturnValue({ data: projectDetail, isLoading: false, isError: false, refetch: vi.fn() });
  render(<Router><PublicProjectPage /></Router>);

  expect(screen.getByText('COMPLETE YOUR TASKS & GET REWARDS!')).toBeVisible();
  expect(screen.getByTestId('task-campaign-campaign-abc-0')).toHaveTextContent('Required');
  expect(screen.getByTestId('task-campaign-campaign-abc-0')).toHaveTextContent('17.5 NST');
  expect(screen.getByTestId('task-campaign-campaign-abc-0')).toHaveTextContent('Sign in to view status');
  expect(screen.getByTestId('link-task-reference-campaign-abc-0')).toHaveTextContent('Open X task');
  expect(screen.getByTestId('claim-panel-signed-out-campaign-abc')).toHaveTextContent('Sign in');
  expect(screen.getByText('Potential task rewards')).toBeVisible();
  expect(screen.getByTestId('detail-campaign-campaign-abc')).toHaveTextContent('Northstar');
  expect(screen.queryByTestId('button-back-campaign-campaign-abc')).not.toBeInTheDocument();
  expect(screen.queryByTestId('project-links-campaign-abc')).not.toBeInTheDocument();
  expect(screen.getByTestId('link-campaign-participation-campaign-abc')).toHaveAttribute('href', '/panel/user/campaign/campaign-abc?projectId=project-123');
  expect(screen.getByTestId('section-project-tasks').compareDocumentPosition(screen.getByTestId('text-project-description')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test('opening a task records only an unverified action and does not show completion', async () => {
  mocks.user = { id: 'member-9', primaryEmailAddress: { verification: { status: 'verified' } } };
  mocks.detail.mockReturnValue({ data: projectDetail, isLoading: false, isError: false, refetch: vi.fn() });
  mocks.progress.mockReturnValue({
    data: { campaignId: 'campaign-abc', tasks: [{ taskId: 'task-x', completedAt: null, actionOpenedAt: null, completedCount: 0, earnedReward: '0', tokenSymbol: 'NST' }], completedCount: 0, earnedReward: '0', tokenSymbol: 'NST' },
    isLoading: false, isError: false, refetch: vi.fn(),
  });
  mocks.claim.mockReturnValue({ data: undefined, isLoading: true, isError: false, refetch: vi.fn() });
  mocks.complete.mockImplementation((_variables, callbacks) => callbacks.onSuccess({ newlyRecorded: true, verificationStatus: 'unverified' }));
  render(<Router><PublicProjectPage /></Router>);

  fireEvent.click(screen.getByTestId('link-task-reference-campaign-abc-0'));
  expect(mocks.complete).toHaveBeenCalledWith({ campaignId: 'campaign-abc', taskId: 'task-x' }, expect.any(Object));
  await waitFor(() => expect(screen.getByTestId('status-task-action-success')).toHaveTextContent('does not complete the task or earn a reward'));
  expect(screen.getByTestId('task-reward-summary-campaign-abc')).toHaveTextContent('0 NST');
  expect(screen.getByTestId('status-task-task-x')).toHaveTextContent('Not started');
  expect(screen.getByTestId('link-task-reference-campaign-abc-0')).toHaveAttribute('href', 'https://x.com/northstar');
  expect(mocks.invalidate).toHaveBeenCalledWith({ queryKey: ['/api/campaign/campaign-abc/progress', 'member-9'] });
  expect(mocks.invalidate).toHaveBeenCalledWith({ queryKey: ['/api/campaign/campaign-abc/claim', 'member-9'] });
});

test('preserves the real claim-ready state when the contract is not configured', () => {
  mocks.user = { id: 'member-9', primaryEmailAddress: { verification: { status: 'verified' } } };
  mocks.detail.mockReturnValue({ data: projectDetail, isLoading: false, isError: false, refetch: vi.fn() });
  mocks.progress.mockReturnValue({
    data: { campaignId: 'campaign-abc', tasks: [{ taskId: 'task-x', completedAt: '2030-01-15T00:00:00.000Z', actionOpenedAt: '2030-01-14T00:00:00.000Z', completedCount: 1, earnedReward: '17.5', tokenSymbol: 'NST' }], completedCount: 1, earnedReward: '17.5', tokenSymbol: 'NST' },
    isLoading: false, isError: false, refetch: vi.fn(),
  });
  mocks.claim.mockReturnValue({
    data: {
      campaignId: 'campaign-abc', networkId: 'ethereum', network: 'Ethereum', tokenSymbol: 'NST',
      gasPayer: 'project_owner', walletAddress: null,
      tasks: [{ taskId: 'task-x', taskName: 'Follow Northstar on X', rewardAmount: '17.5', completedAt: '2030-01-15T00:00:00.000Z', actionOpenedAt: null, status: 'available' }],
      completedCount: 1, completedReward: '17.5', eligibleCount: 1, eligibleReward: '17.5',
      processingReward: '0', claimedCount: 0, claimedReward: '0',
      maxAttempts: 2, attemptsUsed: 0, attemptsRemaining: 2, attempts: [],
      contractConfigured: false, transactionReady: false,
      blockReasonCode: 'claim_contract_not_configured', blockReason: 'The campaign claim contract is not configured.',
      gasFeeDisplay: 'This legacy campaign uses owner-sponsored gas, which is not enabled. Claims remain unavailable until its gas payer is updated.',
    },
    isLoading: false, isError: false, refetch: vi.fn(),
  });
  render(<Router><PublicProjectPage /></Router>);

  expect(screen.getByTestId('claim-eligible-reward-campaign-abc')).toHaveTextContent('17.5 NST');
  expect(screen.getByTestId('claim-blocked-campaign-abc')).toHaveTextContent('Claim unavailable');
  expect(screen.getByTestId('button-claim-disabled-campaign-abc')).toBeDisabled();
});

test('opens a scannable QR modal for a task link without recording completion or rewards', async () => {
  mocks.user = { id: 'member-9', primaryEmailAddress: { verification: { status: 'verified' } } };
  mocks.detail.mockReturnValue({ data: projectDetail, isLoading: false, isError: false, refetch: vi.fn() });
  render(<Router><PublicProjectPage /></Router>);

  fireEvent.click(screen.getByTestId('button-task-qr-campaign-abc-0'));
  expect(screen.getByTestId('modal-task-qr')).toBeVisible();
  expect(screen.getByTestId('text-task-qr-url')).toHaveTextContent('https://x.com/northstar');
  expect(screen.getByTestId('text-task-qr-notice')).toHaveTextContent('does not complete the task or grant a reward');
  await waitFor(() => expect(screen.getByTestId('img-task-qr')).toHaveAttribute('src', expect.stringContaining('data:image/svg+xml')));
  expect(mocks.complete).not.toHaveBeenCalled();

  fireEvent.click(screen.getByTestId('button-close-task-qr'));
  expect(screen.queryByTestId('modal-task-qr')).not.toBeInTheDocument();
});
