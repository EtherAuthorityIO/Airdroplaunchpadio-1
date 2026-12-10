import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import AdminPanelNavigation from '../src/components/admin-panel-navigation';

vi.mock('@/components/admin-operations-panel', () => ({
  default: ({ activeTab }: { activeTab: string }) => <div data-testid="mock-admin-operations">{activeTab}</div>,
}));

vi.mock('@/components/admin-project-management', () => ({
  default: () => <div data-testid="mock-admin-project-management">Unified projects</div>,
}));

test('approved menu groups route to existing operations and unified project management', async () => {
  render(<AdminPanelNavigation />);

  expect(screen.getByText('Dashboard & Reporting')).toBeInTheDocument();
  expect(screen.getByTestId('admin-menu-item-project-management-desktop')).toBeInTheDocument();
  expect(await screen.findByTestId('mock-admin-operations')).toHaveTextContent('overview');

  fireEvent.click(screen.getByTestId('admin-menu-item-project-management-desktop'));
  expect(await screen.findByTestId('mock-admin-project-management')).toHaveTextContent('Unified projects');
  expect(screen.getByTestId('admin-visited-project-management')).toBeVisible();
  expect(screen.getByTestId('admin-visited-operations')).not.toBeVisible();

  fireEvent.click(screen.getByTestId('admin-menu-item-reporting-desktop'));
  expect(screen.getByTestId('mock-admin-operations')).toHaveTextContent('reporting');
  expect(screen.getByTestId('admin-visited-operations')).toBeVisible();
  expect(screen.getByTestId('admin-visited-project-management')).not.toBeVisible();

  act(() => window.dispatchEvent(new CustomEvent('admin:select-section', { detail: 'campaign-order' })));
  expect(screen.getByTestId('admin-visited-project-management')).toBeVisible();
});

test('Project Management has one project section instead of duplicate workflows', () => {
  render(<AdminPanelNavigation />);
  const expected = ['Project Management'];
  const visible = screen.getByTestId('admin-menu-group-project-management-desktop');
  const labels = Array.from(visible.querySelectorAll('button[data-testid^="admin-menu-item-"]')).map((button) => button.textContent?.trim());
  expect(labels).toEqual(expected);
  expect(labels).toHaveLength(1);
});

test('mobile menu opens as a drawer and closes after selecting a section', async () => {
  render(<AdminPanelNavigation />);

  fireEvent.click(screen.getByTestId('button-open-admin-menu'));
  expect(await screen.findByRole('dialog', { name: 'Admin navigation' })).toBeInTheDocument();
  fireEvent.click(screen.getByTestId('admin-menu-item-project-management-mobile'));

  expect(screen.queryByRole('dialog', { name: 'Admin navigation' })).not.toBeInTheDocument();
  expect(await screen.findByTestId('mock-admin-project-management')).toHaveTextContent('Unified projects');
});
