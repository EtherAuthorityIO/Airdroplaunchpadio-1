import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import AdminProjectDeskPanel from '../src/components/admin-project-desk-panel';

const mocks = vi.hoisted(() => ({
  requests: vi.fn(),
  projects: vi.fn(),
  campaigns: vi.fn(),
  mutate: vi.fn(),
  mutateAsync: vi.fn(),
}));

vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));

vi.mock('@workspace/api-client-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@workspace/api-client-react')>()),
  useListAdminProjectOwnerRequests: mocks.requests,
  useListAdminProjects: mocks.projects,
  useListAdminProjectCampaigns: mocks.campaigns,
  useDecideProjectOwnerRequest: () => ({ mutate: mocks.mutate, mutateAsync: mocks.mutateAsync, isPending: false }),
  useAdminUpdateProject: () => ({ mutate: mocks.mutate, mutateAsync: mocks.mutateAsync, isPending: false }),
  useRequestProjectAssetUploadUrl: () => ({ mutate: mocks.mutate, mutateAsync: mocks.mutateAsync, isPending: false }),
  useReviewProject: () => ({ mutate: mocks.mutate, mutateAsync: mocks.mutateAsync, isPending: false }),
  useUpdateProjectControls: () => ({ mutate: mocks.mutate, mutateAsync: mocks.mutateAsync, isPending: false }),
  useAdminUpdateProjectCampaign: () => ({ mutate: mocks.mutate, mutateAsync: mocks.mutateAsync, isPending: false }),
  useReviewProjectCampaign: () => ({ mutate: mocks.mutate, mutateAsync: mocks.mutateAsync, isPending: false }),
  useUpdateProjectCampaignControls: () => ({ mutate: mocks.mutate, mutateAsync: mocks.mutateAsync, isPending: false }),
}));

vi.mock('../src/components/project-desk-panel', () => ({
  CampaignConfigurationForm: () => null,
  ProjectListingForm: () => null,
}));

const draftCampaign = {
  id: 'draft-campaign',
  projectId: 'project-1',
  name: 'Draft campaign',
  description: 'A draft campaign without an approved public snapshot.',
  startsAt: '2035-01-01T00:00:00.000Z',
  endsAt: '2035-02-01T00:00:00.000Z',
  network: 'Ethereum',
  airdropType: 'mainnet',
  campaignContractAddress: null,
  tasks: [],
  referralRewardAmount: '0',
  referralRewardDetails: null,
  tokenDistributionDetails: 'Distribution information for the campaign.',
  gasPayer: 'project_owner',
  status: 'draft',
  isEnabled: false,
  isLocked: false,
  hasPublishedSnapshot: false,
  statusOverride: null,
  isPinned: false,
  displayOrder: 0,
  adminLabels: [],
  reviewReason: null,
  createdAt: '2034-01-01T00:00:00.000Z',
  updatedAt: '2034-01-01T00:00:00.000Z',
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requests.mockReturnValue({ data: { items: [] }, isLoading: false, isError: false, refetch: vi.fn() });
  mocks.projects.mockReturnValue({ data: { items: [] }, isLoading: false, isError: false, refetch: vi.fn() });
  mocks.campaigns.mockReturnValue({ data: { items: [draftCampaign] }, isLoading: false, isError: false, refetch: vi.fn() });
});

test('Admin blocks enabling unpublished drafts but permits campaigns with an approved snapshot', () => {
  const { rerender } = render(<AdminProjectDeskPanel />);
  fireEvent.click(screen.getByRole('button', { name: /Campaign setups/i }));

  const draftEnable = screen.getByRole('button', { name: 'Enable campaign' });
  expect(draftEnable).toBeDisabled();
  expect(screen.getByText('Submit this campaign for Admin review and approval before enabling it.')).toBeVisible();
  fireEvent.click(draftEnable);
  expect(mocks.mutate).not.toHaveBeenCalled();

  mocks.campaigns.mockReturnValue({
    data: { items: [{ ...draftCampaign, status: 'review_pending' }] },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  });
  rerender(<AdminProjectDeskPanel />);
  expect(screen.getByRole('button', { name: 'Enable campaign' })).toBeDisabled();
  expect(screen.getByText('This submitted campaign must be approved before enabling it.')).toBeVisible();

  mocks.campaigns.mockReturnValue({
    data: { items: [{ ...draftCampaign, status: 'review_pending', hasPublishedSnapshot: true }] },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  });
  rerender(<AdminProjectDeskPanel />);
  expect(screen.getByRole('button', { name: 'Enable campaign' })).toBeEnabled();
  expect(screen.queryByText('This submitted campaign must be approved before enabling it.')).not.toBeInTheDocument();
});

test('Admin can request project corrections with a required note instead of rejecting the listing', async () => {
  const project = {
    id: 'project-1',
    name: 'Meridian Protocol',
    description: 'A project submitted for Admin review.',
    network: 'Ethereum',
    tokenName: 'Meridian Token',
    tokenSymbol: 'MRD',
    status: 'review_pending',
    isEnabled: false,
    isLocked: false,
    isPubliclyVisible: false,
    isFeatured: false,
    isVerified: false,
    adminLabels: [],
    ownerEmail: 'owner@meridian.test',
    submittedAt: '2026-01-10T12:00:00.000Z',
    logoPath: 'projects/meridian/logo.png',
    reviewReason: null,
    version: 2,
    approvedVersion: 1,
    projectDocuments: [],
  };
  mocks.projects.mockReturnValue({ data: { items: [project] }, isLoading: false, isError: false, refetch: vi.fn() });
  mocks.mutateAsync.mockResolvedValue({});
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
  render(<AdminProjectDeskPanel />);

  fireEvent.click(screen.getByRole('button', { name: /Project listings/i }));
  expect(screen.getByRole('heading', { name: 'Meridian Protocol' })).toBeVisible();
  expect(screen.getByText('owner@meridian.test')).toBeVisible();
  expect(screen.getByText(/Submitted/)).toBeVisible();
  expect(screen.getByAltText('Meridian Protocol logo')).toHaveAttribute('src', '/api/projects/project-1/assets/logo');
  expect(screen.getByText('review pending')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Request changes' }));
  expect(screen.getByRole('heading', { name: 'Request corrections' })).toBeVisible();
  expect(screen.getByText('A review note is required for this decision.')).toBeVisible();
  fireEvent.change(screen.getByLabelText(/Review note/i), { target: { value: 'Add a link to the audit report.' } });
  fireEvent.click(screen.getByRole('button', { name: 'Confirm changes requested' }));

  expect(mocks.mutateAsync).toHaveBeenCalledWith({
    projectId: 'project-1',
    data: { decision: 'request_changes', reason: 'Add a link to the audit report.' },
  });
  confirm.mockRestore();
});
