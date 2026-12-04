import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import ReferralDashboard from '../src/components/referral-dashboard';

const referralQuery = vi.hoisted(() => ({ value: null as unknown }));

vi.mock('@workspace/api-client-react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@workspace/api-client-react')>();
  return {
    ...actual,
    useGetReferralDashboard: () => referralQuery.value,
  };
});

test('Airdrop Panelist shows the five levels, live invite link, and truthful reward ledger', () => {
  referralQuery.value = {
    data: {
      referralCode: 'airdroplaunchpadref01',
      totalReferrals: 2,
      levels: [
        { level: 1, referralCount: 1 },
        { level: 2, referralCount: 1 },
        { level: 3, referralCount: 0 },
        { level: 4, referralCount: 0 },
        { level: 5, referralCount: 0 },
      ],
      members: [{ memberCode: 'member-ref-code-01', level: 1, joinedAt: '2026-11-28T00:00:00.000Z' }],
      membersTotal: 2,
      membersHasMore: false,
      rewards: [{
        id: 'reward-1',
        campaignId: 'campaign-1',
        campaignName: 'Launch Campaign',
        referredMemberCode: 'member-ref-code-01',
        level: 1,
        rewardAmount: '50',
        tokenSymbol: 'ALC',
        status: 'accrued',
        createdAt: '2026-11-28T00:00:00.000Z',
      }],
      rewardsTotal: 1,
      rewardsHasMore: false,
      totals: [{ tokenSymbol: 'ALC', accruedAmount: '50' }],
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  };

  render(<ReferralDashboard />);
  expect(screen.getByText('Airdrop Panelist · referral network')).toBeInTheDocument();
  expect((screen.getByTestId('input-referral-link') as HTMLInputElement).value)
    .toContain('ref=airdroplaunchpadref01');
  expect(screen.getByText('50 ALC')).toBeInTheDocument();
  expect(screen.getByText('Not yet transferred')).toBeInTheDocument();
  expect(screen.getByText(/not been paid or transferred/i)).toBeInTheDocument();
  expect(screen.getByText('Level 5')).toBeInTheDocument();
});

test('referral dashboard exposes loading and retry feedback', () => {
  referralQuery.value = { data: undefined, isLoading: true, isError: false, refetch: vi.fn() };
  const { rerender } = render(<ReferralDashboard />);
  expect(screen.getByRole('status', { name: 'Loading referral network' })).toBeInTheDocument();

  referralQuery.value = { data: undefined, isLoading: false, isError: true, refetch: vi.fn() };
  rerender(<ReferralDashboard />);
  expect(screen.getByRole('alert')).toHaveTextContent('Referral data could not load');
  expect(screen.getByTestId('button-retry-referrals')).toBeInTheDocument();
});

test('copy invite action reports its result', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  referralQuery.value = {
    data: {
      referralCode: 'airdroplaunchpadref01',
      totalReferrals: 0,
      levels: [1, 2, 3, 4, 5].map((level) => ({ level, referralCount: 0 })),
      members: [],
      membersTotal: 0,
      membersHasMore: false,
      rewards: [],
      rewardsTotal: 0,
      rewardsHasMore: false,
      totals: [],
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  };
  render(<ReferralDashboard />);
  fireEvent.click(screen.getByTestId('button-copy-referral-link'));
  await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringContaining('ref=airdroplaunchpadref01')));
  expect(await screen.findByText('Referral link copied to clipboard.')).toBeInTheDocument();
});
