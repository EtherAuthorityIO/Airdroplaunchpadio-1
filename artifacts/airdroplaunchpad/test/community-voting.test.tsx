import { render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import CommunityVotingPage from '../src/components/community-voting';
import { CommunityVotingOwner } from '../src/components/community-voting-owner';

const mocks = vi.hoisted(() => ({
  campaignId: '6e5d2c01-82c8-4a9c-a42a-3c6ca82e5f11',
  signedIn: true,
  ownerData: null as null | {
    campaign: Record<string, unknown>;
  },
  campaign: {
    id: '6e5d2c01-82c8-4a9c-a42a-3c6ca82e5f11',
    projectId: '73b02b14-c13a-4f12-87a7-6b93dd1a1b82',
    projectName: 'Test Project',
    projectDescription: 'A governance test campaign.',
    projectCategory: 'Community',
    projectLogoPath: null,
    projectWebsite: 'https://example.com',
    projectTokenSymbol: 'TST',
    status: 'running',
    startsAt: '2027-01-01T00:00:00.000Z',
    endsAt: '2027-01-04T00:00:00.000Z',
    rewardAllocation: '100',
    rewardPerVote: '1',
    maxRewardedVotes: 100,
    rewardedVotes: 16,
    rewardPoolExhausted: false,
    yesVotes: 12,
    noVotes: 4,
    totalVotes: 16,
    yesVotePercentage: 75,
    noVotePercentage: 25,
    recommendation: 'pending',
    isVotingOpen: false,
    finalResult: null,
    finalizedAt: null,
    chainId: 97,
  },
  invalidateQueries: vi.fn(),
  mutateAsync: vi.fn(),
  refetch: vi.fn(),
}));

vi.mock('@/lib/app-auth', () => ({
  useUser: () => ({ isSignedIn: mocks.signedIn }),
}));

vi.mock('wouter', async (importOriginal) => {
  const actual = await importOriginal<typeof import('wouter')>();
  return {
    ...actual,
    Link: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
    useParams: () => ({ campaignId: mocks.campaignId }),
  };
});

vi.mock('@tanstack/react-query', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-query')>();
  return { ...actual, useQueryClient: () => ({ invalidateQueries: mocks.invalidateQueries }) };
});

vi.mock('@workspace/api-client-react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@workspace/api-client-react')>();
  return {
    ...actual,
    useGetPublicCommunityVotingCampaign: () => ({
      data: mocks.campaign,
      isLoading: false,
      isError: false,
      refetch: mocks.refetch,
    }),
    useListPublicCommunityVotingCampaigns: () => ({
      data: { items: [] },
      isLoading: false,
      isError: false,
      refetch: mocks.refetch,
    }),
    useGetMyCommunityVotingCampaignStatus: () => ({
      data: { wallet: null, vote: null },
      isLoading: false,
      isError: false,
      refetch: mocks.refetch,
    }),
    useCreateCommunityVotingVotePermit: () => ({ mutateAsync: mocks.mutateAsync, isPending: false }),
    useCreateCommunityVotingWalletChallenge: () => ({ mutateAsync: mocks.mutateAsync, isPending: false }),
    useVerifyCommunityVotingWallet: () => ({ mutateAsync: mocks.mutateAsync, isPending: false }),
    useSubmitCommunityVotingVote: () => ({ mutateAsync: mocks.mutateAsync, isPending: false }),
    useGetMyCommunityVotingCampaign: () => ({
      data: mocks.ownerData,
      isLoading: false,
      isError: false,
      refetch: mocks.refetch,
    }),
    useUpdateMyCommunityVotingCampaign: () => ({ mutateAsync: mocks.mutateAsync, isPending: false }),
    useSubmitMyCommunityVotingCampaign: () => ({ mutateAsync: mocks.mutateAsync, isPending: false }),
    useRecordCommunityVotingGasApproval: () => ({ mutateAsync: mocks.mutateAsync, isPending: false }),
    useRecordCommunityVotingRewardReturn: () => ({ mutateAsync: mocks.mutateAsync, isPending: false }),
    useRecordCommunityVotingGasTopUp: () => ({ mutateAsync: mocks.mutateAsync, isPending: false }),
  };
});

beforeEach(() => {
  mocks.signedIn = true;
  mocks.ownerData = {
    campaign: {
      id: mocks.campaignId,
      projectId: '73b02b14-c13a-4f12-87a7-6b93dd1a1b82',
      projectName: 'Test Project',
      status: 'draft',
      startsAt: null,
      endsAt: null,
      rewardAllocation: '0',
      rewardPerVote: '0',
      rewardTokenSymbol: 'TST',
      maxRewardedVotes: null,
      isEnabled: false,
      isPubliclyVisible: false,
      finalResult: null,
      finalizedAt: null,
      reviewReason: null,
      submittedAt: null,
      reviewedAt: null,
      updatedAt: '2026-12-10T00:00:00.000Z',
    },
  };
});

test('public campaign page shows aggregate results and a clear signed-in closed-ballot state', () => {
  render(<CommunityVotingPage />);
  expect(screen.getByTestId('heading-voting-project')).toHaveTextContent('Test Project');
  expect(screen.getByTestId('detail-votes-yes')).toHaveTextContent('12');
  expect(screen.getByTestId('detail-votes-no')).toHaveTextContent('4');
  expect(screen.getByTestId('notice-voting-closed')).toHaveTextContent('owner-funded reward contract');
  expect(screen.queryByTestId('button-cast-yes')).not.toBeInTheDocument();
  expect(screen.getByText(/wallet addresses remain inspectable on-chain/)).toBeInTheDocument();
});

test('owner configures a separate total E-Voting allocation and per-vote amount', () => {
  render(<CommunityVotingOwner projectId="73b02b14-c13a-4f12-87a7-6b93dd1a1b82" />);
  expect(screen.getByText('Set a reward allocation')).toBeInTheDocument();
  expect(screen.getByTestId('input-owner-voting-allocation')).toHaveValue('0');
  expect(screen.getByTestId('input-owner-voting-per-vote')).toHaveValue('0');
  expect(screen.getByText(/does not change ordinary project tasks/)).toBeInTheDocument();
});

test('owner cannot submit before the reward token balance and exact allowance are verified', () => {
  mocks.ownerData = {
    campaign: {
      id: mocks.campaignId,
      projectId: '73b02b14-c13a-4f12-87a7-6b93dd1a1b82',
      projectName: 'Test Project',
      status: 'draft',
      startsAt: null,
      endsAt: null,
      rewardAllocation: '100',
      rewardPerVote: '1',
      rewardTokenSymbol: 'TST',
      maxRewardedVotes: 100,
      isEnabled: false,
      isPubliclyVisible: false,
      finalResult: null,
      finalizedAt: null,
      reviewReason: null,
      submittedAt: null,
      updatedAt: '2026-12-10T00:00:00.000Z',
      gasAccount: {
        id: 'gas-account-test',
        walletAddress: '0x0000000000000000000000000000000000000001',
        walletIdentity: '0x0000000000000000000000000000000000000001',
        balanceWei: '0',
        balanceStatus: 'empty',
        lastCheckedAt: null,
        totalReceivedWei: '0',
        totalGasSpentWei: '0',
        rewardTokenAddress: '0x0000000000000000000000000000000000000002',
        rewardTokenDecimals: 18,
        rewardAllocationRaw: '100000000000000000000',
        rewardPerVoteRaw: '1000000000000000000',
        rewardTokenBalanceRaw: '0',
        rewardTokenAllowanceRaw: '0',
        votingContractAddress: '0x0000000000000000000000000000000000000003',
        approvalGasEstimateWei: '100000000000000',
        remainingRewardRaw: null,
        canReturnRewardRemainder: false,
        fundingStatus: 'insufficient_tokens',
        transactions: [],
      },
    },
  };
  render(<CommunityVotingOwner projectId="73b02b14-c13a-4f12-87a7-6b93dd1a1b82" />);
  expect(screen.getByTestId('status-owner-voting-funding')).toHaveTextContent('Transfer the full token allocation');
  expect(screen.getByTestId('button-submit-owner-voting')).toBeDisabled();
});
