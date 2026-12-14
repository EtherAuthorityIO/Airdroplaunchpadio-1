import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import RunningNewsBar from '../src/components/running-news-bar';

const mocks = vi.hoisted(() => ({
  publicNews: vi.fn(),
}));

vi.mock('@workspace/api-client-react', () => ({
  getListPublicRunningNewsQueryKey: () => ['public-running-news'],
  useListPublicRunningNews: mocks.publicNews,
}));

const welcome = 'Welcome to Airdrop Launchpad – Explore verified projects and community opportunities!';
const items = [{
  id: 'fa09cb81-2410-48db-a702-3f0d0052bf9e',
  title: 'Latest campaign update',
  url: 'https://example.com/campaign',
  isActive: true,
  displayOrder: 0,
  createdAt: '2026-12-01T08:00:00.000Z',
  updatedAt: '2026-12-01T08:00:00.000Z',
}];

beforeEach(() => {
  mocks.publicNews.mockReset();
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  mocks.publicNews.mockReturnValue({
    data: { items }, isLoading: false, isError: false, isFetching: false, error: null, refetch: vi.fn(),
  });
});

test('renders the active campaign headline as a safely opened link in the moving track', () => {
  render(<RunningNewsBar />);
  expect(mocks.publicNews.mock.calls[0][0].query.meta).toEqual({ suppressGlobalError: true });
  expect(mocks.publicNews.mock.calls[0][0].query).toMatchObject({
    enabled: true,
    staleTime: 60_000,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  });
  expect(screen.getByTestId('running-news-track')).toBeInTheDocument();
  expect(screen.getByTestId(`running-news-item-${items[0].id}-copy-0`)).toHaveTextContent(items[0].title);
  const link = screen.getByRole('link', { name: /Latest campaign update/ });
  expect(link).toHaveAttribute('href', items[0].url);
  expect(link).toHaveAttribute('target', '_blank');
  expect(link).toHaveAttribute('rel', 'noopener noreferrer');
});

test('pauses live-update requests while the browser tab is hidden and resumes them when visible', () => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
  render(<RunningNewsBar />);
  expect(mocks.publicNews.mock.calls.at(-1)?.[0].query).toMatchObject({
    enabled: false,
    refetchInterval: false,
    refetchIntervalInBackground: false,
  });

  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  fireEvent(document, new Event('visibilitychange'));
  expect(mocks.publicNews.mock.calls.at(-1)?.[0].query).toMatchObject({
    enabled: true,
    refetchInterval: 60_000,
  });
});

test('moves the configured default message when there are no active items', () => {
  mocks.publicNews.mockReturnValue({
    data: { items: [{ ...items[0], isActive: false }] },
    isLoading: false, isError: false, isFetching: false, error: null, refetch: vi.fn(),
  });
  render(<RunningNewsBar />);
  expect(screen.getByTestId('running-news-track')).toBeInTheDocument();
  expect(screen.getAllByText(welcome)).toHaveLength(2);
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
});

test('shows actual loading errors with retry and copy controls instead of a misleading welcome', () => {
  const refetch = vi.fn();
  mocks.publicNews.mockReturnValue({
    data: undefined, isLoading: false, isError: true, isFetching: false, error: new Error('API unavailable'), refetch,
  });
  render(<RunningNewsBar />);
  expect(screen.getByTestId('status-running-news-error')).toHaveTextContent('API unavailable');
  expect(screen.queryByText(welcome)).not.toBeInTheDocument();
  fireEvent.click(screen.getByTestId('button-retry-running-news'));
  expect(refetch).toHaveBeenCalled();
});

test('keeps the last confirmed headline visible during a failed background refresh', () => {
  mocks.publicNews.mockReturnValue({
    data: { items },
    isLoading: false,
    isError: true,
    isFetching: false,
    error: new TypeError('Failed to fetch'),
    refetch: vi.fn(),
  });
  render(<RunningNewsBar />);
  expect(screen.getByTestId('running-news-track')).toBeInTheDocument();
  expect(screen.getAllByText(items[0].title)).toHaveLength(2);
  expect(screen.queryByTestId('status-running-news-error')).not.toBeInTheDocument();
});
