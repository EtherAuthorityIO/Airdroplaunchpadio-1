import { beforeEach, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import PushEditor from '../src/components/browser-push/push-editor';

const m = vi.hoisted(() => ({
  detail: vi.fn(), create: vi.fn(), update: vi.fn(), del: vi.fn(), send: vi.fn(),
  duplicate: vi.fn(), cancel: vi.fn(), archive: vi.fn(), restore: vi.fn(),
  request: vi.fn(), confirm: vi.fn(), deliveries: vi.fn(), categories: vi.fn(), audience: vi.fn(),
  mut: (fn: (...args: unknown[]) => unknown) => () => ({ mutate: fn, mutateAsync: fn, isPending: false }),
}));

vi.mock('@workspace/api-client-react', () => ({
  getGetAdminBrowserPushNotificationQueryKey: (id: string) => ['detail', id],
  getListAdminBrowserPushNotificationsQueryKey: () => ['list'],
  getGetAdminBrowserPushAnalyticsQueryKey: () => ['analytics'],
  getListAdminBrowserPushDeliveriesQueryKey: (id: string) => ['deliveries', id],
  getListAdminBrowserPushCategoriesQueryKey: () => ['categories'],
  getGetAdminBrowserPushAudienceEstimateQueryKey: (p?: unknown) => ['audience', p],
  useGetAdminBrowserPushNotification: m.detail,
  useCreateAdminBrowserPushNotification: m.mut(m.create),
  useUpdateAdminBrowserPushNotification: m.mut(m.update),
  useDeleteAdminBrowserPushNotification: m.mut(m.del),
  useSendAdminBrowserPushNotification: m.mut(m.send),
  useDuplicateAdminBrowserPushNotification: m.mut(m.duplicate),
  useCancelAdminBrowserPushNotification: m.mut(m.cancel),
  useArchiveAdminBrowserPushNotification: m.mut(m.archive),
  useRestoreAdminBrowserPushNotification: m.mut(m.restore),
  useRequestAdminBrowserPushMediaUpload: m.mut(m.request),
  useConfirmAdminBrowserPushMediaUpload: m.mut(m.confirm),
  useListAdminBrowserPushDeliveries: m.deliveries,
  useListAdminBrowserPushCategories: m.categories,
  useGetAdminBrowserPushAudienceEstimate: m.audience,
}));

const counts = { recipients: 0, pending: 0, attempting: 0, accepted: 0, failed: 0, unknown: 0, skipped: 0, displayRequests: 0, clicks: 0 };
const draft = {
  id: 'n1', version: 3, title: 'Claim window', message: 'Opens soon', destinationUrl: null,
  categoryId: null, categoryName: null, audienceType: 'all_subscribed' as const,
  mediaId: null, mediaKind: 'image' as const, mediaPreviewUrl: null, status: 'draft' as const,
  scheduledAt: null, queuedAt: null, finishedAt: null, cancelledAt: null, archivedAt: null,
  failureCode: null, createdBy: 'admin-1', createdAt: '2025-01-01T00:00:00Z', updatedAt: '2025-01-01T00:00:00Z', counts,
};

const renderEditor = (props: Partial<React.ComponentProps<typeof PushEditor>> = {}) => render(<QueryClientProvider client={new QueryClient()}>
  <PushEditor initialId="n1" sendBlockedReason={null} onIdAssigned={vi.fn()} onDirtyChange={vi.fn()} onClose={vi.fn()} onDeleted={vi.fn()} {...props} />
</QueryClientProvider>);

beforeEach(() => {
  vi.clearAllMocks();
  m.detail.mockReturnValue({ data: draft, isLoading: false, isError: false, refetch: vi.fn() });
  m.deliveries.mockReturnValue({ data: undefined, isLoading: true, isError: false });
  m.categories.mockReturnValue({ data: { items: [{ id: 'cat-1', slug: 'general-announcement', name: 'General Announcement', description: null, enabled: true, isSystem: true, sortOrder: 10, notificationCount: 0, createdAt: '2025-01-01T00:00:00Z', updatedAt: '2025-01-01T00:00:00Z' }] }, isLoading: false, isError: false });
  m.audience.mockReturnValue({ data: { audienceType: 'all_subscribed', eligibleSubscriptions: 12, estimatedUsers: 4 }, isLoading: false, isError: false });
});

test('saving an edit calls update with expectedVersion and never sends', () => {
  renderEditor();
  fireEvent.change(screen.getByTestId('input-push-title'), { target: { value: 'Claim window moved' } });
  fireEvent.click(screen.getByTestId('button-push-save'));
  expect(m.update).toHaveBeenCalledTimes(1);
  expect(m.update.mock.calls[0][0]).toMatchObject({ notificationId: 'n1', data: { title: 'Claim window moved', expectedVersion: 3, status: 'draft' } });
  expect(m.send).not.toHaveBeenCalled();
});

test('new draft requires title and message, and guides save-first for media', () => {
  m.detail.mockReturnValue({ data: undefined, isLoading: false, isError: false, refetch: vi.fn() });
  renderEditor({ initialId: null });
  expect(screen.getByTestId('text-save-first')).toBeVisible();
  fireEvent.click(screen.getByTestId('button-push-save'));
  expect(m.create).not.toHaveBeenCalled();
  expect(screen.getByTestId('text-push-field-error')).toBeVisible();
});

test('send requires confirmation before the mutation runs', () => {
  renderEditor();
  fireEvent.click(screen.getByTestId('button-push-send'));
  expect(m.send).not.toHaveBeenCalled();
  expect(screen.getByTestId('dialog-push-send')).toHaveTextContent('cannot be recalled');
  fireEvent.click(screen.getByTestId('dialog-push-send-cancel'));
  expect(m.send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('button-push-send'));
  fireEvent.click(screen.getByTestId('dialog-push-send-confirm'));
  expect(m.send.mock.calls[0][0]).toEqual({ notificationId: 'n1', data: { expectedVersion: 3 } });
});

test('send is blocked with guidance when config is disabled', () => {
  renderEditor({ sendBlockedReason: 'Sending is disabled in Settings.' });
  expect(screen.getByTestId('button-push-send')).toBeDisabled();
  expect(screen.getByTestId('text-send-blocked')).toHaveTextContent('Sending is disabled');
});

test('delete requires confirmation', () => {
  renderEditor();
  fireEvent.click(screen.getByTestId('button-push-delete'));
  expect(m.del).not.toHaveBeenCalled();
  expect(screen.getByTestId('dialog-push-delete')).toHaveTextContent('canceled');
  fireEvent.click(screen.getByTestId('dialog-push-delete-confirm'));
  expect(m.del.mock.calls[0][0]).toEqual({ notificationId: 'n1', data: { expectedVersion: 3 } });
});

test('upload error is shown and cleared on the next attempt', async () => {
  m.request.mockRejectedValueOnce(new Error('Upload slot unavailable'));
  m.request.mockImplementationOnce(() => new Promise(() => {}));
  renderEditor();
  const input = screen.getByTestId('input-push-media');
  const file = new File(['x'], 'a.png', { type: 'image/png' });
  fireEvent.change(input, { target: { files: [file] } });
  expect(await screen.findByTestId('error-push-upload')).toHaveTextContent('Upload slot unavailable');
  fireEvent.change(input, { target: { files: [file] } });
  await waitFor(() => expect(screen.queryByTestId('error-push-upload')).not.toBeInTheDocument());
});

test('sent notifications are read-only but deletable', () => {
  m.detail.mockReturnValue({ data: { ...draft, status: 'sent' }, isLoading: false, isError: false, refetch: vi.fn() });
  renderEditor();
  expect(screen.queryByTestId('button-push-save')).not.toBeInTheDocument();
  expect(screen.getByTestId('button-push-delete')).toBeEnabled();
});

test('adopts a newer polled server version when clean so Delete uses it', () => {
  const { rerender } = renderEditor();
  m.detail.mockReturnValue({ data: { ...draft, status: 'scheduled', scheduledAt: '2099-01-01T00:00:00Z', version: 5 }, isLoading: false, isError: false, refetch: vi.fn() });
  rerender(<QueryClientProvider client={new QueryClient()}><PushEditor initialId="n1" sendBlockedReason={null} onIdAssigned={vi.fn()} onDirtyChange={vi.fn()} onClose={vi.fn()} onDeleted={vi.fn()} /></QueryClientProvider>);
  fireEvent.click(screen.getByTestId('button-push-delete'));
  fireEvent.click(screen.getByTestId('dialog-push-delete-confirm'));
  expect(m.del.mock.calls[0][0]).toEqual({ notificationId: 'n1', data: { expectedVersion: 5 } });
});

test('keeps dirty edits and their conflict version when a newer server version arrives', () => {
  const { rerender } = renderEditor();
  fireEvent.change(screen.getByTestId('input-push-title'), { target: { value: 'Local edit' } });
  m.detail.mockReturnValue({ data: { ...draft, title: 'Server edit', version: 6 }, isLoading: false, isError: false, refetch: vi.fn() });
  rerender(<QueryClientProvider client={new QueryClient()}><PushEditor initialId="n1" sendBlockedReason={null} onIdAssigned={vi.fn()} onDirtyChange={vi.fn()} onClose={vi.fn()} onDeleted={vi.fn()} /></QueryClientProvider>);
  expect(screen.getByTestId('input-push-title')).toHaveValue('Local edit');
  fireEvent.click(screen.getByTestId('button-push-save'));
  expect(m.update.mock.calls[0][0]).toMatchObject({ data: { title: 'Local edit', expectedVersion: 3 } });
});

test('save hint distinguishes draft and schedule', () => {
  renderEditor();
  expect(screen.getByTestId('text-save-hint')).toHaveTextContent('Saving a draft never sends.');
  fireEvent.click(screen.getByTestId('radio-push-scheduled'));
  expect(screen.getByTestId('text-save-hint')).toHaveTextContent('enables automatic delivery');
});

test('supports category, audience estimate, desktop/mobile preview, duplicate, cancel schedule, and archive', () => {
  renderEditor();
  expect(screen.getByTestId('push-audience-estimate')).toHaveTextContent('12');
  fireEvent.change(screen.getByTestId('select-push-category'), { target: { value: 'cat-1' } });
  fireEvent.change(screen.getByTestId('select-push-audience'), { target: { value: 'signed_in_users' } });
  fireEvent.click(screen.getByTestId('button-preview-mobile'));
  expect(screen.getByTestId('button-preview-mobile')).toHaveAttribute('aria-checked', 'true');
  fireEvent.click(screen.getByTestId('button-push-save'));
  expect(m.update.mock.calls[0][0]).toMatchObject({
    notificationId: 'n1',
    data: { categoryId: 'cat-1', audienceType: 'signed_in_users', expectedVersion: 3 },
  });
  fireEvent.click(screen.getByTestId('button-push-duplicate'));
  expect(m.duplicate).toHaveBeenCalledWith({ notificationId: 'n1' }, expect.anything());
  fireEvent.click(screen.getByTestId('button-push-archive'));
  expect(m.archive).toHaveBeenCalledWith({ notificationId: 'n1', data: { expectedVersion: 3 } }, expect.anything());
});

test('scheduled notifications require confirmation before cancelling', () => {
  m.detail.mockReturnValue({ data: { ...draft, status: 'scheduled', scheduledAt: '2099-01-01T00:00:00Z' }, isLoading: false, isError: false, refetch: vi.fn() });
  renderEditor();
  fireEvent.click(screen.getByTestId('button-push-cancel-schedule'));
  expect(m.cancel).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('dialog-push-cancel-confirm'));
  expect(m.cancel).toHaveBeenCalledWith({ notificationId: 'n1', data: { expectedVersion: 3 } }, expect.anything());
});
