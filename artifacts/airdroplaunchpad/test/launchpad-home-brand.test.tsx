import { render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { Router } from 'wouter';
import LaunchpadHome from '../src/pages/launchpad-home';

vi.mock('@/components/campaign-dashboard', () => ({ default: () => null }));
vi.mock('@/components/community-activity-stream', () => ({ default: () => null }));
vi.mock('@/components/public-footer', () => ({ default: () => null }));

test('shows Airdrop Launchpad as the public site identity', () => {
  render(<Router><LaunchpadHome /></Router>);
  expect(screen.getByTestId('link-home-brand')).toHaveTextContent('Airdrop Launchpad');
  expect(screen.queryByText(/Drop\s*Connect/i)).not.toBeInTheDocument();
  expect(screen.getByText(/permanent Airdrop Launchpad campaign/)).toBeVisible();
});
