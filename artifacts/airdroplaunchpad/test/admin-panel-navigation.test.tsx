import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import AdminPanelNavigation from '../src/components/admin-panel-navigation';

vi.mock('@/components/admin-operations-panel', () => ({
  default: ({ activeTab }: { activeTab: string }) => <div data-testid="mock-admin-operations">{activeTab}</div>,
}));

vi.mock('@/components/admin-discovery-panel', () => ({
  default: ({ view }: { view: string }) => <div data-testid="mock-admin-discovery">{view}</div>,
}));

test('approved menu groups route to existing operations and discovery sections', async () => {
  render(<AdminPanelNavigation />);

  expect(screen.getByText('Dashboard & Reporting')).toBeInTheDocument();
  expect(screen.getByText('Projects & Campaigns')).toBeInTheDocument();
  expect(await screen.findByTestId('mock-admin-operations')).toHaveTextContent('overview');

  fireEvent.click(screen.getByTestId('admin-menu-item-public-ranking-desktop'));
  expect(await screen.findByTestId('mock-admin-discovery')).toHaveTextContent('ranking');
  expect(screen.getByTestId('admin-visited-discovery')).toBeVisible();
  expect(screen.getByTestId('admin-visited-operations')).not.toBeVisible();

  fireEvent.click(screen.getByTestId('admin-menu-item-reporting-desktop'));
  expect(screen.getByTestId('mock-admin-operations')).toHaveTextContent('reporting');
  expect(screen.getByTestId('admin-visited-operations')).toBeVisible();
  expect(screen.getByTestId('admin-visited-discovery')).not.toBeVisible();
});

test('mobile menu opens as a drawer and closes after selecting a section', async () => {
  render(<AdminPanelNavigation />);

  fireEvent.click(screen.getByTestId('button-open-admin-menu'));
  expect(await screen.findByRole('dialog', { name: 'Admin navigation' })).toBeInTheDocument();
  fireEvent.click(screen.getByTestId('admin-menu-item-calendar-mobile'));

  expect(screen.queryByRole('dialog', { name: 'Admin navigation' })).not.toBeInTheDocument();
  expect(screen.getByTestId('mock-admin-operations')).toHaveTextContent('calendar');
});
