import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import AdminPanelNavigation from '../src/components/admin-panel-navigation';

vi.mock('@/components/admin-operations-panel', () => ({
  default: ({ activeTab }: { activeTab: string }) => <div data-testid="mock-admin-operations">{activeTab}</div>,
}));

vi.mock('@/components/admin-discovery-panel', () => ({
  default: ({ view }: { view: string }) => <div data-testid="mock-admin-discovery">{view}</div>,
}));

vi.mock('@/components/admin-project-desk-panel', () => ({
  default: ({ initialTab, initialProjectStatus }: { initialTab: string; initialProjectStatus?: string }) => <div data-testid="mock-admin-project-desk">{initialTab}/{initialProjectStatus ?? 'all'}</div>,
}));

test('approved menu groups route to existing operations and ranking sections', async () => {
  render(<AdminPanelNavigation />);

  expect(screen.getByText('Dashboard & Reporting')).toBeInTheDocument();
  expect(screen.getByText('Project Management')).toBeInTheDocument();
  expect(await screen.findByTestId('mock-admin-operations')).toHaveTextContent('overview');

  fireEvent.click(screen.getByTestId('admin-menu-item-public-ranking-desktop'));
  expect(await screen.findByTestId('mock-admin-discovery')).toHaveTextContent('ranking');
  expect(screen.getByTestId('admin-visited-public-ranking')).toBeVisible();
  expect(screen.getByTestId('admin-visited-operations')).not.toBeVisible();

  fireEvent.click(screen.getByTestId('admin-menu-item-reporting-desktop'));
  expect(screen.getByTestId('mock-admin-operations')).toHaveTextContent('reporting');
  expect(screen.getByTestId('admin-visited-operations')).toBeVisible();
  expect(screen.getByTestId('admin-visited-public-ranking')).not.toBeVisible();

  act(() => window.dispatchEvent(new CustomEvent('admin:select-section', { detail: 'campaign-order' })));
  expect(screen.getByTestId('admin-visited-public-ranking')).toBeVisible();
});

test('Project Management exposes the approved sections in order without an E-Voting placeholder', () => {
  render(<AdminPanelNavigation />);
  const expected = [
    'Project Overview',
    'Project Listing Requests',
    'Project Verification & Approval',
    'All Projects',
    'Project Information & Documents',
    'Campaign Management',
    'Project Publication & Visibility',
    'Project Ranking & Ordering',
    'Project Activity & History',
  ];
  const visible = screen.getByTestId('admin-menu-group-project-management-desktop');
  const labels = Array.from(visible.querySelectorAll('button[data-testid^="admin-menu-item-"]')).map((button) => button.textContent?.trim());
  expect(labels).toEqual(expected);
  expect(labels).toHaveLength(9);
  expect(labels).not.toContain('Project Owner Access Requests');
  expect(labels).not.toContain('Campaign Order');
  expect(labels).not.toContain('E-Voting & Reward Management');
});

test('mobile menu opens as a drawer and closes after selecting a section', async () => {
  render(<AdminPanelNavigation />);

  fireEvent.click(screen.getByTestId('button-open-admin-menu'));
  expect(await screen.findByRole('dialog', { name: 'Admin navigation' })).toBeInTheDocument();
  fireEvent.click(screen.getByTestId('admin-menu-item-project-listing-requests-mobile'));

  expect(screen.queryByRole('dialog', { name: 'Admin navigation' })).not.toBeInTheDocument();
  expect(await screen.findByTestId('mock-admin-project-desk')).toHaveTextContent('projects/review_pending');
});
