import { render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import AdminCampaignReport from '../src/components/admin-campaign-report';

vi.mock('@workspace/api-client-react', () => ({
  getGetAdminCampaignReportQueryKey: () => ['admin-report'],
  useGetAdminCampaignReport: () => ({
    data: {
      generatedAt: '2026-12-01T12:00:00.000Z',
      items: [{
        campaignId: 'campaign-1',
        projectName: 'North Project',
        campaignName: 'Launch campaign',
        approvalStatus: 'approved',
        campaignStatus: 'active',
        network: 'BSC',
        tokenSymbol: 'ALC',
        participants: 5,
        taskCompletions: 4,
        claimAttempts: 2,
        verifiedClaims: 1,
        taskRewardsAllocated: '10',
        referralRewardsAccrued: '2',
        referralRewardsUndistributed: '0',
        totalDepositedTokens: '100',
        totalAllocatedTokens: '20',
        totalDistributedTokens: '10',
        reservedTokens: '5',
        remainingTokens: '65',
        balanceStatus: 'sufficient',
        gasFundingStatus: 'funded',
        lastCheckedAt: '2026-12-01T11:00:00.000Z',
      }],
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
}));

test('campaign report shows existing rows and CSV export action in its dedicated section', () => {
  render(<AdminCampaignReport />);

  expect(screen.getByTestId('section-admin-campaign-report')).toBeInTheDocument();
  expect(screen.getByText('North Project')).toBeInTheDocument();
  expect(screen.getByTestId('button-export-campaign-report')).toBeEnabled();
});
