import { render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { Router } from 'wouter';
import { DiscoveryPage } from '../src/components/discovery';

const mocks = vi.hoisted(() => ({ list: vi.fn() }));
vi.mock('@clerk/react', () => ({ useUser: () => ({ user: null }) }));
vi.mock('@workspace/api-client-react', () => ({
  getGetDiscoveryConfigQueryKey: () => ['discovery-config'],
  getGetBlockchainNetworksQueryKey: () => ['blockchain-networks'],
  getListDiscoveryCampaignsQueryKey: (params: unknown) => ['campaigns', params],
  useGetDiscoveryConfig: () => ({ data: { categories: [] }, isLoading: false, isError: false }),
  useGetBlockchainNetworks: () => ({ data: { items: [] }, isLoading: false, isError: false }),
  useGetPublicFooterSettings: () => ({ data: { telegramChannelUrl: null, telegramGroupUrl: null }, isLoading: false, isError: false }),
  useListDiscoveryCampaigns: mocks.list,
}));

beforeEach(() => {
  mocks.list.mockReset();
  mocks.list.mockReturnValue({ data: { items: [], total: 0 }, isLoading: false, isError: false });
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
