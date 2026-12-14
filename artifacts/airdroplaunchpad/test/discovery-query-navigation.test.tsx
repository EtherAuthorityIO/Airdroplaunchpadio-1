import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { Router } from 'wouter';
import type { PublicProject } from '@workspace/api-client-react';
import { DiscoveryPage, HomeDiscovery } from '../src/components/discovery';
import { PublishedProjectsSection } from '../src/components/published-projects';

const mocks = vi.hoisted(() => ({ list: vi.fn(), projects: vi.fn(), official: vi.fn(), voting: vi.fn() }));
vi.mock('@/lib/app-auth', () => ({ useUser: () => ({ user: null }) }));
vi.mock('@workspace/api-client-react', () => ({
  getGetDiscoveryConfigQueryKey: () => ['discovery-config'],
  getGetBlockchainNetworksQueryKey: () => ['blockchain-networks'],
  getListDiscoveryCampaignsQueryKey: (params: unknown) => ['campaigns', params],
  getListPublicProjectsQueryKey: () => ['/api/projects'],
  getGetOfficialCampaignQueryKey: () => ['/api/official-campaign'],
  useGetDiscoveryConfig: () => ({ data: { categories: [], sections: [], projectSections: [
    { key: 'e_voting', title: 'E-Voting Airdrops', displayOrder: 0 },
    { key: 'upcoming', title: 'Upcoming Airdrops', displayOrder: 1 },
    { key: 'running', title: 'Running Airdrops', displayOrder: 2 },
    { key: 'inactive', title: 'Inactive Airdrops', displayOrder: 3 },
    { key: 'completed', title: 'Completed Airdrops', displayOrder: 4 },
  ] }, isLoading: false, isError: false }),
  useGetBlockchainNetworks: () => ({ data: { items: [] }, isLoading: false, isError: false }),
  useGetOfficialCampaign: mocks.official,
  useListPublicProjects: mocks.projects,
  useListPublicCommunityVotingCampaigns: mocks.voting,
  useGetPublicFooterSettings: () => ({ data: { telegramChannelUrl: null, telegramGroupUrl: null }, isLoading: false, isError: false }),
  useListDiscoveryCampaigns: mocks.list,
}));

const projectOnly = {
  id: 'published-project-only',
  name: 'Published Project',
  description: 'This approved project has no publicly available campaign yet.',
  companyName: 'Example Company',
  category: 'Infrastructure',
  logoPath: null,
  bannerPath: null,
  projectImages: [],
  tokenName: 'Example Token',
  tokenSymbol: 'EXT',
  tokenDetails: 'Token information.',
  tokenContractAddress: '0x1234',
  network: 'Ethereum',
  smartContractDetails: 'Contract information.',
  website: 'https://example.test',
  documentationUrl: null,
  socialLinks: [],
  additionalInformation: null,
  isFeatured: false,
  isVerified: true,
  adminLabels: [],
  campaigns: [],
};

beforeEach(() => {
  mocks.list.mockReset();
  mocks.list.mockReturnValue({ data: { items: [], total: 0 }, isLoading: false, isError: false });
  mocks.projects.mockReset();
  mocks.projects.mockReturnValue({ data: { items: [projectOnly] }, isLoading: false, isError: false, refetch: vi.fn() });
  mocks.voting.mockReturnValue({ data: { items: [] }, isLoading: false, isError: false, refetch: vi.fn() });
  mocks.official.mockReturnValue({ data: { name: 'Airdrop Launchpad', campaign: null }, isLoading: false, isError: false, refetch: vi.fn() });
});

test.each([
  ['/discover?status=running', 'running', 'automatic'],
  ['/discover?status=complete', 'complete', 'automatic'],
  ['/discover?sort=latest', undefined, 'latest'],
  ['/discover?status=bogus&sort=bogus', undefined, 'automatic'],
])('discovery footer destinations apply supported URL filters for %s', (path, status, sort) => {
  window.history.replaceState({}, '', path);
  render(<Router><DiscoveryPage /></Router>);
  expect(mocks.list).toHaveBeenLastCalledWith(expect.objectContaining({ status, sort }), expect.anything());
  expect(screen.getByTestId('discover-intro')).toBeInTheDocument();
});

test('project discovery shows approved public projects even when no campaign is published', () => {
  window.history.replaceState({}, '', '/discover');
  render(<Router><DiscoveryPage /></Router>);
  expect(screen.getByTestId('card-published-project-published-project-only')).toBeVisible();
  expect(screen.getByTestId('link-published-project-published-project-only')).toHaveAttribute('href', '/project/published-project-only');
});

test('homepage discovery surfaces approved project-only listings in the project categories', () => {
  render(<Router><HomeDiscovery /></Router>);
  expect(screen.getByTestId('card-published-project-published-project-only')).toBeVisible();
  expect(screen.getByTestId('home-published-projects')).toBeVisible();
});

test('published project categories put active voting before the four lifecycle statuses', () => {
  const project = {
    ...projectOnly,
    projectStatus: 'inactive',
    inactiveReason: null,
  } as unknown as PublicProject;
  const { container } = render(
    <PublishedProjectsSection items={[project]} isLoading={false} isError={false} onRetry={() => undefined} testId="ordered-projects" />,
  );
  expect(Array.from(container.querySelectorAll<HTMLElement>('[data-testid^="ordered-projects-"]')).map((section) => section.dataset.testid))
    .toEqual([
      'ordered-projects-e_voting',
      'ordered-projects-upcoming',
      'ordered-projects-running',
      'ordered-projects-inactive',
      'ordered-projects-completed',
    ]);
});

test('active E-Voting projects appear once and are omitted from their lifecycle category', () => {
  const project = { ...projectOnly, projectStatus: 'running' } as unknown as PublicProject;
  mocks.voting.mockReturnValue({
    data: { items: [{
      id: 'active-ballot',
      projectId: project.id,
      projectName: project.name,
      projectDescription: project.description,
      projectTokenSymbol: project.tokenSymbol,
      rewardPerVote: '2',
      yesVotes: 3,
      noVotes: 1,
      isVotingOpen: true,
      finalizedAt: null,
      finalResult: null,
    }] },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  });

  render(<PublishedProjectsSection items={[project]} isLoading={false} isError={false} onRetry={() => undefined} testId="single-vote-projects" />);

  expect(screen.getByTestId(`card-e-voting-project-${project.id}`)).toBeVisible();
  expect(screen.queryByTestId(`card-published-project-${project.id}`)).not.toBeInTheDocument();
});

test('homepage exposes official campaign tasks publicly and keeps the owner label readable', () => {
  mocks.official.mockReturnValue({
    data: {
      name: 'Airdrop Launchpad',
      tokenSymbol: 'ALC',
      campaign: {
        id: 'official-campaign',
        name: 'Airdrop Launchpad',
        description: 'Official campaign details.',
        startsAt: '2030-01-01T00:00:00.000Z',
        endsAt: '2030-02-01T00:00:00.000Z',
        network: 'Ethereum',
        tokenSymbol: 'ALC',
        tasks: [{
          id: 'official-task',
          name: 'Join the official community',
          type: 'other',
          instructions: 'Follow the official project channel.',
          rewardAmount: '1.25',
          required: true,
        }],
        referralRewardDetails: 'Referral reward details.',
        tokenDistributionDetails: 'Distribution details.',
      },
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  });

  render(<Router><HomeDiscovery /></Router>);
  const ownerLabel = screen.getByText('Published by project owners');
  expect(ownerLabel).toHaveClass('text-[11px]', 'font-semibold');
  expect(screen.getByTestId('official-campaign-summary')).toHaveTextContent('1.25 ALC task rewards');
  fireEvent.click(screen.getByText('View official campaign tasks and requirements'));
  expect(screen.getByTestId('official-public-task-official-task')).toHaveTextContent('Join the official community');
  expect(screen.getByTestId('official-public-task-official-task')).toHaveTextContent('1.25 ALC');
});
