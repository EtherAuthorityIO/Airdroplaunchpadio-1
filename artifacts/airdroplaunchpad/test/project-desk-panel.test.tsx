import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, test, vi } from 'vitest';
import ProjectDeskPanel from '../src/components/project-desk-panel';

vi.mock('@workspace/api-client-react', () => ({
  getGetDiscoveryConfigQueryKey: () => ['discovery-config'],
  getGetMyProjectAnalyticsQueryKey: (id: string) => ['project-analytics', id],
  getGetMyProjectQueryKey: (id: string) => ['my-project', id],
  getGetProjectOwnerAccessQueryKey: () => ['project-owner-access'],
  getListMyProjectsQueryKey: () => ['my-projects'],
  getListMyProjectCampaignsQueryKey: (id: string) => ['my-project-campaigns', id],
  useCreateProject: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useCreateProjectCampaign: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useGetProjectOwnerAccess: () => ({ data: undefined, isLoading: false, isError: false, refetch: vi.fn() }),
  useListMyProjectCampaigns: () => ({ data: { items: [] }, isLoading: false, isError: false, refetch: vi.fn() }),
  useListMyProjects: () => ({ data: { items: [] }, isLoading: false, isError: false, refetch: vi.fn() }),
  useGetBlockchainNetworks: () => ({
    data: { items: [{ id: 'network-1', name: 'Ethereum' }] },
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useGetDiscoveryConfig: () => ({ data: { categories: [] }, isPending: false, isError: false, refetch: vi.fn() }),
  useGetMyProjectAnalytics: () => ({ data: undefined, isLoading: false, isError: false, refetch: vi.fn() }),
  useRequestProjectAssetUploadUrl: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useRequestProjectOwnerAccess: () => ({ isPending: false, mutate: vi.fn() }),
  useSubmitProjectCampaignForReview: () => ({ isPending: false, mutate: vi.fn() }),
  useSubmitProjectForReview: () => ({ isPending: false, mutate: vi.fn() }),
  useUpdateMyProject: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useUpdateProjectCampaign: () => ({ isPending: false, mutateAsync: vi.fn() }),
}));

vi.mock('@/components/support-inbox', () => ({ default: () => null }));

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
  expect(screen.getByRole('heading', { name: 'Project details' })).toBeInTheDocument();
});
