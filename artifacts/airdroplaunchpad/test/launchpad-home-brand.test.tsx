import { render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { Router } from 'wouter';
import LaunchpadHome from '../src/pages/launchpad-home';

vi.mock('@/components/campaign-dashboard', () => ({ default: () => null }));
vi.mock('@/components/community-activity-stream', () => ({ default: () => null }));
vi.mock('@/components/public-footer', () => ({ default: () => null }));
vi.mock('@/components/airdrop-calendar', () => ({ default: () => null }));
vi.mock('@workspace/api-client-react', () => ({
  getGetDiscoveryConfigQueryKey: () => ['discovery-config'],
  getGetOfficialCampaignQueryKey: () => ['official-campaign'],
  getListDiscoveryCampaignsQueryKey: () => ['discovery-campaigns'],
  useGetDiscoveryConfig: () => ({ data: { sections: [] }, isLoading: false, isError: false, refetch: vi.fn() }),
  useGetOfficialCampaign: () => ({ data: { name: 'Airdrop Launchpad', campaign: null }, isLoading: false, isError: false, refetch: vi.fn() }),
  useListDiscoveryCampaigns: () => ({ data: { items: [] }, isLoading: false, isError: false, refetch: vi.fn() }),
}));

test('shows Airdrop Launchpad as the public site identity', () => {
  render(<Router><LaunchpadHome /></Router>);
  expect(screen.getByTestId('link-home-brand')).toHaveTextContent('Airdrop Launchpad');
  expect(screen.queryByText(/Drop\s*Connect/i)).not.toBeInTheDocument();
  expect(screen.getByText(/permanent Airdrop Launchpad campaign/)).toBeVisible();
});
