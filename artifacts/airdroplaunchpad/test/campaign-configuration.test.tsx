import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import type { ProjectCampaignInput, ProjectCampaignPatch, ProjectCampaignRecord } from '@workspace/api-client-react';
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
    useGetProjectListingSettings: () => ({ data: { maxDocumentSizeBytes: 20 * 1024 * 1024, requiredDocuments: ['whitepaper'] }, isLoading: false, isError: false, refetch: vi.fn() }),
    useGetProjectPricingCatalog: () => ({ data: { plans: [{ planNumber: 1, name: 'Test plan', description: null, priceUsd: '10', displayOrder: 0, paymentMethods: [{ method: { id: 'test-method', label: 'Test method', networkId: 'network-0', currencySymbol: 'TST', receivingAddress: 'test-address', instructions: null }, tokenAmount: '10' }] }] }, isLoading: false, isError: false, refetch: vi.fn() }),
    useListMyProjectPayments: () => ({ data: { items: [] }, isLoading: false, isError: false, refetch: vi.fn() }),
  };
});

const initial = {
  name: 'Launch campaign',
  description: 'Complete the listed actions to qualify for the campaign rewards.',
  startsAt: '2030-01-01T00:00:00.000Z',
  endsAt: '2030-02-01T00:00:00.000Z',
  network: 'Ethereum',
  promotionTarget: 10000,
  airdropType: 'mainnet' as const,
  referralRewardAmount: '250',
  tasks: [
    { id: '11111111-1111-4111-8111-111111111111', type: 'telegram_channel' as const, name: 'Join Telegram', instructions: 'Join the channel.', url: 'https://t.me/example', rewardAmount: '0.1', required: true },
    { id: '22222222-2222-4222-8222-222222222222', type: 'daily_tapping' as const, name: 'Daily tap', instructions: 'Tap once each day.', url: null, rewardAmount: '0.200000000000000001', required: false },
  ],
  referralRewardDetails: 'No referral rewards are offered.',
  tokenDistributionDetails: 'Rewards follow campaign distribution terms.',
  gasPayer: 'user' as const,
  campaignContractAddress: null,
};

function asCampaignRecord(campaign: ProjectCampaignInput, tasks = campaign.tasks): ProjectCampaignRecord {
  return {
    ...campaign,
    tasks,
    id: '33333333-3333-4333-8333-333333333333',
    projectId: '44444444-4444-4444-8444-444444444444',
    tokenSymbol: 'ALC',
    status: 'review_pending',
    isEnabled: true,
    isLocked: false,
    statusOverride: null,
    isPinned: false,
    displayOrder: 0,
    adminLabels: [],
    reviewReason: null,
    createdAt: '2030-01-01T00:00:00.000Z',
    updatedAt: '2030-01-01T00:00:00.000Z',
  } as ProjectCampaignRecord;
}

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

test('campaign funding summary multiplies rewards exactly by the promotion target', () => {
  render(<CampaignConfigurationForm initial={initial} tokenSymbol="ALC" onSubmit={vi.fn()} />);
  expect(screen.getByTestId('campaign-gas-network-coverage')).toHaveTextContent('Ethereum, Base');
  const summary = screen.getByTestId('campaign-token-funding-summary');
  expect(summary).toHaveTextContent('10,000');
  expect(summary).toHaveTextContent('3000.00000000000001 ALC');
  expect(summary).toHaveTextContent('2500000 ALC');
  expect(summary).toHaveTextContent('2503000.00000000000001 ALC');

  fireEvent.change(screen.getByTestId('input-promotion-target'), { target: { value: '2' } });
  expect(summary).toHaveTextContent('0.600000000000000002 ALC');
  expect(summary).toHaveTextContent('500 ALC');
  expect(summary).toHaveTextContent('500.600000000000000002 ALC');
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

test('new campaign creation still submits the complete required configuration', () => {
  const onSubmit = vi.fn();
  render(<CampaignConfigurationForm onSubmit={onSubmit} />);
  fireEvent.change(screen.getByLabelText('Campaign name'), { target: { value: 'New launch campaign' } });
  fireEvent.change(screen.getByTestId('select-campaign-network'), { target: { value: 'Ethereum' } });
  fireEvent.change(screen.getByRole('combobox', { name: 'Airdrop type' }), { target: { value: 'mainnet' } });
  fireEvent.change(screen.getByLabelText('Campaign description'), {
    target: { value: 'Complete the listed actions to qualify for the new campaign rewards.' },
  });
  fireEvent.change(screen.getByLabelText('Starts'), { target: { value: '2030-01-01T00:00' } });
  fireEvent.change(screen.getByLabelText('Ends'), { target: { value: '2030-02-01T00:00' } });
  fireEvent.click(screen.getByTestId('button-add-campaign-task'));
  fireEvent.change(screen.getByLabelText('Task 1 name'), { target: { value: 'Join Telegram' } });
  fireEvent.change(screen.getByLabelText('Task 1 instructions'), { target: { value: 'Join the official channel and read the campaign details.' } });
  fireEvent.change(screen.getByLabelText('Task 1 link'), { target: { value: 'https://t.me/newlaunch' } });
  fireEvent.change(screen.getByLabelText('Task 1 reward'), { target: { value: '12.5' } });
  fireEvent.change(screen.getByTestId('input-promotion-target'), { target: { value: '2500' } });
  fireEvent.change(screen.getByLabelText('Referral allocation per qualified participant'), { target: { value: '5' } });
  fireEvent.change(screen.getByLabelText('Token distribution details'), {
    target: { value: 'Tokens are distributed after the campaign closes.' },
  });
  expect(screen.getByTestId('gas-payer-model')).toHaveTextContent('Participants sign claims with their own wallet and pay network gas.');
  fireEvent.submit(screen.getByTestId('form-campaign'));

  expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
    name: 'New launch campaign',
    network: 'Ethereum',
    airdropType: 'mainnet',
    tasks: [expect.objectContaining({ name: 'Join Telegram', rewardAmount: '12.5' })],
    referralRewardAmount: '5',
    promotionTarget: 2500,
    tokenDistributionDetails: 'Tokens are distributed after the campaign closes.',
    gasPayer: 'user',
  }));
});

test('Admin can save only changed campaign information when a legacy airdrop type is missing', async () => {
  const legacy = { ...initial, airdropType: null };
  const onSectionSave = vi.fn(async (patch: ProjectCampaignPatch) => asCampaignRecord(legacy, patch.tasks ?? legacy.tasks));
  render(<CampaignConfigurationForm initial={legacy} sectionedEdit onSectionSave={onSectionSave} onSubmit={vi.fn()} />);

  fireEvent.change(screen.getByLabelText('Campaign name'), { target: { value: 'Updated launch campaign' } });
  fireEvent.click(screen.getByTestId('button-save-campaign-information'));

  await waitFor(() => expect(onSectionSave).toHaveBeenCalledTimes(1));
  expect(onSectionSave).toHaveBeenCalledWith({ name: 'Updated launch campaign' });
});

test('legacy owner-sponsored campaigns can be updated to participant-paid gas', async () => {
  const legacy = { ...initial, gasPayer: 'project_owner' as const };
  const onSectionSave = vi.fn(async (patch: ProjectCampaignPatch) => asCampaignRecord({ ...legacy, gasPayer: 'user' }, patch.tasks ?? legacy.tasks));
  render(<CampaignConfigurationForm initial={legacy} sectionedEdit onSectionSave={onSectionSave} onSubmit={vi.fn()} />);

  expect(screen.getByTestId('gas-payer-model')).toHaveTextContent('Owner-sponsored gas is not enabled.');
  fireEvent.click(screen.getByTestId('button-save-campaign-rewards'));

  await waitFor(() => expect(onSectionSave).toHaveBeenCalledWith({ gasPayer: 'user' }));
});

test('Admin can edit and add tasks without resending campaign information or reward settings', async () => {
  const legacy = { ...initial, airdropType: null };
  const onSectionSave = vi.fn(async (patch: ProjectCampaignPatch) => {
    const tasks = (patch.tasks ?? legacy.tasks).map((task, index) => ({
      ...task,
      id: task.id ?? `55555555-5555-4555-8555-${String(index + 1).padStart(12, '0')}`,
    }));
    return asCampaignRecord(legacy, tasks);
  });
  render(<CampaignConfigurationForm initial={legacy} sectionedEdit onSectionSave={onSectionSave} onSubmit={vi.fn()} />);

  fireEvent.change(screen.getByLabelText('Task 1 instructions'), { target: { value: 'Join the channel and read the pinned campaign instructions.' } });
  fireEvent.click(screen.getByTestId('button-add-campaign-task'));
  fireEvent.change(screen.getByLabelText('Task 3 name'), { target: { value: 'Visit project site' } });
  fireEvent.change(screen.getByLabelText('Task 3 instructions'), { target: { value: 'Visit the project website and review its overview.' } });
  fireEvent.change(screen.getByLabelText('Task 3 link'), { target: { value: 'https://example.org' } });
  fireEvent.change(screen.getByLabelText('Task 3 reward'), { target: { value: '3.5' } });
  fireEvent.click(screen.getByTestId('button-save-campaign-tasks'));

  await waitFor(() => expect(onSectionSave).toHaveBeenCalledTimes(1));
  const patch = onSectionSave.mock.calls[0]?.[0];
  expect(Object.keys(patch)).toEqual(['tasks']);
  expect(patch.tasks).toHaveLength(3);
  expect(patch.tasks?.[0]).toEqual(expect.objectContaining({
    id: initial.tasks[0]?.id,
    name: 'Join Telegram',
    instructions: 'Join the channel and read the pinned campaign instructions.',
  }));
  expect(patch.tasks?.[1]?.id).toBe(initial.tasks[1]?.id);
  expect(patch.tasks?.[2]).toEqual(expect.objectContaining({ name: 'Visit project site', rewardAmount: '3.5' }));
  expect(patch.tasks?.[2]).not.toHaveProperty('id');
});

test('Admin can save reward settings without resending task or campaign information', async () => {
  const onSectionSave = vi.fn(async (patch: ProjectCampaignPatch) => asCampaignRecord(initial));
  render(<CampaignConfigurationForm initial={initial} sectionedEdit onSectionSave={onSectionSave} onSubmit={vi.fn()} />);

  fireEvent.change(screen.getByLabelText('Referral allocation per qualified participant'), { target: { value: '400' } });
  fireEvent.click(screen.getByTestId('button-save-campaign-rewards'));

  await waitFor(() => expect(onSectionSave).toHaveBeenCalledTimes(1));
  expect(onSectionSave).toHaveBeenCalledWith({ referralRewardAmount: '400' });
});

test('Admin task deletion requires confirmation and saves the remaining task IDs', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
  const onSectionSave = vi.fn(async (patch: ProjectCampaignPatch) => asCampaignRecord(initial, patch.tasks ?? initial.tasks));
  render(<CampaignConfigurationForm initial={initial} sectionedEdit onSectionSave={onSectionSave} onSubmit={vi.fn()} />);

  fireEvent.click(screen.getByTestId('button-remove-campaign-task-0'));
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText('Task 1 name')).toHaveValue('Daily tap');
  expect(screen.queryByLabelText('Task 2 name')).not.toBeInTheDocument();
  fireEvent.click(screen.getByTestId('button-save-campaign-tasks'));

  await waitFor(() => expect(onSectionSave).toHaveBeenCalledTimes(1));
  expect(onSectionSave).toHaveBeenCalledWith({
    tasks: [expect.objectContaining({ id: initial.tasks[1]?.id, name: 'Daily tap' })],
  });
  confirm.mockRestore();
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

test('Community E-Voting appears first without becoming an ordinary campaign task', () => {
  render(<CampaignConfigurationForm initial={{ ...initial, tasks: [] }} tokenSymbol="ALC" onSubmit={vi.fn()} />);
  const eVoting = screen.getByTestId('default-community-voting-task');
  const socialTasks = screen.getByText('Social Media Airdrop Tasks');
  expect(eVoting).toHaveTextContent('Community E-Voting Reward');
  expect(eVoting.compareDocumentPosition(socialTasks) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByText(/No tasks yet/)).toBeInTheDocument();
  expect(screen.queryByTestId('select-task-type-0')).not.toBeInTheDocument();
});

test('invalid project social links focus the URL field and show a copyable message', () => {
  render(<ProjectListingForm onSubmit={vi.fn()} />);
  const socialUrl = screen.getByLabelText('Social link 2 URL');
  fireEvent.change(socialUrl, { target: { value: 'not-a-complete-url' } });
  fireEvent.change(screen.getByLabelText('Project name'), { target: { value: 'Meridian Protocol' } });
  fireEvent.change(screen.getByLabelText('Project description'), { target: { value: 'A project description with enough detail to pass the wizard.' } });
  fireEvent.change(screen.getByLabelText('Representative name'), { target: { value: 'Project Representative' } });
  fireEvent.change(screen.getByLabelText('Official contact email'), { target: { value: 'team@meridian.example' } });
  fireEvent.change(screen.getByLabelText('Telegram handle'), { target: { value: '@meridian' } });
  fireEvent.click(screen.getByTestId('button-project-step-continue'));
  fireEvent.click(screen.getByTestId('button-project-step-continue'));
  fireEvent.change(screen.getByLabelText('Token name'), { target: { value: 'Meridian Token' } });
  fireEvent.change(screen.getByLabelText('Token symbol'), { target: { value: 'MRD' } });
  fireEvent.change(screen.getByTestId('select-project-network'), { target: { value: 'Ethereum' } });
  fireEvent.change(screen.getByLabelText('Token details'), { target: { value: 'Token details for this project.' } });
  fireEvent.change(screen.getByLabelText('Smart-contract details'), { target: { value: 'Contract details for this project.' } });
  fireEvent.click(screen.getByTestId('button-project-step-continue'));
  fireEvent.click(screen.getByTestId('button-select-plan-1'));
  fireEvent.change(screen.getByTestId('select-listing-payment-method'), { target: { value: 'test-method' } });
  fireEvent.change(screen.getByTestId('input-listing-transaction-hash'), { target: { value: 'test-transaction-hash' } });
  fireEvent.click(screen.getByTestId('button-project-step-continue'));
  const whitepaper = new File(['%PDF-1.7'], 'whitepaper.pdf', { type: 'application/pdf' });
  fireEvent.change(screen.getByTestId('input-project-documents'), { target: { files: [whitepaper] } });
  fireEvent.click(screen.getByTestId('button-project-step-continue'));
  fireEvent.change(screen.getByLabelText('Official website'), { target: { value: 'https://meridian.example' } });
  fireEvent.change(screen.getByLabelText('Social link 1 URL'), { target: { value: 'https://t.me/meridian' } });
  fireEvent.change(screen.getByLabelText('Social link 3 URL'), { target: { value: 'https://youtube.com/@meridian' } });
  fireEvent.change(screen.getByLabelText('Social link 4 URL'), { target: { value: 'https://meridian.example/blog' } });
  fireEvent.submit(screen.getByTestId('form-project-listing'));

  expect(socialUrl).toHaveFocus();
  expect(screen.getByTestId('alert-project-form')).toHaveTextContent('complete https:// or http:// address');
  expect(screen.getByRole('button', { name: 'Copy details' })).toBeInTheDocument();
});
