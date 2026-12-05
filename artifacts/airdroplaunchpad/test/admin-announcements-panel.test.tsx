import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import AdminAnnouncementsPanel from '../src/components/admin-announcements-panel';

const mocks = vi.hoisted(() => ({
  announcements: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  publish: vi.fn(),
  remove: vi.fn(),
  invalidateQueries: vi.fn(),
}));

vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: mocks.invalidateQueries }),
}));

vi.mock('@workspace/api-client-react', () => ({
  getListAdminDashboardAnnouncementsQueryKey: () => ['admin-announcements'],
  useListAdminDashboardAnnouncements: mocks.announcements,
  useCreateAdminDashboardAnnouncement: () => ({ mutate: mocks.create, isPending: false }),
  useUpdateAdminDashboardAnnouncement: () => ({ mutate: mocks.update, isPending: false }),
  usePublishAdminDashboardAnnouncement: () => ({ mutate: mocks.publish, isPending: false }),
  useDeleteAdminDashboardAnnouncement: () => ({ mutate: mocks.remove, isPending: false }),
}));

const draft = {
  id: '6d214cdd-2680-472b-b13b-a21a3750f364',
  subject: 'Upcoming maintenance',
  body: 'The dashboard will be read-only for 10 minutes.',
  status: 'draft' as const,
  createdAt: '2026-12-01T08:00:00.000Z',
  updatedAt: '2026-12-01T08:00:00.000Z',
  publishedAt: null,
};

beforeEach(() => {
  mocks.announcements.mockReset();
  mocks.announcements.mockReturnValue({
    data: { items: [] }, isLoading: false, isError: false, refetch: vi.fn(),
  });
  for (const mutation of [mocks.create, mocks.update, mocks.publish, mocks.remove, mocks.invalidateQueries]) {
    mutation.mockReset();
  }
  mocks.invalidateQueries.mockResolvedValue(undefined);
});

test('Admin can save announcement drafts with clear feedback', async () => {
  mocks.create.mockImplementation((_variables, options) => { void options.onSuccess(); });
  render(<AdminAnnouncementsPanel />);
  fireEvent.change(screen.getByTestId('input-announcement-subject'), { target: { value: 'New rewards' } });
  fireEvent.change(screen.getByTestId('input-announcement-body'), { target: { value: 'A new campaign is available.' } });
  fireEvent.click(screen.getByTestId('button-save-announcement'));
  expect(mocks.create).toHaveBeenCalledWith({
    data: { subject: 'New rewards', body: 'A new campaign is available.' },
  }, expect.any(Object));
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Draft saved.'));
  expect(mocks.invalidateQueries).toHaveBeenCalled();
});

test('Admin can publish and delete a notice with confirmation', () => {
  mocks.announcements.mockReturnValue({
    data: { items: [draft] }, isLoading: false, isError: false, refetch: vi.fn(),
  });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  render(<AdminAnnouncementsPanel />);
  fireEvent.click(screen.getByTestId(`button-publish-announcement-${draft.id}`));
  expect(mocks.publish).toHaveBeenCalledWith({ announcementId: draft.id }, expect.any(Object));
  fireEvent.click(screen.getByTestId(`button-delete-announcement-${draft.id}`));
  expect(window.confirm).toHaveBeenCalledWith('Delete “Upcoming maintenance”?');
  expect(mocks.remove).toHaveBeenCalledWith({ announcementId: draft.id }, expect.any(Object));
});

test('editing a published notice submits its content without changing its published state', () => {
  const published = { ...draft, status: 'published' as const, publishedAt: '2026-12-01T08:00:00.000Z' };
  mocks.announcements.mockReturnValue({
    data: { items: [published] }, isLoading: false, isError: false, refetch: vi.fn(),
  });
  render(<AdminAnnouncementsPanel />);
  fireEvent.click(screen.getByTestId(`button-edit-announcement-${draft.id}`));
  fireEvent.change(screen.getByTestId('input-announcement-subject'), { target: { value: 'Updated maintenance' } });
  fireEvent.change(screen.getByTestId('input-announcement-body'), { target: { value: 'The new time is 30 minutes.' } });
  fireEvent.click(screen.getByTestId('button-save-announcement'));
  expect(mocks.update).toHaveBeenCalledWith({
    announcementId: draft.id,
    data: { subject: 'Updated maintenance', body: 'The new time is 30 minutes.' },
  }, expect.any(Object));
});
