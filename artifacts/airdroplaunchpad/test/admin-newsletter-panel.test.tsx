import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, expect, test, vi } from 'vitest';
import AdminNewsletterPanel from '../src/components/admin-newsletter-panel';

const mocks = vi.hoisted(() => ({
  subscribers: vi.fn(),
  unsubscribes: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  export: vi.fn(),
}));

vi.mock('@workspace/api-client-react', () => ({
  exportAdminNewsletterSubscribers: mocks.export,
  getListAdminNewsletterSubscribersQueryKey: (params?: unknown) => ['newsletter-subscribers', params],
  getListAdminNewsletterUnsubscribesQueryKey: (params?: unknown) => ['newsletter-unsubscribes', params],
  useListAdminNewsletterSubscribers: mocks.subscribers,
  useListAdminNewsletterUnsubscribes: mocks.unsubscribes,
  useUpdateAdminNewsletterSubscriber: () => ({ mutate: mocks.update, isPending: false }),
  useRemoveAdminNewsletterSubscriber: () => ({ mutate: mocks.remove, isPending: false }),
}));

beforeEach(() => {
  mocks.subscribers.mockReset();
  mocks.unsubscribes.mockReset();
  mocks.update.mockReset();
  mocks.remove.mockReset();
  mocks.export.mockReset();
  mocks.subscribers.mockReturnValue({
    data: { items: [{ id: 'subscriber-1', email: 'person@example.com', status: 'active', consentedAt: '2026-12-01T00:00:00Z', confirmedAt: '2026-12-01T01:00:00Z', unsubscribedAt: null, deliveryStatus: 'accepted', deliveryAcceptedAt: '2026-12-01T01:01:00Z', lastDeliveryError: null, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T01:00:00Z' }], total: 1, page: 1, pageSize: 20, activeCount: 1, pendingCount: 0, deactivatedCount: 0, unsubscribedCount: 0 },
    isLoading: false, isError: false, refetch: vi.fn(),
  });
  mocks.unsubscribes.mockReturnValue({
    data: { items: [{ id: 'unsub-1', email: 'old@example.com', createdAt: '2026-12-02T00:00:00Z' }], total: 1, page: 1, pageSize: 20 },
    isLoading: false, isError: false, refetch: vi.fn(),
  });
});

function renderPanel() {
  return render(<QueryClientProvider client={new QueryClient()}><AdminNewsletterPanel /></QueryClientProvider>);
}

test('Admin can search, review consent and change an eligible subscriber status', () => {
  renderPanel();
  expect(screen.getByText('person@example.com')).toBeInTheDocument();
  expect(screen.getByText(/Confirmed/)).toBeInTheDocument();
  fireEvent.click(screen.getByTestId('button-newsletter-toggle-subscriber-1'));
  expect(mocks.update).toHaveBeenCalledWith({ subscriberId: 'subscriber-1', data: { status: 'deactivated' } });
  fireEvent.change(screen.getByTestId('input-newsletter-search'), { target: { value: 'person@' } });
  expect(mocks.subscribers).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'person@' }), expect.anything());
});

test('Admin can open unsubscribe history without exposing it by default', () => {
  renderPanel();
  expect(screen.queryByText('old@example.com')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Unsubscribe history' }));
  expect(screen.getByText('old@example.com')).toBeInTheDocument();
  expect(mocks.unsubscribes).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1 }), expect.objectContaining({ query: expect.objectContaining({ enabled: true }) }));
});
