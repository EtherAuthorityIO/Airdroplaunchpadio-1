import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import AdminAllProjects from '../src/components/admin-all-projects';

const mocks = vi.hoisted(() => ({ projects: vi.fn(), campaigns: vi.fn(), report: vi.fn(), discovery: vi.fn(), controls: vi.fn(), invalidate: vi.fn() }));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: mocks.invalidate }) }));
vi.mock('@workspace/api-client-react', () => ({
  getListAdminProjectsQueryKey: () => ['/api/admin/projects'],
  getListAdminProjectCampaignsQueryKey: () => ['/api/admin/project-campaigns'],
  useListAdminProjects: mocks.projects,
  useListAdminProjectCampaigns: mocks.campaigns,
  useUpdateAdminProjectDiscoverySettings: () => ({ mutate: mocks.discovery, isPending: false }),
  useUpdateProjectControls: () => ({ mutate: mocks.controls, isPending: false }),
}));
vi.mock('../src/components/admin-project-desk-panel', () => ({
  default: ({ projectId, initialTab, startEditing }: { projectId: string; initialTab: string; startEditing?: boolean }) => <div data-testid="embedded-project-controls">{projectId}/{initialTab}/{String(startEditing ?? false)}</div>,
}));
vi.mock('../src/components/admin-activity-feed', () => ({
  default: ({ projectId }: { projectId: string }) => <div data-testid="filtered-project-activity">{projectId}</div>,
}));
vi.mock('../src/components/admin-discovery-panel', () => ({
  default: ({ projectId }: { projectId: string }) => <div data-testid="embedded-project-publication">{projectId}</div>,
}));

const project = (id: string, name: string) => ({
  id, name, companyName: `${name} Labs`, description: `${name} is building a new decentralized network.`,
  category: 'Infrastructure', logoPath: null, bannerPath: null, projectImages: [],
  network: 'Ethereum', tokenName: `${name} Token`, tokenSymbol: 'NTH', tokenDetails: `${name} token information.`,
  tokenDeployed: false, tokenContractAddress: null, smartContractDetails: 'No contract details.',
  website: 'https://north.example', documentationUrl: null, socialLinks: [], additionalInformation: null, ownerEmail: `${id}@example.test`,
  status: 'approved', isEnabled: true, isLocked: false, isPubliclyVisible: true, isFeatured: false,
  isVerified: false, adminLabels: [], projectDocuments: [{ id: `${id}-doc`, fileName: 'project-brief.pdf', size: 2048 }],
   version: 1, approvedVersion: 1, hasPublishedSnapshot: true, reviewReason: null, updatedAt: '2025-01-01T00:00:00.000Z',
});
beforeEach(() => {
  vi.clearAllMocks();
  mocks.projects.mockReturnValue({ data: { items: [project('north', 'North Protocol'), project('south', 'South Network')] }, isLoading: false, isError: false, refetch: vi.fn() });
  mocks.campaigns.mockReturnValue({ data: { items: [
    { id: 'campaign-north', projectId: 'north', name: 'North Airdrop', status: 'review_pending', isEnabled: true, hasPublishedSnapshot: true, publicDiscoveryStatus: 'running' },
    { id: 'campaign-south', projectId: 'south', name: 'South Airdrop', status: 'approved', isEnabled: true, hasPublishedSnapshot: true, publicDiscoveryStatus: 'inactive' },
    { id: 'campaign-south-upcoming', projectId: 'south', name: 'Upcoming South', status: 'approved', isEnabled: true, hasPublishedSnapshot: true, publicDiscoveryStatus: 'upcoming' },
    { id: 'campaign-south-complete', projectId: 'south', name: 'Completed South', status: 'approved', isEnabled: true, hasPublishedSnapshot: true, publicDiscoveryStatus: 'complete' },
  ] }, isLoading: false, isError: false, refetch: vi.fn() });
});

test('All Projects filters live Admin records and opens the selected project workspace', () => {
  render(<AdminAllProjects />);
  expect(screen.getByTestId('admin-project-row-north')).toBeVisible();
  fireEvent.change(screen.getByTestId('input-admin-project-search'), { target: { value: 'south' } });
  expect(screen.queryByTestId('admin-project-row-north')).not.toBeInTheDocument();
  fireEvent.click(screen.getByTestId('button-open-project-management-south'));
  expect(screen.getByTestId('admin-project-workspace-south')).toBeVisible();
  expect(screen.getByText('Approval status').parentElement).toHaveTextContent('approved');
  expect(screen.getByRole('navigation', { name: 'Project workspace tabs' })).toHaveTextContent('Documents & Verification');
  expect(screen.getByRole('navigation', { name: 'Project workspace tabs' })).not.toHaveTextContent('E-Voting');
});

test('Documents retain submitted filenames without inventing document categories', () => {
  render(<AdminAllProjects />);
  fireEvent.click(screen.getByTestId('button-open-project-management-north'));
  fireEvent.click(screen.getByTestId('project-workspace-tab-documents'));
  expect(screen.getByText('project-brief.pdf')).toBeVisible();
  expect(screen.getByRole('link', { name: 'project-brief.pdf' })).toHaveAttribute('href', '/api/projects/north/documents/0');
  expect(screen.queryByText(/whitepaper|roadmap|pitch deck/i)).not.toBeInTheDocument();
  expect(screen.getByText(/Not marked verified/)).toBeVisible();
});

test('All Projects accepts overview status filters and exposes a clear action', async () => {
  render(<AdminAllProjects />);
  window.dispatchEvent(new CustomEvent('admin:project-filter', { detail: { status: 'approved' } }));
  await waitFor(() => expect(screen.getByTestId('select-admin-project-status')).toHaveValue('approved'));
  expect(screen.getByTestId('admin-project-row-north')).toBeVisible();
  expect(screen.getByTestId('button-clear-project-campaign-filter')).toBeVisible();
  fireEvent.click(screen.getByTestId('button-clear-project-campaign-filter'));
  await waitFor(() => expect(screen.getByTestId('select-admin-project-status')).toHaveValue('all'));
});

test('All Projects filters all four public campaign lifecycle labels through campaign-to-project IDs', () => {
  render(<AdminAllProjects />);
  fireEvent.change(screen.getByTestId('select-admin-project-lifecycle'), { target: { value: 'running' } });
  expect(screen.getByTestId('admin-project-row-north')).toBeVisible();
  expect(screen.queryByTestId('admin-project-row-south')).not.toBeInTheDocument();
  fireEvent.change(screen.getByTestId('select-admin-project-lifecycle'), { target: { value: 'inactive' } });
  expect(screen.queryByTestId('admin-project-row-north')).not.toBeInTheDocument();
  expect(screen.getByTestId('admin-project-row-south')).toBeVisible();
  fireEvent.change(screen.getByTestId('select-admin-project-lifecycle'), { target: { value: 'upcoming' } });
  expect(screen.getByTestId('admin-project-row-south')).toBeVisible();
  fireEvent.change(screen.getByTestId('select-admin-project-lifecycle'), { target: { value: 'completed' } });
  expect(screen.getByTestId('admin-project-row-south')).toBeVisible();
  expect(screen.getByRole('option', { name: 'Upcoming' })).toBeInTheDocument();
  expect(screen.getByRole('option', { name: 'Completed' })).toBeInTheDocument();
});

test('selected project workspace embeds existing edit, campaign and project-filtered activity actions', () => {
  render(<AdminAllProjects />);
  fireEvent.click(screen.getByTestId('button-open-project-management-north'));
  fireEvent.click(screen.getByTestId('project-workspace-tab-information'));
  fireEvent.click(screen.getByTestId('button-edit-project-from-workspace'));
  expect(screen.getByTestId('embedded-project-controls')).toHaveTextContent('north/projects/true');
  fireEvent.click(screen.getByTestId('project-workspace-tab-campaigns'));
  expect(screen.getByTestId('project-campaign-lifecycle-campaign-north')).toHaveTextContent('Approval: review pending · Public lifecycle: running');
  fireEvent.click(screen.getByTestId('button-manage-project-campaigns'));
  expect(screen.getByTestId('embedded-project-controls')).toHaveTextContent('north/campaigns/false');
  fireEvent.click(screen.getByTestId('project-workspace-tab-activity'));
  expect(screen.getByTestId('filtered-project-activity')).toHaveTextContent('north');
});
