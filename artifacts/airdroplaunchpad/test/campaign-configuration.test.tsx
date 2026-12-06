import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { CampaignConfigurationForm, ProjectListingForm } from '../src/components/project-desk-panel';

const networkNames = vi.hoisted(() => [
  'Ethereum', 'Solana', 'Base', 'TRON', 'BNB Smart Chain', 'Hyperliquid', 'Bitcoin',
  'Arbitrum One', 'Robinhood', 'Monad', 'Polygon PoS', 'Ink', 'Avalanche', 'Stellar', 'NEAR Protocol',
]);

vi.mock('@workspace/api-client-react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@workspace/api-client-react')>();
  return {
    ...actual,
    useGetBlockchainNetworks: () => ({
      data: { items: networkNames.map((name, index) => ({ id: `network-${index}`, name })) },
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    }),
    useGetDiscoveryConfig: () => ({
      data: { categories: [] },
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    }),
  };
});

const initial = {
  name: 'Launch campaign',
  description: 'Complete the listed actions to qualify for the campaign rewards.',
  startsAt: '2030-01-01T00:00:00.000Z',
  endsAt: '2030-02-01T00:00:00.000Z',
  network: 'Ethereum',
  airdropType: 'mainnet' as const,
  referralRewardAmount: '250',
  tasks: [
    { id: 'task-one', type: 'telegram_channel' as const, name: 'Join Telegram', instructions: 'Join the channel.', url: 'https://t.me/example', rewardAmount: '0.1', required: true },
    { id: 'task-two', type: 'daily_tapping' as const, name: 'Daily tap', instructions: 'Tap once each day.', url: null, rewardAmount: '0.200000000000000001', required: false },
  ],
  referralRewardDetails: 'No referral rewards are offered.',
  tokenDistributionDetails: 'Rewards follow campaign distribution terms.',
  gasPayer: 'project_owner' as const,
  campaignContractAddress: null,
};

test('campaign setup automatically sums task rewards at full token precision', () => {
  render(<CampaignConfigurationForm initial={initial} tokenSymbol="ALC" onSubmit={vi.fn()} />);
  expect(screen.getByTestId('total-task-reward')).toHaveTextContent('0.300000000000000001 ALC');
  expect(screen.getAllByRole('option', { name: 'daily tapping' })).toHaveLength(2);
  expect(screen.getByTestId('select-campaign-network').querySelectorAll('option')).toHaveLength(16);
  expect(screen.getByTestId('select-campaign-network')).toHaveValue('Ethereum');

  fireEvent.change(screen.getByLabelText('Task 1 reward'), { target: { value: '0.3' } });
  expect(screen.getByTestId('total-task-reward')).toHaveTextContent('0.500000000000000001 ALC');

  fireEvent.change(screen.getByLabelText('Task 2 reward'), { target: { value: 'not-a-number' } });
  expect(screen.getByTestId('total-task-reward')).toHaveTextContent('Enter valid rewards');
});

test('campaign setup shows the equal referral allocation for all five levels', () => {
  render(<CampaignConfigurationForm initial={initial} tokenSymbol="ALC" onSubmit={vi.fn()} />);
  expect(screen.getByLabelText('Referral allocation per qualified participant')).toHaveValue('250');
  expect(screen.getByTestId('referral-split-preview')).toHaveTextContent('250');
  for (let level = 1; level <= 5; level += 1) {
    expect(screen.getByText(`Level ${level}`)).toBeInTheDocument();
  }
  expect(screen.getAllByText('50 ALC').length).toBeGreaterThanOrEqual(5);
});

test('campaign setup saves a supported network and optional contract address', () => {
  const onSubmit = vi.fn();
  render(<CampaignConfigurationForm initial={initial} tokenSymbol="ALC" onSubmit={onSubmit} />);
  fireEvent.change(screen.getByTestId('select-campaign-network'), { target: { value: 'Base' } });
  fireEvent.change(screen.getByTestId('input-campaign-contract-address'), { target: { value: '0x1234' } });
  fireEvent.submit(screen.getByTestId('form-campaign'));

  expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
    network: 'Base',
    campaignContractAddress: '0x1234',
    referralRewardAmount: '250',
  }));
});

test('campaign setup stores no invented contract address when none is attached', () => {
  const onSubmit = vi.fn();
  render(<CampaignConfigurationForm initial={initial} tokenSymbol="ALC" onSubmit={onSubmit} />);
  fireEvent.submit(screen.getByTestId('form-campaign'));
  expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
    campaignContractAddress: null,
  }));
});

test('missing airdrop type explains the required choice and saves after selecting it', () => {
  const onSubmit = vi.fn();
  render(<CampaignConfigurationForm initial={{ ...initial, airdropType: null }} onSubmit={onSubmit} />);
  const type = screen.getByRole('combobox', { name: 'Airdrop type' });
  expect(type).toHaveValue('');
  fireEvent.submit(screen.getByTestId('form-campaign'));
  expect(onSubmit).not.toHaveBeenCalled();
  expect(type).toHaveFocus();
  expect(screen.getByTestId('alert-campaign-form')).toHaveTextContent('Choose Testnet or Mainnet');
  fireEvent.change(type, { target: { value: 'testnet' } });
  expect(type).toBeValid();
  fireEvent.submit(screen.getByTestId('form-campaign'));
  expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ airdropType: 'testnet' }));
});

test('native airdrop type validation shows an actionable inline message', () => {
  render(<CampaignConfigurationForm onSubmit={vi.fn()} />);
  fireEvent.invalid(screen.getByRole('combobox', { name: 'Airdrop type' }));
  expect(screen.getByTestId('alert-campaign-form')).toHaveTextContent('Choose Testnet or Mainnet');
});

test('invalid campaign dates focus the relevant field and expose a copyable validation message', () => {
  const onSubmit = vi.fn();
  render(<CampaignConfigurationForm initial={initial} tokenSymbol="ALC" onSubmit={onSubmit} />);
  const endDate = screen.getByLabelText('Ends');
  fireEvent.change(endDate, { target: { value: '2029-12-01T00:00' } });
  fireEvent.submit(screen.getByTestId('form-campaign'));

  expect(onSubmit).not.toHaveBeenCalled();
  expect(endDate).toHaveFocus();
  expect(screen.getByTestId('alert-campaign-form')).toHaveTextContent('The end must be later than the start');
  expect(screen.getByRole('button', { name: 'Copy details' })).toBeInTheDocument();
});

test('an empty campaign task list directs the owner to add a task', () => {
  const onSubmit = vi.fn();
  render(<CampaignConfigurationForm initial={{ ...initial, tasks: [] }} tokenSymbol="ALC" onSubmit={onSubmit} />);
  fireEvent.submit(screen.getByTestId('form-campaign'));

  expect(onSubmit).not.toHaveBeenCalled();
  expect(screen.getByTestId('button-add-campaign-task')).toHaveFocus();
  expect(screen.getByTestId('alert-campaign-form')).toHaveTextContent('Add at least one complete campaign task');
});

test('invalid project social links focus the URL field and show a copyable message', () => {
  render(<ProjectListingForm onSubmit={vi.fn()} />);
  fireEvent.click(screen.getByTestId('button-add-social-link'));
  fireEvent.change(screen.getByLabelText('Social link 1 label'), { target: { value: 'X' } });
  const socialUrl = screen.getByLabelText('Social link 1 URL');
  fireEvent.change(socialUrl, { target: { value: 'not-a-complete-url' } });
  fireEvent.submit(screen.getByTestId('form-project-listing'));

  expect(socialUrl).toHaveFocus();
  expect(screen.getByTestId('alert-project-form')).toHaveTextContent('complete https:// or http:// address');
  expect(screen.getByRole('button', { name: 'Copy details' })).toBeInTheDocument();
});
