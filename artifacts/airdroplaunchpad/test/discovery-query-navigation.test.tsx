import { render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { Router } from 'wouter';
import { DiscoveryPage, HomeDiscovery } from '../src/components/discovery';

const mocks = vi.hoisted(() => ({ list: vi.fn(), projects: vi.fn(), official: vi.fn() }));
vi.mock('@clerk/react', () => ({ useUser: () => ({ user: null }) }));
vi.mock('@workspace/api-client-react', () => ({
  getGetDiscoveryConfigQueryKey: () => ['discovery-config'],
  getGetBlockchainNetworksQueryKey: () => ['blockchain-networks'],
  getListDiscoveryCampaignsQueryKey: (params: unknown) => ['campaigns', params],
  getListPublicProjectsQueryKey: () => ['/api/projects'],
  getGetOfficialCampaignQueryKey: () => ['/api/official-campaign'],
  useGetDiscoveryConfig: () => ({ data: { categories: [], sections: [] }, isLoading: false, isError: false }),
  useGetBlockchainNetworks: () => ({ data: { items: [] }, isLoading: false, isError: false }),
  useGetOfficialCampaign: mocks.official,
  useListPublicProjects: mocks.projects,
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

test('homepage discovery surfaces approved project-only listings separately from campaign sections', () => {
  render(<Router><HomeDiscovery /></Router>);
  expect(screen.getByTestId('card-published-project-published-project-only')).toBeVisible();
  expect(screen.getByTestId('home-published-projects')).toBeVisible();
});
