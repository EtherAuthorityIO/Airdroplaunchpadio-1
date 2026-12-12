import { render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import CommunityVotingPage from '../src/components/community-voting';
import { CommunityVotingOwner } from '../src/components/community-voting-owner';

const mocks = vi.hoisted(() => ({
  campaignId: '6e5d2c01-82c8-4a9c-a42a-3c6ca82e5f11',
  signedIn: true,
  ownerData: null as null | {
    campaign: Record<string, unknown>;
    rewardCampaigns: Array<Record<string, unknown>>;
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
    endsAt: '2027-01-07T00:00:00.000Z',
    minimumParticipation: 25,
    positiveVoteTarget: 10_000,
    yesVotes: 12,
    noVotes: 4,
    totalVotes: 16,
    recommendation: 'minimum_not_met',
    isVotingOpen: false,
    rewardCampaignId: null,
    rewardCampaignName: null,
    rewardTokenSymbol: null,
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
    useSubmitCommunityVotingVote: () => ({ mutateAsync: mocks.mutateAsync, isPending: false }),
    useVerifyCommunityVotingWallet: () => ({ mutateAsync: mocks.mutateAsync, isPending: false }),
    useGetMyCommunityVotingCampaign: () => ({
      data: mocks.ownerData,
      isLoading: false,
      isError: false,
      refetch: mocks.refetch,
    }),
    useUpdateMyCommunityVotingCampaign: () => ({ mutateAsync: mocks.mutateAsync, isPending: false }),
    useSubmitMyCommunityVotingCampaign: () => ({ mutateAsync: mocks.mutateAsync, isPending: false }),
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
      startsAt: '2027-01-01T00:00:00.000Z',
      endsAt: '2027-01-07T00:00:00.000Z',
      rewardCampaignId: null,
      rewardCampaignName: null,
      rewardTokenSymbol: null,
      rewardConfigurationRequired: true,
      minimumParticipation: null,
      positiveVoteTarget: 10_000,
      isEnabled: false,
      isPubliclyVisible: false,
      reviewReason: null,
      submittedAt: null,
      reviewedAt: null,
      updatedAt: '2026-12-10T00:00:00.000Z',
    },
    rewardCampaigns: [{
      id: 'fa3ec982-e579-4931-8f96-02f3174c2833',
      name: 'Project Tasks',
      tokenSymbol: 'TST',
      status: 'approved',
      isEnabled: true,
      startsAt: '2026-12-10T00:00:00.000Z',
      endsAt: '2027-01-07T00:00:00.000Z',
    }],
  };
});

test('public campaign page shows aggregate results and a clear signed-in closed-ballot state', () => {
  render(<CommunityVotingPage />);
  expect(screen.getByTestId('heading-voting-project')).toHaveTextContent('Test Project');
  expect(screen.getByTestId('detail-votes-yes')).toHaveTextContent('12');
  expect(screen.getByTestId('detail-votes-no')).toHaveTextContent('4');
  expect(screen.getByTestId('notice-voting-closed')).toHaveTextContent('not accepting votes right now');
  expect(screen.queryByTestId('button-cast-yes')).not.toBeInTheDocument();
  expect(screen.getByText(/wallet addresses remain inspectable on-chain/)).toBeInTheDocument();
});

test('owner reward configuration follows the saved Admin requirement', () => {
  const requiredView = render(<CommunityVotingOwner projectId="73b02b14-c13a-4f12-87a7-6b93dd1a1b82" />);
  expect(screen.getByText('E-Voting Reward Configuration')).toBeInTheDocument();
  const requiredSelect = screen.getByTestId('select-owner-voting-reward');
  expect(requiredSelect).toBeRequired();
  expect(screen.getByText(/reward campaign required for this listing/)).toBeInTheDocument();
  requiredView.unmount();

  if (!mocks.ownerData) throw new Error('Test owner campaign was not initialized.');
  mocks.ownerData.campaign.rewardConfigurationRequired = false;
  render(<CommunityVotingOwner projectId="73b02b14-c13a-4f12-87a7-6b93dd1a1b82" />);
  expect(screen.getByTestId('select-owner-voting-reward')).not.toBeRequired();
  expect(screen.getByText(/reward campaign optional for this listing/)).toBeInTheDocument();
});
