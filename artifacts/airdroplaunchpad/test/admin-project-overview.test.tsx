import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import AdminProjectOverview from '../src/components/admin-project-overview';

vi.mock('@workspace/api-client-react', () => ({
  getListAdminProjectsQueryKey: () => ['/api/admin/projects'],
  getListAdminProjectCampaignsQueryKey: () => ['/api/admin/project-campaigns'],
  useListAdminProjects: () => ({ data: { items: [
    { id: 'p1', status: 'review_pending', isVerified: false, isEnabled: true, isPubliclyVisible: true, isLocked: false, hasPublishedSnapshot: true, approvedVersion: 1 },
    { id: 'p2', status: 'approved', isVerified: true, isEnabled: true, isPubliclyVisible: true, isLocked: false, hasPublishedSnapshot: true, approvedVersion: 1 },
    { id: 'p3', status: 'rejected', isVerified: false, isEnabled: false, isPubliclyVisible: true, isLocked: false, hasPublishedSnapshot: false, approvedVersion: 0 },
  ] }, isLoading: false, isError: false, refetch: vi.fn() }),
  useListAdminProjectCampaigns: () => ({ data: { items: [
    { id: 'c1', projectId: 'p1', status: 'approved', isEnabled: true, hasPublishedSnapshot: true, publicDiscoveryStatus: 'running' },
    { id: 'c2', projectId: 'p2', status: 'approved', isEnabled: true, hasPublishedSnapshot: true, publicDiscoveryStatus: 'upcoming' },
    { id: 'c3', projectId: 'p3', status: 'approved', isEnabled: true, hasPublishedSnapshot: true, publicDiscoveryStatus: 'complete' },
  ] }, isLoading: false, isError: false, refetch: vi.fn() }),
}));

test('project overview displays real project and report counts and routes each count', async () => {
  const dispatch = vi.spyOn(window, 'dispatchEvent');
  render(<AdminProjectOverview />);
  expect(screen.getByTestId('metric-project-overview-Total projects')).toHaveTextContent('3');
  expect(screen.getByTestId('metric-project-overview-Pending review')).toHaveTextContent('1');
  expect(screen.getByTestId('metric-project-overview-Not marked verified')).toHaveTextContent('2');
  expect(screen.getByTestId('metric-project-overview-Approved')).toHaveTextContent('1');
  expect(screen.getByTestId('metric-project-overview-Rejected')).toHaveTextContent('1');
  expect(screen.getByTestId('metric-project-overview-Enabled')).toHaveTextContent('2');
  expect(screen.getByTestId('metric-project-overview-Published')).toHaveTextContent('2');
  expect(screen.getByTestId('metric-project-overview-Disabled')).toHaveTextContent('1');
  expect(screen.getByTestId('metric-project-overview-Active campaigns')).toHaveTextContent('1');
  expect(screen.getByTestId('metric-project-overview-Upcoming campaigns')).toHaveTextContent('1');
  fireEvent.click(screen.getByTestId('metric-project-overview-Active campaigns'));
  expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: 'admin:select-section', detail: 'all-projects' }));
  await waitFor(() => expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: 'admin:project-filter', detail: { projectIds: ['p1'], lifecycle: 'running' } })));
  dispatch.mockRestore();
});
