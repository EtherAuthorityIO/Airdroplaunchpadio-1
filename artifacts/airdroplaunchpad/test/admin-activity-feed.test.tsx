import { beforeEach, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import AdminActivityFeed from '../src/components/admin-activity-feed';

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  refetch: vi.fn(),
  projects: vi.fn(),
  campaigns: vi.fn(),
}));

vi.mock('@workspace/api-client-react', () => ({
  getListAdminActivityQueryKey: () => ['/api/admin/activity'],
  getListAdminProjectCampaignsQueryKey: () => ['/api/admin/project-campaigns'],
  getListAdminProjectsQueryKey: () => ['/api/admin/projects'],
  useListAdminActivity: mocks.list,
  useListAdminProjectCampaigns: mocks.campaigns,
  useListAdminProjects: mocks.projects,
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.projects.mockReturnValue({ data: { items: [] }, isLoading: false, isError: false, refetch: vi.fn() });
  mocks.campaigns.mockReturnValue({ data: { items: [] }, isLoading: false, isError: false, refetch: vi.fn() });
});

test('renders actor, human-readable action, timestamp, and target when present', () => {
  mocks.list.mockReturnValue({
    data: {
      items: [{
        id: 'evt-1',
        actorEmail: 'ops@example.org',
        action: 'email_campaign_retry_queued',
        targetId: 'campaign-42',
        createdAt: '2025-03-12T16:45:00.000Z',
      }],
    },
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: mocks.refetch,
  });

  render(<AdminActivityFeed />);
  expect(screen.getByText('ops@example.org')).toBeVisible();
  expect(screen.getByText('Queued a retry for failed deliveries')).toBeVisible();
  expect(screen.getByText('campaign-42')).toBeVisible();
  expect(screen.getByText('Target')).toBeVisible();
  expect(screen.getByText('Last 15 days')).toBeVisible();
  expect(screen.getByTestId('admin-activity-evt-1').querySelector('time')).toHaveAttribute('datetime', '2025-03-12T16:45:00.000Z');
});

test('shows explicit loading, empty, and error states with retry', () => {
  mocks.list.mockReturnValue({
    data: undefined,
    isLoading: true,
    isError: false,
    isFetching: true,
    refetch: mocks.refetch,
  });
  const { rerender } = render(<AdminActivityFeed />);
  expect(screen.getByTestId('loading-admin-activity')).toBeVisible();

  mocks.list.mockReturnValue({
    data: { items: [] },
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: mocks.refetch,
  });
  rerender(<AdminActivityFeed />);
  expect(screen.getByTestId('empty-admin-activity')).toBeVisible();
  expect(screen.getByText('No recent administrator activity')).toBeVisible();

  mocks.list.mockReturnValue({
    data: undefined,
    isLoading: false,
    isError: true,
    isFetching: false,
    refetch: mocks.refetch,
  });
  rerender(<AdminActivityFeed />);
  expect(screen.getByTestId('error-admin-activity')).toBeVisible();
  fireEvent.click(screen.getByTestId('button-retry-admin-activity'));
  expect(mocks.refetch).toHaveBeenCalledOnce();
});

test('omits target when absent and provides a readable fallback for missing actor', () => {
  mocks.list.mockReturnValue({
    data: {
      items: [{
        id: 'evt-2',
        actorEmail: null,
        action: 'email_settings_updated',
        targetId: null,
        createdAt: '2025-03-12T16:45:00.000Z',
      }],
    },
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: mocks.refetch,
  });

  render(<AdminActivityFeed />);
  expect(screen.getByText('Actor unavailable')).toBeVisible();
  expect(screen.getByText('Updated email sender settings')).toBeVisible();
  expect(screen.queryByText('Target')).not.toBeInTheDocument();
});

test('project history filters the 15-day activity feed by exact project target ID', () => {
  mocks.projects.mockReturnValue({ data: { items: [{ id: 'project-a', name: 'North' }], isLoading: false }, isLoading: false, isError: false, refetch: vi.fn() });
  mocks.campaigns.mockReturnValue({ data: { items: [{ id: 'campaign-a', projectId: 'project-a' }, { id: 'campaign-b', projectId: 'project-b' }] }, isLoading: false, isError: false, refetch: vi.fn() });
  mocks.list.mockReturnValue({
    data: { items: [
      { id: 'evt-a', actorEmail: 'ops@example.org', action: 'project_updated', targetId: 'project-a', createdAt: '2025-03-12T16:45:00.000Z' },
      { id: 'evt-campaign', actorEmail: 'ops@example.org', action: 'campaign_updated', targetId: 'campaign-a', createdAt: '2025-03-12T16:45:00.000Z' },
      { id: 'evt-b', actorEmail: 'ops@example.org', action: 'project_updated', targetId: 'project-b', createdAt: '2025-03-12T16:45:00.000Z' },
    ] },
    isLoading: false, isError: false, isFetching: false, refetch: mocks.refetch,
  });
  render(<AdminActivityFeed projectSelector />);
  fireEvent.change(screen.getByTestId('select-activity-project'), { target: { value: 'project-a' } });
  expect(screen.getByTestId('admin-activity-evt-a')).toBeVisible();
  expect(screen.getByTestId('admin-activity-evt-campaign')).toBeVisible();
  expect(screen.queryByTestId('admin-activity-evt-b')).not.toBeInTheDocument();
});
