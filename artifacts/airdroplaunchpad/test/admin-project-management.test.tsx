import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import type { ProjectRecord } from '@workspace/api-client-react';
import AdminProjectManagement from '../src/components/admin-project-management';

const mocks = vi.hoisted(() => ({
  projects: vi.fn(),
  campaigns: vi.fn(),
  updateManagement: vi.fn(),
  archive: vi.fn(),
  review: vi.fn(),
  invalidate: vi.fn(),
  statusHistory: vi.fn(),
}));

vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: mocks.invalidate }),
}));

vi.mock('@workspace/api-client-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@workspace/api-client-react')>()),
  useListAdminProjects: mocks.projects,
  useListAdminProjectCampaigns: mocks.campaigns,
  getListAdminProjectStatusHistoryQueryKey: (projectId: string) => ['project-status-history', projectId],
  useListAdminProjectStatusHistory: mocks.statusHistory,
  useGetAdminProjectListingSettings: () => ({ data: { maxDocumentSizeBytes: 20 * 1024 * 1024, requiredDocuments: ['whitepaper'] }, isLoading: false, isError: false, refetch: vi.fn() }),
  useListProjectRevisionHistory: () => ({ data: { items: [] }, isLoading: false, isError: false, refetch: vi.fn() }),
  useUpdateProjectManagement: () => ({ mutateAsync: mocks.updateManagement, isPending: false }),
  useArchiveProject: () => ({ mutateAsync: mocks.archive, isPending: false }),
  useReviewProject: () => ({ mutateAsync: mocks.review, isPending: false }),
  useUpdateProjectListingSettings: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateProjectReviewStage: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

vi.mock('../src/components/admin-project-desk-panel', () => ({ default: () => <div>Related records</div> }));
vi.mock('../src/components/admin-activity-feed', () => ({ default: () => <div>Project history</div> }));
vi.mock('../src/components/official-campaign-admin', () => ({ default: () => <section data-testid="mock-official-campaign-settings">Official campaign settings content</section> }));

const pendingProject = {
  id: 'pending-id',
  name: 'Pending Project',
  description: 'A submitted project waiting for review.',
  network: 'Ethereum',
  tokenName: 'Pending Token',
  tokenSymbol: 'PND',
  status: 'review_pending',
  reviewStage: 'submitted',
  projectStatus: 'inactive',
  projectStatusOverride: null,
  inactiveReason: null,
  displayOrder: 0,
  ownerEmail: 'owner@example.test',
  ownerRepresentativeName: 'Project Owner',
  ownerContactEmail: 'contact@example.test',
  ownerTelegramHandle: '@pending',
  projectDocuments: [],
  socialLinks: [],
  submittedAt: '2026-12-01T12:00:00.000Z',
  updatedAt: '2026-12-02T12:00:00.000Z',
  createdAt: '2026-12-01T12:00:00.000Z',
  reviewReason: null,
} as unknown as ProjectRecord;

const approvedProject = {
  ...pendingProject,
  id: 'approved-id',
  name: 'Approved Project',
  status: 'approved',
  projectStatus: 'upcoming',
  projectStatusOverride: null,
  displayOrder: 2,
  reviewReason: null,
} as ProjectRecord;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.projects.mockReturnValue({ data: { items: [pendingProject, approvedProject] }, isLoading: false, isError: false, refetch: vi.fn() });
  mocks.campaigns.mockReturnValue({ data: { items: [] }, isLoading: false, isError: false, refetch: vi.fn() });
  mocks.statusHistory.mockReturnValue({ data: { items: [] }, isLoading: false, isError: false, refetch: vi.fn() });
  mocks.updateManagement.mockResolvedValue({});
  mocks.archive.mockResolvedValue({});
  mocks.review.mockResolvedValue({});
});

test('one Admin screen lists submissions without the old publication controls', () => {
  render(<AdminProjectManagement />);

  expect(screen.getByTestId('admin-project-management')).toBeInTheDocument();
  expect(screen.getByText('2 projects · 1 pending')).toBeInTheDocument();
  expect(screen.getByTestId('admin-project-row-pending-id')).toHaveTextContent('Pending Project');
  expect(screen.getByTestId('admin-project-row-approved-id')).toHaveTextContent('Approved Project');
  expect(screen.getByTestId('admin-project-workspace-pending-id')).toHaveTextContent('Pending');
  expect(screen.queryByText(/enable|publish|visibility|verification flag/i)).not.toBeInTheDocument();
});

test('Admin saves a manual project status, reason and rank together', async () => {
  render(<AdminProjectManagement />);
  fireEvent.click(screen.getByTestId('admin-project-row-approved-id'));
  fireEvent.change(screen.getByLabelText('Lifecycle status', { selector: 'select' }), { target: { value: 'inactive' } });
  fireEvent.change(screen.getByLabelText(/Reason for this status change/), { target: { value: 'Paused for maintenance.' } });
  fireEvent.change(screen.getByLabelText('Display rank'), { target: { value: '1' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save status and rank' }));

  await waitFor(() => expect(mocks.updateManagement).toHaveBeenCalledWith({
    projectId: 'approved-id',
    data: {
      projectStatusOverride: 'inactive',
      inactiveReason: 'Paused for maintenance.',
      statusChangeReason: 'Paused for maintenance.',
      displayOrder: 1,
    },
  }));
});

test('Admin status history displays the recorded transition and reason', () => {
  mocks.statusHistory.mockReturnValue({
    data: { items: [{
      id: 'history-1',
      previousStatus: 'upcoming',
      nextStatus: 'running',
      reason: 'Launch window opened.',
      adminUserId: 'admin-test-id',
      createdAt: '2026-12-02T12:00:00.000Z',
    }] },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  });
  render(<AdminProjectManagement />);
  fireEvent.click(screen.getByTestId('admin-project-row-approved-id'));

  expect(screen.getByTestId('project-status-history-entry-history-1')).toHaveTextContent('upcoming → running');
  expect(screen.getByTestId('project-status-history-entry-history-1')).toHaveTextContent('Launch window opened.');
  expect(screen.getByTestId('project-status-history-entry-history-1')).toHaveTextContent('admin-test-id');
});

test('Admin requires a reason for a manual non-inactive lifecycle status', async () => {
  render(<AdminProjectManagement />);
  fireEvent.click(screen.getByTestId('admin-project-row-approved-id'));
  fireEvent.change(screen.getByLabelText('Lifecycle status', { selector: 'select' }), { target: { value: 'running' } });
  const save = screen.getByRole('button', { name: 'Save status and rank' });
  expect(save).toBeDisabled();

  fireEvent.change(screen.getByLabelText(/Reason for this status change/), { target: { value: 'Verified launch schedule.' } });
  fireEvent.click(save);

  await waitFor(() => expect(mocks.updateManagement).toHaveBeenCalledWith(expect.objectContaining({
    projectId: 'approved-id',
    data: expect.objectContaining({ projectStatusOverride: 'running', statusChangeReason: 'Verified launch schedule.' }),
  })));
});

test('Admin confirms safe project removal before archiving', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
  render(<AdminProjectManagement />);
  fireEvent.click(screen.getByTestId('admin-project-row-approved-id'));
  fireEvent.click(screen.getByRole('button', { name: 'Archive project' }));

  expect(confirm).toHaveBeenCalledWith(expect.stringContaining('Campaign, reward, payment, and audit records will be retained.'));
  await waitFor(() => expect(mocks.archive).toHaveBeenCalledWith({ projectId: 'approved-id' }));
  confirm.mockRestore();
});

test('Admin can open official campaign settings from the centralized project management section', async () => {
  render(<AdminProjectManagement />);

  fireEvent.click(screen.getByTestId('button-official-campaign-settings'));

  expect(await screen.findByTestId('mock-official-campaign-settings')).toBeInTheDocument();
});
