import { test, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import Home from '../src/pages/home';
import type { FoundationStatus } from '@workspace/api-client-react';

const { query, refresh } = vi.hoisted(() => ({
  query: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock('@workspace/api-client-react', () => ({
  useGetFoundationStatus: query,
}));

const data: FoundationStatus = {
  application: 'Airdrop Launchpad',
  phase: 'Foundation',
  status: 'ready',
  environment: 'development',
  checkedAt: '2026-11-27T12:00:00.000Z',
  documentationUrl: '/api/docs',
  checks: [
    { id: 'api', label: 'API service', status: 'passed', message: 'Accepting requests.' },
    { id: 'database', label: 'PostgreSQL connection', status: 'passed', message: 'Live query passed.' },
    { id: 'migrations', label: 'Database foundation', status: 'passed', message: 'Schema installed.' },
    { id: 'isolation', label: 'Environment isolation', status: 'passed', message: 'Environment matched.' },
  ],
};

function response(overrides: Record<string, unknown> = {}) {
  return {
    data, error: null, isLoading: false, isError: false, isFetching: false,
    refetch: refresh, dataUpdatedAt: Date.now(), ...overrides,
  };
}
beforeEach(() => { query.mockReturnValue(response()); refresh.mockReset(); });

test('renders the actual four API checks and environment', () => {
  render(<Home />);
  expect(screen.getByText('Airdrop Launchpad — service status is reported by the API, never estimated.')).toBeVisible();
  expect(screen.queryByText(/Drop Connect/i)).not.toBeInTheDocument();
  expect(screen.getByText('All foundation checks passing')).toBeVisible();
  expect(screen.getByTestId('text-environment')).toHaveTextContent('development');
  for (const check of data.checks) {
    expect(screen.getByTestId(`text-check-message-${check.id}`)).toHaveTextContent(check.message);
  }
});
test('uses automatic polling and refetch on focus', () => {
  render(<Home />);
  expect(query).toHaveBeenCalledWith({
    query: { refetchInterval: 30_000, refetchOnWindowFocus: true, retry: 1 },
  });
});
test('refresh action invokes the real query refetch callback', () => {
  render(<Home />);
  fireEvent.click(screen.getByTestId('button-refresh'));
  expect(refresh).toHaveBeenCalledOnce();
});
test('refresh action cannot be submitted again while fetching', () => {
  query.mockReturnValue(response({ isFetching: true }));
  render(<Home />);
  expect(screen.getByTestId('button-refresh')).toBeDisabled();
  expect(screen.getByTestId('button-refresh')).toHaveTextContent('Checking');
});
test('loading state does not fabricate readiness', () => {
  query.mockReturnValue(response({ data: undefined, isLoading: true, isFetching: true, dataUpdatedAt: 0 }));
  render(<Home />);
  expect(screen.getByLabelText('Loading foundation status')).toHaveAttribute('aria-busy', 'true');
  expect(screen.queryByTestId('text-overall-status')).not.toBeInTheDocument();
});
test('endpoint failure shows no fabricated checks and provides retry', () => {
  query.mockReturnValue(response({ data: undefined, isError: true, error: new Error('Unavailable'), dataUpdatedAt: 0 }));
  render(<Home />);
  expect(screen.getByTestId('status-error')).toBeVisible();
  expect(screen.queryByTestId('row-check-api')).not.toBeInTheDocument();
  fireEvent.click(screen.getByTestId('button-retry'));
  expect(refresh).toHaveBeenCalledOnce();
});
test('a failed later refresh clearly marks stale data', () => {
  query.mockReturnValue(response({ isError: true, error: new Error('Refresh failed') }));
  render(<Home />);
  expect(screen.getByTestId('text-stale-warning')).toBeVisible();
  expect(screen.getByTestId('row-check-api')).toBeVisible();
});
test('dependency failure is displayed as not ready with failed check', () => {
  query.mockReturnValue(response({
    data: { ...data, status: 'not_ready', checks: data.checks.map(check =>
      check.id === 'database' ? { ...check, status: 'failed', message: 'Database is unavailable.' } : check) },
  }));
  render(<Home />);
  expect(screen.getByText('Foundation not ready')).toBeVisible();
  expect(screen.getByTestId('status-check-database')).toHaveTextContent('Failed');
  expect(screen.getByText('1 of 4 checks failed. Details below.')).toBeVisible();
});
test('documentation and health links target actual endpoints safely', () => {
  render(<Home />);
  for (const [id, href] of [['docs', '/api/docs'], ['live', '/api/health/live'], ['ready', '/api/health/ready']]) {
    expect(screen.getByTestId(`link-${id}`)).toHaveAttribute('href', href);
    expect(screen.getByTestId(`link-${id}`)).toHaveAttribute('rel', 'noopener noreferrer');
  }
});
test('has keyboard skip navigation and a live status region', () => {
  render(<Home />);
  expect(screen.getByRole('link', { name: 'Skip to status' })).toHaveAttribute('href', '#status');
  expect(document.getElementById('status')).toHaveAttribute('aria-live', 'polite');
});
test('invalid timestamps are shown as unavailable rather than crashing', () => {
  query.mockReturnValue(response({ data: { ...data, checkedAt: 'not-a-date' } }));
  render(<Home />);
  expect(screen.getByTestId('text-checked-at')).toHaveTextContent('—');
});
test('keeps panel access behind the shared login and exposes only Project Listing in the footer', () => {
  render(<Home />);
  for (const link of screen.getAllByRole('link')) {
    expect(link.getAttribute('href')).not.toMatch(/admin|campaign|wallet|signup|register|rewards/);
  }
  expect(screen.getByTestId('link-login')).toHaveAttribute('href', '/login');
  expect(screen.getByTestId('link-project-listing')).toHaveAttribute('href', '/login?panel=project_desk');
  expect(screen.getByText(/browser wallet addresses can be connected and saved/i)).toBeVisible();
  expect(screen.getByText(/on-chain reward transfers are not enabled/i)).toBeVisible();
});
