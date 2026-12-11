import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, test, vi } from 'vitest';
import ProjectDeskPanel, { ProjectListingForm } from '../src/components/project-desk-panel';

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
  useGetDiscoveryConfig: () => ({ data: { categories: ['DeFi', 'Other'] }, isPending: false, isError: false, refetch: vi.fn() }),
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
  }), { logo: null, banner: null, gallery: [], documents: [{ file: whitepaper, role: 'whitepaper' }] });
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

  expect(screen.getByRole('heading', { name: 'Project documents' })).toBeVisible();
  expect(screen.queryByTestId('alert-project-form')).not.toBeInTheDocument();
});
