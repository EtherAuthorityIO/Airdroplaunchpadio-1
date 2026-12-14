import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, test, vi } from 'vitest';
import ProjectDeskPanel, { CampaignConfigurationForm, ProjectListingForm } from '../src/components/project-desk-panel';

const mocks = vi.hoisted(() => ({
  access: undefined as Record<string, unknown> | undefined,
  projects: { items: [] as unknown[] },
  campaigns: { items: [] as unknown[] },
  estimateCampaignGas: vi.fn(),
  submitCampaignReview: vi.fn(),
  submitProjectPayment: vi.fn(),
  requestOwnerAccess: vi.fn(),
}));

vi.mock('@workspace/api-client-react', () => ({
  getGetDiscoveryConfigQueryKey: () => ['discovery-config'],
  getGetMyProjectAnalyticsQueryKey: (id: string) => ['project-analytics', id],
  getGetMyProjectQueryKey: (id: string) => ['my-project', id],
  getGetProjectListingSettingsQueryKey: () => ['project-listing-settings'],
  getGetProjectOwnerAccessQueryKey: () => ['project-owner-access'],
  getGetProjectPricingCatalogQueryKey: () => ['project-pricing'],
  getListMyProjectPaymentsQueryKey: (id: string) => ['project-payments', id],
  getListMyProjectsQueryKey: () => ['my-projects'],
  getListMyProjectCampaignsQueryKey: (id: string) => ['my-project-campaigns', id],
  useCreateProject: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useCreateProjectCampaign: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useEstimateCampaignGasFunding: () => ({ isPending: false, mutateAsync: mocks.estimateCampaignGas }),
  useGetProjectOwnerAccess: () => ({ data: mocks.access, isLoading: false, isError: false, refetch: vi.fn() }),
  useGetMyProject: () => ({ data: undefined, isLoading: false, isError: false, refetch: vi.fn() }),
  useGetProjectListingSettings: () => ({ data: { maxDocumentSizeBytes: 20 * 1024 * 1024, requiredDocuments: ['whitepaper'] }, isLoading: false, isError: false, refetch: vi.fn() }),
  useGetProjectPricingCatalog: () => ({ data: { plans: [{ planNumber: 1, name: 'Test plan', description: null, priceUsd: '10', displayOrder: 0, paymentMethods: [{ method: { id: 'method-1', label: 'Test method', networkId: 'Ethereum', currencySymbol: 'TST', receivingAddress: 'test-address', instructions: null }, tokenAmount: '10' }] }] }, isLoading: false, isError: false, refetch: vi.fn() }),
  useListMyProjectPayments: () => ({ data: { items: [] }, isLoading: false, isError: false, refetch: vi.fn() }),
  useListMyProjectCampaigns: () => ({ data: mocks.campaigns, isLoading: false, isError: false, refetch: vi.fn() }),
  useListMyProjects: () => ({ data: mocks.projects, isLoading: false, isError: false, refetch: vi.fn() }),
  useGetBlockchainNetworks: () => ({
    data: { items: [{ id: 'network-1', name: 'Ethereum' }] },
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useGetDiscoveryConfig: () => ({ data: { categories: ['DeFi', 'Other'] }, isPending: false, isError: false, refetch: vi.fn() }),
  useGetMyProjectAnalytics: () => ({ data: undefined, isLoading: false, isError: false, refetch: vi.fn() }),
  useRequestProjectAssetUploadUrl: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useRequestProjectOwnerAccess: () => ({ isPending: false, mutate: mocks.requestOwnerAccess }),
  useSubmitProjectCampaignForReview: () => ({ isPending: false, mutate: vi.fn(), mutateAsync: mocks.submitCampaignReview }),
  useSubmitProjectForReview: () => ({ isPending: false, mutate: vi.fn() }),
  useSubmitProjectPayment: () => ({ isPending: false, mutateAsync: mocks.submitProjectPayment }),
  useUpdateMyProject: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useUpdateProjectCampaign: () => ({ isPending: false, mutateAsync: vi.fn() }),
}));

afterEach(() => {
  mocks.access = undefined;
  mocks.projects = { items: [] };
  mocks.campaigns = { items: [] };
  mocks.estimateCampaignGas.mockReset();
  mocks.submitCampaignReview.mockReset();
  mocks.requestOwnerAccess.mockReset();
});

vi.mock('@/components/support-inbox', () => ({ default: () => null }));
vi.mock('@/components/community-voting-owner', () => ({ CommunityVotingOwner: () => null }));

function renderEmptyProjectDesk() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ProjectDeskPanel accessRequestOnly={false} />
    </QueryClientProvider>,
  );
}

test.each(['New project listing', 'Create first listing'])('%s opens the new project form when there are no listings', (buttonName) => {
  renderEmptyProjectDesk();

  fireEvent.click(screen.getByRole('button', { name: buttonName }));

  expect(screen.getByTestId('form-project-listing')).toBeInTheDocument();
  expect(screen.getByTestId('button-project-step-0')).toHaveAttribute('aria-current', 'step');
  expect(screen.queryByTestId('button-save-project')).not.toBeInTheDocument();
});

test('project listing wizard validates each step and submits one complete listing', () => {
  const onSubmit = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><ProjectListingForm onSubmit={onSubmit} /></QueryClientProvider>);

  expect(screen.getByRole('option', { name: 'DeFi' })).toBeInTheDocument();
  fireEvent.change(screen.getByTestId('select-project-category'), { target: { value: 'DeFi' } });
  fireEvent.click(screen.getByTestId('button-project-step-continue'));
  expect(screen.getByTestId('alert-project-form')).toBeVisible();
  expect(screen.getByLabelText('Project name')).toHaveFocus();

  fireEvent.change(screen.getByLabelText('Project name'), { target: { value: 'Meridian Protocol' } });
  fireEvent.change(screen.getByLabelText('Project description'), { target: { value: 'A clear project description that is long enough for review.' } });
  fireEvent.change(screen.getByLabelText('Representative name'), { target: { value: 'Project Representative' } });
  fireEvent.change(screen.getByLabelText('Official contact email'), { target: { value: 'team@meridian.example' } });
  fireEvent.change(screen.getByLabelText('Telegram handle'), { target: { value: '@meridian' } });
  fireEvent.click(screen.getByTestId('button-project-step-continue'));
  expect(screen.getByRole('heading', { name: 'Branding and images' })).toBeVisible();
  fireEvent.click(screen.getByTestId('button-project-step-continue'));
  expect(screen.getByRole('heading', { name: 'Token and contract' })).toBeVisible();

  fireEvent.change(screen.getByLabelText('Token name'), { target: { value: 'Meridian Token' } });
  fireEvent.change(screen.getByLabelText('Token symbol'), { target: { value: 'MRD' } });
  fireEvent.click(screen.getByTestId('checkbox-token-deployed'));
  fireEvent.change(screen.getByLabelText('Contract address'), { target: { value: '0x1234567890abcdef' } });
  fireEvent.change(screen.getByTestId('select-project-network'), { target: { value: 'Ethereum' } });
  fireEvent.change(screen.getByLabelText('Token details'), { target: { value: 'Utility and token distribution details.' } });
  fireEvent.change(screen.getByLabelText('Smart-contract details'), { target: { value: 'Verified contract and review information.' } });
  fireEvent.click(screen.getByTestId('button-project-step-continue'));
  expect(screen.getByRole('heading', { name: 'Listing plan and payment' })).toBeVisible();
  fireEvent.click(screen.getByTestId('button-select-plan-1'));
  fireEvent.change(screen.getByTestId('select-listing-payment-method'), { target: { value: 'method-1' } });
  fireEvent.change(screen.getByTestId('input-listing-transaction-hash'), { target: { value: 'test-transaction-hash' } });
  fireEvent.click(screen.getByTestId('button-project-step-continue'));
  expect(screen.getByRole('heading', { name: 'Project documents' })).toBeVisible();
  const whitepaper = new File(['%PDF-1.7'], 'whitepaper.pdf', { type: 'application/pdf' });
  fireEvent.change(screen.getByTestId('input-project-documents'), { target: { files: [whitepaper] } });
  expect(screen.getByText('whitepaper.pdf')).toBeVisible();
  fireEvent.click(screen.getByTestId('button-project-step-continue'));
  expect(screen.getByRole('heading', { name: 'Official links and submit' })).toBeVisible();

  fireEvent.change(screen.getByLabelText('Official website'), { target: { value: 'https://meridian.example' } });
  fireEvent.change(screen.getByLabelText('Social link 1 URL'), { target: { value: 'https://t.me/meridian' } });
  fireEvent.change(screen.getByLabelText('Social link 2 URL'), { target: { value: 'https://x.com/meridian' } });
  fireEvent.change(screen.getByLabelText('Social link 3 URL'), { target: { value: 'https://youtube.com/@meridian' } });
  fireEvent.change(screen.getByLabelText('Social link 4 URL'), { target: { value: 'https://meridian.example/blog' } });
  expect(screen.getByText('Meridian Protocol')).toBeVisible();
  expect(screen.getByText('https://meridian.example')).toBeVisible();
  expect(screen.getByTestId('button-save-project')).toBeVisible();
  fireEvent.click(screen.getByTestId('button-save-project'));

  expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
    name: 'Meridian Protocol',
    description: 'A clear project description that is long enough for review.',
    category: 'DeFi',
    website: 'https://meridian.example',
    tokenSymbol: 'MRD',
    network: 'Ethereum',
    ownerRepresentativeName: 'Project Representative',
    ownerContactEmail: 'team@meridian.example',
    ownerTelegramHandle: '@meridian',
  }), { logo: null, banner: null, gallery: [], documents: [{ file: whitepaper, role: 'whitepaper' }], tokenLogo: null }, {
    planNumber: 1, paymentMethodId: 'method-1', transactionHash: 'test-transaction-hash', proof: null,
  }, 'submit');
});

test('a pre-launch project can continue without a deployed contract address', () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><ProjectListingForm onSubmit={vi.fn()} /></QueryClientProvider>);
  fireEvent.change(screen.getByLabelText('Project name'), { target: { value: 'Prelaunch Project' } });
  fireEvent.change(screen.getByLabelText('Project description'), { target: { value: 'Project details are long enough to pass review validation.' } });
  fireEvent.change(screen.getByLabelText('Representative name'), { target: { value: 'Project Representative' } });
  fireEvent.change(screen.getByLabelText('Official contact email'), { target: { value: 'team@prelaunch.example' } });
  fireEvent.change(screen.getByLabelText('Telegram handle'), { target: { value: '@prelaunch' } });
  fireEvent.click(screen.getByTestId('button-project-step-continue'));
  fireEvent.click(screen.getByTestId('button-project-step-continue'));
  fireEvent.change(screen.getByLabelText('Token name'), { target: { value: 'Launch Token' } });
  fireEvent.change(screen.getByLabelText('Token symbol'), { target: { value: 'LCH' } });
  fireEvent.change(screen.getByLabelText('Token details'), { target: { value: 'Pre-launch token distribution details.' } });
  fireEvent.change(screen.getByTestId('select-project-network'), { target: { value: 'Ethereum' } });
  fireEvent.change(screen.getByLabelText('Smart-contract details'), { target: { value: 'Contract deployment is not complete yet.' } });
  fireEvent.click(screen.getByTestId('button-project-step-continue'));

  expect(screen.getByRole('heading', { name: 'Listing plan and payment' })).toBeVisible();
  fireEvent.click(screen.getByTestId('button-select-plan-1'));
  fireEvent.change(screen.getByTestId('select-listing-payment-method'), { target: { value: 'method-1' } });
  fireEvent.change(screen.getByTestId('input-listing-transaction-hash'), { target: { value: 'prelaunch-transaction-hash' } });
  fireEvent.click(screen.getByTestId('button-project-step-continue'));
  expect(screen.getByRole('heading', { name: 'Project documents' })).toBeVisible();
  expect(screen.queryByTestId('alert-project-form')).not.toBeInTheDocument();
});

test('campaign review shows the token and real-receipt gas summary before submission', async () => {
  const projectId = '44444444-4444-4444-8444-444444444444';
  const campaignId = '33333333-3333-4333-8333-333333333333';
  const updatedAt = new Date('2030-01-01T00:00:00.000Z');
  mocks.projects = { items: [{
    id: projectId, name: 'Meridian Protocol', status: 'approved', projectStatus: 'running',
    displayOrder: 0, network: 'Ethereum', tokenName: 'Meridian Token', tokenSymbol: 'ALC',
    description: 'A project description for the campaign review test.', isLocked: false,
    logoPath: null, submittedAt: null, ownerContactEmail: 'team@meridian.example', reviewReason: null,
  }] };
  mocks.campaigns = { items: [{
    id: campaignId, projectId, name: 'Launch rewards', network: 'Ethereum', promotionTarget: 2,
    taskTokensRequired: '10', referralTokensRequired: '5', totalTokenRequirement: '15',
    taskRewardPerParticipant: '5', campaignContractAddress: null, status: 'draft', isLocked: false,
    updatedAt,
  }] };
  mocks.estimateCampaignGas.mockResolvedValue({
    network: 'Ethereum', nativeCurrency: 'ETH', averageFeePerTransaction: '0.000021',
    estimatedTransactionCount: 4, totalGasRequirement: '0.0001008',
    dataWindowStart: '2030-01-01T00:00:00.000Z', dataWindowEnd: '2030-01-02T00:00:00.000Z',
    sampledBlockCount: 24, sampledTransactionCount: 240, dataSource: 'PublicNode public RPC',
  });
  mocks.submitCampaignReview.mockResolvedValue({});
  renderEmptyProjectDesk();
  fireEvent.click(screen.getByText('Meridian Protocol'));
  fireEvent.click(screen.getByRole('button', { name: 'Review funding & submit' }));
  expect(screen.getByTestId('dialog-campaign-funding-confirmation')).toBeVisible();
  expect(screen.getByTestId('button-calculate-campaign-gas')).toBeVisible();
  expect(screen.getByTestId('button-confirm-campaign-review')).toBeDisabled();
  fireEvent.click(screen.getByTestId('button-calculate-campaign-gas'));

  expect(await screen.findByTestId('campaign-gas-estimate')).toBeVisible();
  expect(screen.getByTestId('campaign-gas-estimate')).toHaveTextContent('0.000021 ETH');
  expect(screen.getByTestId('campaign-gas-estimate')).toHaveTextContent('0.0001008 ETH');
  expect(screen.getByTestId('dialog-campaign-funding-confirmation')).toHaveTextContent('15 ALC');
  expect(screen.getByTestId('campaign-gas-estimate')).not.toHaveTextContent('20%');

  fireEvent.click(screen.getByTestId('button-confirm-campaign-review'));
  await waitFor(() => expect(mocks.submitCampaignReview).toHaveBeenCalledWith({
    campaignId,
    data: { expectedUpdatedAt: updatedAt },
  }));
  expect(await screen.findByText('Campaign submitted for review.')).toBeVisible();
});

test('new user without an access request sees the complete Project Desk menu and can submit one request', () => {
  mocks.access = { status: 'not_requested', requestId: null, message: null, reviewReason: null, createdAt: null, reviewedAt: null };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><ProjectDeskPanel accessRequestOnly /></QueryClientProvider>);

  expect(screen.getByTestId('section-project-desk')).toBeVisible();
  expect(screen.getByTestId('project-desk-navigation')).toBeVisible();
  for (const tab of ['dashboard', 'projects', 'add_project', 'campaigns', 'evoting', 'rewards', 'activity']) {
    expect(screen.getByTestId(`tab-project-desk-${tab}`)).toBeVisible();
  }
  expect(screen.getByTestId('heading-owner-access-status')).toHaveTextContent('NOT REQUESTED');
  fireEvent.change(screen.getByTestId('input-owner-access-message'), { target: { value: 'Launching our token campaign' } });
  fireEvent.click(screen.getByTestId('button-submit-owner-access'));
  expect(mocks.requestOwnerAccess).toHaveBeenCalledWith({ data: { message: 'Launching our token campaign' } }, expect.anything());
});

test('pending user continues to see the complete Project Desk menu, sees UNDER REVIEW separately, cannot submit duplicates, and has write actions restricted', () => {
  mocks.access = { status: 'pending', requestId: 'req-1', message: 'Launching Q3', reviewReason: null, createdAt: '2026-12-14T10:00:00.000Z', reviewedAt: null };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><ProjectDeskPanel accessRequestOnly /></QueryClientProvider>);

  expect(screen.getByTestId('section-project-desk')).toBeVisible();
  expect(screen.getByTestId('heading-owner-access-status')).toHaveTextContent('UNDER REVIEW');
  expect(screen.getByTestId('status-owner-access-pending')).toHaveTextContent('Your application has been submitted successfully');
  expect(screen.queryByTestId('form-owner-access-request')).not.toBeInTheDocument();

  fireEvent.click(screen.getByTestId('tab-project-desk-dashboard'));
  expect(screen.getByTestId('section-project-desk-dashboard')).toBeVisible();

  fireEvent.click(screen.getByTestId('tab-project-desk-add_project'));
  expect(screen.getByTestId('form-project-listing')).toBeVisible();
  expect(screen.getByTestId('notice-listing-approval-required')).toBeVisible();
  expect(screen.getByTestId('button-save-project-draft')).toBeDisabled();

  fireEvent.click(screen.getByTestId('tab-project-desk-campaigns'));
  expect(screen.getByTestId('notice-campaign-approval-required')).toBeVisible();
  expect(screen.getByTestId('button-save-campaign')).toBeDisabled();

  fireEvent.click(screen.getByTestId('tab-project-desk-evoting'));
  expect(screen.getByTestId('section-project-desk-evoting')).toBeVisible();

  fireEvent.click(screen.getByTestId('tab-project-desk-rewards'));
  expect(screen.getByTestId('section-project-desk-rewards')).toBeVisible();

  fireEvent.click(screen.getByTestId('tab-project-desk-activity'));
  expect(screen.getByTestId('section-project-desk-activity')).toBeVisible();
});

test('rejected user sees Admin review reason with resubmit option while keeping full Project Desk menu', () => {
  mocks.access = { status: 'rejected', requestId: 'req-2', message: 'Old note', reviewReason: 'Please include your official project domain.', createdAt: '2026-12-14T10:00:00.000Z', reviewedAt: '2026-12-14T11:00:00.000Z' };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><ProjectDeskPanel accessRequestOnly /></QueryClientProvider>);

  expect(screen.getByTestId('section-project-desk')).toBeVisible();
  expect(screen.getByTestId('heading-owner-access-status')).toHaveTextContent('NOT APPROVED');
  expect(screen.getByTestId('text-owner-access-review-reason')).toHaveTextContent('Please include your official project domain.');
  expect(screen.getByTestId('button-submit-owner-access')).toHaveTextContent('Resubmit request');
});

test('pending request with an Admin clarification stays unique and routes the user to support', () => {
  mocks.access = { status: 'pending', requestId: 'req-4', message: null, reviewReason: 'Please confirm your official project website.', createdAt: '2026-12-14T10:00:00.000Z', reviewedAt: null };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><ProjectDeskPanel accessRequestOnly /></QueryClientProvider>);

  expect(screen.getByTestId('text-owner-access-clarification')).toHaveTextContent('Please confirm your official project website.');
  expect(screen.queryByTestId('form-owner-access-request')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Open Project Activity & Support/ }));
  expect(screen.getByTestId('section-project-desk-activity')).toBeVisible();
});

test('approving access automatically notifies parent and unlocks authorized actions without another application', async () => {
  mocks.access = { status: 'approved', requestId: 'req-3', message: null, reviewReason: null, createdAt: '2026-12-14T10:00:00.000Z', reviewedAt: '2026-12-14T12:00:00.000Z' };
  const onAccessApproved = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><ProjectDeskPanel accessRequestOnly onAccessApproved={onAccessApproved} /></QueryClientProvider>);

  await waitFor(() => expect(onAccessApproved).toHaveBeenCalledTimes(1));
  expect(screen.queryByTestId('section-project-owner-access')).not.toBeInTheDocument();
  fireEvent.click(screen.getByTestId('tab-project-desk-add_project'));
  expect(screen.getByTestId('button-save-project-draft')).toBeEnabled();
});

test('pending access cannot save a campaign through form submission or section save handlers', () => {
  const onSubmit = vi.fn();
  const onSectionSave = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <CampaignConfigurationForm
        approvalRestricted
        sectionedEdit
        onSubmit={onSubmit}
        onSectionSave={onSectionSave}
      />
    </QueryClientProvider>,
  );

  fireEvent.submit(screen.getByTestId('form-campaign'));
  expect(onSubmit).not.toHaveBeenCalled();
  expect(onSectionSave).not.toHaveBeenCalled();
  expect(screen.getByTestId('alert-campaign-form')).toHaveTextContent('Admin approval');
});
