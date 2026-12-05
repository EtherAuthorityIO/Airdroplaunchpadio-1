import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import AdminRunningNewsPanel from '../src/components/admin-running-news-panel';

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  updateOrder: vi.fn(),
  invalidateQueries: vi.fn(),
}));

vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: mocks.invalidateQueries }),
}));

vi.mock('@workspace/api-client-react', () => ({
  getListAdminRunningNewsQueryKey: () => ['admin-running-news'],
  getListPublicRunningNewsQueryKey: () => ['public-running-news'],
  useListAdminRunningNews: mocks.list,
  useCreateAdminRunningNewsItem: () => ({ mutate: mocks.create, isPending: false }),
  useUpdateAdminRunningNewsItem: () => ({ mutate: mocks.update, isPending: false }),
  useDeleteAdminRunningNewsItem: () => ({ mutate: mocks.remove, isPending: false }),
  useUpdateAdminRunningNewsOrder: () => ({ mutate: mocks.updateOrder, isPending: false }),
}));

const first = {
  id: '0d69a7cf-d7cc-44f0-9229-7d7e8769cb5d',
  title: 'First announcement',
  url: 'https://example.com/first',
  isActive: true,
  displayOrder: 0,
  createdAt: '2026-12-01T08:00:00.000Z',
  updatedAt: '2026-12-01T08:00:00.000Z',
};
const second = {
  ...first,
  id: '62e0518c-6bfd-4738-aef5-40931dc869e5',
  title: 'Second announcement',
  url: null,
  isActive: false,
  displayOrder: 1,
};

beforeEach(() => {
  for (const mock of [mocks.list, mocks.create, mocks.update, mocks.remove, mocks.updateOrder, mocks.invalidateQueries]) mock.mockReset();
  mocks.list.mockReturnValue({
    data: { items: [first, second] }, isLoading: false, isError: false, refetch: vi.fn(),
  });
  mocks.invalidateQueries.mockResolvedValue(undefined);
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});

test('Admin can create a linked news item and receives visible form feedback', () => {
  render(<AdminRunningNewsPanel />);
  fireEvent.change(screen.getByTestId('input-running-news-title'), { target: { value: 'Project launch' } });
  fireEvent.change(screen.getByTestId('input-running-news-url'), { target: { value: 'https://example.org/launch' } });
  fireEvent.click(screen.getByTestId('button-save-running-news'));
  expect(mocks.create).toHaveBeenCalledWith({
    data: { title: 'Project launch', url: 'https://example.org/launch', isActive: true },
  }, expect.any(Object));
});

test('Admin cannot submit an insecure link and sees validation feedback', () => {
  render(<AdminRunningNewsPanel />);
  fireEvent.change(screen.getByTestId('input-running-news-title'), { target: { value: 'Unsafe link' } });
  fireEvent.change(screen.getByTestId('input-running-news-url'), { target: { value: 'http://example.org' } });
  fireEvent.click(screen.getByTestId('button-save-running-news'));
  expect(mocks.create).not.toHaveBeenCalled();
  expect(screen.getByTestId('status-running-news-feedback')).toHaveTextContent('valid HTTPS link');
});

test('Admin can edit the headline and destination of an existing item', () => {
  render(<AdminRunningNewsPanel />);
  fireEvent.click(screen.getByTestId(`button-edit-running-news-${first.id}`));
  fireEvent.change(screen.getByTestId('input-running-news-title'), { target: { value: 'Revised announcement' } });
  fireEvent.change(screen.getByTestId('input-running-news-url'), { target: { value: 'https://example.net/revised' } });
  fireEvent.click(screen.getByTestId('button-save-running-news'));
  expect(mocks.update).toHaveBeenCalledWith({
    newsId: first.id,
    data: { title: 'Revised announcement', url: 'https://example.net/revised', isActive: true },
  }, expect.any(Object));
});

test('Admin can activate and delete items, and save an exact full-list order', () => {
  render(<AdminRunningNewsPanel />);
  fireEvent.click(screen.getByTestId(`button-toggle-running-news-${second.id}`));
  expect(mocks.update).toHaveBeenCalledWith({
    newsId: second.id, data: { title: second.title, url: null, isActive: true },
  }, expect.any(Object));

  fireEvent.click(screen.getByTestId(`button-running-news-up-${second.id}`));
  fireEvent.click(screen.getByTestId('button-save-running-news-order'));
  expect(mocks.updateOrder).toHaveBeenCalledWith({ data: { orderedNewsIds: [second.id, first.id] } }, expect.any(Object));

  fireEvent.click(screen.getByTestId(`button-delete-running-news-${first.id}`));
  expect(window.confirm).toHaveBeenCalled();
  expect(mocks.remove).toHaveBeenCalledWith({ newsId: first.id }, expect.any(Object));
});
