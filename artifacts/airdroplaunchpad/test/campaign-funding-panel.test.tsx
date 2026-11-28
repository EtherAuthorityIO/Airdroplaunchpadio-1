import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { CampaignFundingPanel } from '../src/components/campaign-funding-panel';

const queryState = vi.hoisted(() => ({
  data: undefined as any,
  isPending: true,
  isError: false,
  isFetching: false,
  refetch: vi.fn(),
}));

vi.mock('@workspace/api-client-react', () => ({
  useGetCampaignFunding: vi.fn(() => queryState),
}));

beforeEach(() => {
  queryState.data = undefined;
  queryState.isPending = true;
  queryState.isError = false;
  queryState.isFetching = false;
  queryState.refetch.mockReset();
});

test('shows backend funding totals and participant capacity when chain balance is available', () => {
  queryState.isPending = false;
  queryState.data = {
    campaignId: 'campaign-1',
    projectId: 'project-1',
    network: 'Ethereum',
    tokenSymbol: 'EXT',
    campaignContractAddress: '0xCampaign',
    tokenContractAddress: '0xToken',
    taskRewardAllocationPerParticipant: '700',
    referralRewardAllocationPerParticipant: '300',
    totalFundingRequiredPerParticipant: '1000',
    reservedTaskRewards: '0',
    accruedReferralLiability: '0',
    reservedTokenBalance: '0',
    totalDepositedTokens: '100000',
    totalAllocatedTokens: '0',
    totalDistributedTokens: '0',
    currentContractTokenBalance: '100000',
    remainingTokenBalance: '100000',
    totalPossibleEligibleUsers: '100',
    monitorStatus: 'connected',
    gasFundingStatus: 'not_applicable',
    balanceSourceStatus: 'connected',
    balanceCheckedAt: '2030-01-01T00:00:00.000Z',
    completedAt: null,
  };

  render(<CampaignFundingPanel campaignId="campaign-1" />);

  expect(screen.getByTestId('status-campaign-funding-campaign-1')).toHaveTextContent('Funded');
  expect(screen.getByText('700 EXT')).toBeInTheDocument();
  expect(screen.getByText('300 EXT')).toBeInTheDocument();
  expect(screen.getByText('1000 EXT')).toBeInTheDocument();
  expect(screen.getByText('100')).toBeInTheDocument();
  expect(screen.getByText('0xCampaign')).toBeInTheDocument();
  expect(screen.getByText('0xToken')).toBeInTheDocument();
});

test('does not invent chain balances or capacity before a network adapter is configured', () => {
  queryState.isPending = false;
  queryState.data = {
    campaignId: 'campaign-1',
    projectId: 'project-1',
    network: 'Ethereum',
    tokenSymbol: 'EXT',
    campaignContractAddress: null,
    tokenContractAddress: '0xToken',
    taskRewardAllocationPerParticipant: '700',
    referralRewardAllocationPerParticipant: '300',
    totalFundingRequiredPerParticipant: '1000',
    reservedTaskRewards: '0',
    accruedReferralLiability: '0',
    reservedTokenBalance: '0',
    totalDepositedTokens: null,
    totalAllocatedTokens: '0',
    totalDistributedTokens: '0',
    currentContractTokenBalance: null,
    remainingTokenBalance: null,
    totalPossibleEligibleUsers: null,
    monitorStatus: 'not_configured',
    gasFundingStatus: 'not_applicable',
    balanceSourceStatus: 'contract_not_attached',
    balanceCheckedAt: null,
    completedAt: null,
  };

  render(<CampaignFundingPanel campaignId="campaign-1" />);

  expect(screen.getByTestId('status-campaign-funding-campaign-1')).toHaveTextContent('Campaign contract not attached');
  expect(screen.getAllByText('Unavailable')).toHaveLength(4);
  expect(screen.getByText('No address attached')).toBeInTheDocument();
  expect(screen.getByText(/Do not transfer tokens until the actual deployment address is verified/)).toBeInTheDocument();
});

test('shows low-balance and owner-paid gas warnings from backend monitor status', () => {
  queryState.isPending = false;
  queryState.data = {
    campaignId: 'campaign-1',
    projectId: 'project-1',
    network: 'Ethereum',
    tokenSymbol: 'EXT',
    campaignContractAddress: '0xCampaign',
    tokenContractAddress: '0xToken',
    taskRewardAllocationPerParticipant: '700',
    referralRewardAllocationPerParticipant: '300',
    totalFundingRequiredPerParticipant: '1000',
    reservedTaskRewards: '0',
    accruedReferralLiability: '0',
    reservedTokenBalance: '0',
    totalDepositedTokens: '500',
    totalAllocatedTokens: '100',
    totalDistributedTokens: '0',
    currentContractTokenBalance: '500',
    remainingTokenBalance: '500',
    totalPossibleEligibleUsers: '0',
    monitorStatus: 'low',
    gasFundingStatus: 'required',
    balanceSourceStatus: 'connected',
    balanceCheckedAt: '2030-01-01T00:00:00.000Z',
    completedAt: null,
  };

  render(<CampaignFundingPanel campaignId="campaign-1" />);

  expect(screen.getByTestId('alert-campaign-balance-low-campaign-1')).toHaveTextContent('Campaign Balance Low');
  expect(screen.getByTestId('alert-campaign-gas-low-campaign-1')).toHaveTextContent('Additional gas fee funding is required');
});

test('shows the exhausted campaign state after automated shutdown', () => {
  queryState.isPending = false;
  queryState.data = {
    campaignId: 'campaign-1',
    projectId: 'project-1',
    network: 'Ethereum',
    tokenSymbol: 'EXT',
    campaignContractAddress: '0xCampaign',
    tokenContractAddress: '0xToken',
    taskRewardAllocationPerParticipant: '700',
    referralRewardAllocationPerParticipant: '300',
    totalFundingRequiredPerParticipant: '1000',
    reservedTaskRewards: '0',
    accruedReferralLiability: '0',
    reservedTokenBalance: '0',
    totalDepositedTokens: '1000',
    totalAllocatedTokens: '1000',
    totalDistributedTokens: '1000',
    currentContractTokenBalance: '0',
    remainingTokenBalance: '0',
    totalPossibleEligibleUsers: '0',
    monitorStatus: 'exhausted',
    gasFundingStatus: 'not_applicable',
    balanceSourceStatus: 'connected',
    balanceCheckedAt: '2030-01-01T00:00:00.000Z',
    completedAt: '2030-01-01T00:00:00.000Z',
  };

  render(<CampaignFundingPanel campaignId="campaign-1" />);

  expect(screen.getByTestId('alert-campaign-balance-exhausted-campaign-1')).toHaveTextContent('moved to Completed Campaigns');
});

test('provides a visible retry when the funding summary fails to load', () => {
  queryState.isPending = false;
  queryState.isError = true;

  render(<CampaignFundingPanel campaignId="campaign-1" />);
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

  expect(queryState.refetch).toHaveBeenCalledOnce();
});
