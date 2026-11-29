import { beforeEach, expect, test, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import CommunityActivityStream from '../src/components/community-activity-stream';
import AdminCommunityActivityPanel from '../src/components/admin-community-activity-panel';

const mocks = vi.hoisted(() => ({
  activityQuery: {} as Record<string, unknown>,
  settingsQuery: {} as Record<string, unknown>,
  update: vi.fn(),
  invalidate: vi.fn(),
}));

vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: mocks.invalidate }),
}));

vi.mock('@workspace/api-client-react', () => ({
  useListCommunityActivities: () => mocks.activityQuery,
  useGetAdminCommunityActivitySettings: () => mocks.settingsQuery,
  useUpdateAdminCommunityActivitySettings: () => ({ mutate: mocks.update, isPending: false }),
  getGetAdminCommunityActivitySettingsQueryKey: () => ['admin-activity-settings'],
}));

const activity = {
  id: '1a236c2d-35d9-4b9b-bd86-26f23333d999',
  eventType: 'user_joined',
  message: 'Someone joined from India.',
  countryName: 'India',
  createdAt: '2026-11-29T10:00:00.000Z',
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.activityQuery = {
    data: { publicEnabled: true, notificationsPerMinute: 1, popupDurationSeconds: 5, items: [activity], popupEvents: [activity] },
    isLoading: false, isError: false, isFetching: false, refetch: vi.fn(),
  };
  mocks.settingsQuery = {
    data: { publicEnabled: true, notificationsPerMinute: 1, popupDurationSeconds: 5 },
    isLoading: false, isError: false, isFetching: false, refetch: vi.fn(),
  };
});

test('shows the latest activity and removes a popup after exactly five seconds', () => {
  vi.useFakeTimers();
  try {
    render(<CommunityActivityStream />);
    expect(screen.getAllByText('Someone joined from India.').length).toBeGreaterThan(0);
    expect(screen.getByTestId(`community-activity-popup-${activity.id}`)).toBeVisible();
    act(() => vi.advanceTimersByTime(4_999));
    expect(screen.getByTestId(`community-activity-popup-${activity.id}`)).toBeVisible();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.queryByTestId(`community-activity-popup-${activity.id}`)).not.toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});

test('the Admin rate selector and public visibility switch save real settings', () => {
  mocks.update.mockImplementation((_input, callbacks) => {
    callbacks.onSuccess({ publicEnabled: false, notificationsPerMinute: 3, popupDurationSeconds: 5 });
  });
  render(<AdminCommunityActivityPanel />);
  fireEvent.click(screen.getByTestId('switch-public-community-activity'));
  fireEvent.change(screen.getByTestId('select-community-activity-rate'), { target: { value: '3' } });
  fireEvent.submit(screen.getByTestId('form-admin-community-activity'));

  expect(mocks.update).toHaveBeenCalledWith(
    { data: { publicEnabled: false, notificationsPerMinute: 3 } },
    expect.objectContaining({ onSuccess: expect.any(Function), onError: expect.any(Function) }),
  );
  expect(screen.getByTestId('text-community-activity-duration')).toHaveTextContent('5 seconds · fixed');
});

test('public feed still shows stored activities while pop-ups are disabled', () => {
  mocks.activityQuery = {
    data: { publicEnabled: false, notificationsPerMinute: 1, popupDurationSeconds: 5, items: [activity], popupEvents: [] },
    isLoading: false, isError: false, isFetching: false, refetch: vi.fn(),
  };
  render(<CommunityActivityStream />);
  expect(screen.getByText('Someone joined from India.')).toBeVisible();
  expect(screen.getByText('Pop-ups paused')).toBeVisible();
  expect(screen.queryByTestId(`community-activity-popup-${activity.id}`)).not.toBeInTheDocument();
});
