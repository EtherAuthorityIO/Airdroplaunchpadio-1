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
  message: 'A participant from India joined Airdrop Launchpad.',
  countryName: 'India',
  countryCode: 'IN',
  createdAt: '2026-11-29T10:00:00.000Z',
};
const secondActivity = {
  ...activity,
  id: '2b236c2d-35d9-4b9b-bd86-26f23333d999',
  eventType: 'task_completed',
  message: 'A participant completed a campaign task.',
  countryName: null,
  countryCode: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
  mocks.activityQuery = {
    data: {
      publicEnabled: true,
      notificationsPerMinute: 1,
      enabledEventTypes: ['user_joined', 'task_completed', 'referral_reward_accrued', 'claim_verified', 'deposit_verified', 'withdrawal_verified'],
      popupDurationSeconds: 5,
      minimumIntervalSeconds: 1,
      maxSimultaneousPopups: 1,
      items: [activity], popupEvents: [activity],
    },
    isLoading: false, isError: false, isFetching: false, refetch: vi.fn(),
  };
  mocks.settingsQuery = {
    data: {
      publicEnabled: true,
      notificationsPerMinute: 1,
      enabledEventTypes: ['user_joined', 'task_completed', 'referral_reward_accrued', 'claim_verified', 'deposit_verified', 'withdrawal_verified'],
      popupDurationSeconds: 5,
      minimumIntervalSeconds: 1,
      maxSimultaneousPopups: 1,
    },
    isLoading: false, isError: false, isFetching: false, refetch: vi.fn(),
  };
});

test('shows a flagged popup, allows dismissal, and removes it after the configured duration', () => {
  vi.useFakeTimers();
  try {
    render(<CommunityActivityStream />);
    expect(screen.getByText('A participant from India joined Airdrop Launchpad.')).toBeVisible();
    expect(screen.getAllByRole('img', { name: 'Country: India' }).length).toBeGreaterThan(0);
    expect(screen.getByTestId(`community-activity-popup-${activity.id}`)).toBeVisible();
    expect(screen.queryByTestId('section-community-activity')).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(4_999));
    expect(screen.getByTestId(`community-activity-popup-${activity.id}`)).toBeVisible();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByTestId(`community-activity-popup-${activity.id}`)).toHaveClass('animate-out');
    act(() => vi.advanceTimersByTime(180));
    expect(screen.queryByTestId(`community-activity-popup-${activity.id}`)).not.toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});

test('dismiss button closes and the activity is not shown again after navigation', () => {
  vi.useFakeTimers();
  try {
    const view = render(<CommunityActivityStream />);
    fireEvent.click(screen.getByTestId(`button-dismiss-community-popup-${activity.id}`));
    act(() => vi.advanceTimersByTime(180));
    expect(screen.queryByTestId(`community-activity-popup-${activity.id}`)).not.toBeInTheDocument();
    view.unmount();
    render(<CommunityActivityStream />);
    expect(screen.queryByTestId(`community-activity-popup-${activity.id}`)).not.toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});

test('shows one popup at a time and presents the next after the first leaves', () => {
  vi.useFakeTimers();
  try {
    mocks.activityQuery = {
      data: {
        publicEnabled: true,
        notificationsPerMinute: 3,
        enabledEventTypes: ['user_joined', 'task_completed'],
        popupDurationSeconds: 7,
        items: [activity, secondActivity],
        popupEvents: [activity, secondActivity],
      },
      isLoading: false, isError: false, isFetching: false, refetch: vi.fn(),
    };
    render(<CommunityActivityStream />);
    expect(screen.getByTestId(`community-activity-popup-${activity.id}`)).toBeVisible();
    expect(screen.queryByTestId(`community-activity-popup-${secondActivity.id}`)).not.toBeInTheDocument();
    expect(screen.getAllByTestId(/^community-activity-popup-/)).toHaveLength(1);
    act(() => vi.advanceTimersByTime(7_180));
    expect(screen.getByTestId(`community-activity-popup-${secondActivity.id}`)).toBeVisible();
    expect(screen.queryByTestId(`community-activity-popup-${activity.id}`)).not.toBeInTheDocument();
    expect(screen.getAllByTestId(/^community-activity-popup-/)).toHaveLength(1);
  } finally {
    vi.useRealTimers();
  }
});

test('the Admin form saves every configured activity control', async () => {
  mocks.update.mockImplementation((_input, callbacks) => {
    callbacks.onSuccess({
      publicEnabled: false,
      notificationsPerMinute: 3,
      enabledEventTypes: ['user_joined', 'claim_verified'],
      popupDurationSeconds: 7,
      minimumIntervalSeconds: 12,
      maxSimultaneousPopups: 2,
    });
  });
  render(<AdminCommunityActivityPanel />);
  fireEvent.click(screen.getByTestId('switch-public-community-activity'));
  fireEvent.click(screen.getByTestId('checkbox-community-event-task_completed'));
  fireEvent.change(screen.getByTestId('select-community-activity-rate'), { target: { value: '3' } });
  fireEvent.change(screen.getByTestId('select-community-activity-duration'), { target: { value: '7' } });
  fireEvent.change(screen.getByTestId('input-community-activity-spacing'), { target: { value: '12' } });
  fireEvent.change(screen.getByTestId('select-community-activity-simultaneous'), { target: { value: '2' } });
  fireEvent.submit(screen.getByTestId('form-admin-community-activity'));

  expect(mocks.update).toHaveBeenCalledWith(
    { data: {
      publicEnabled: false,
      notificationsPerMinute: 3,
      enabledEventTypes: ['user_joined', 'referral_reward_accrued', 'claim_verified', 'deposit_verified', 'withdrawal_verified'],
      popupDurationSeconds: 7,
      minimumIntervalSeconds: 12,
      maxSimultaneousPopups: 2,
    } },
    expect.objectContaining({ onSuccess: expect.any(Function), onError: expect.any(Function) }),
  );
  expect(await screen.findByTestId('status-admin-community-activity')).toHaveTextContent('settings saved');
});

test('the Admin form displays safe server error details and a copy action', async () => {
  mocks.update.mockImplementation((_input, callbacks) => {
    callbacks.onError({ data: { error: { message: 'Settings database unavailable', code: 'SETTINGS_UNAVAILABLE', requestId: 'request-123' } } });
  });
  render(<AdminCommunityActivityPanel />);
  fireEvent.submit(screen.getByTestId('form-admin-community-activity'));
  expect(await screen.findByTestId('error-details-admin-community-activity')).toHaveTextContent('Settings database unavailable');
  expect(screen.getByTestId('error-details-admin-community-activity')).toHaveTextContent('Code: SETTINGS_UNAVAILABLE');
  fireEvent.click(screen.getByTestId('button-copy-admin-community-activity-error'));
  expect(await screen.findByRole('status')).toHaveTextContent(/copied|copy unavailable/i);
});

test('disabled pop-ups render no fixed activity list or notification', () => {
  mocks.activityQuery = {
    data: {
      publicEnabled: false,
      notificationsPerMinute: 1,
      popupDurationSeconds: 5,
      items: [activity],
      popupEvents: [],
    },
    isLoading: false, isError: false, isFetching: false, refetch: vi.fn(),
  };
  render(<CommunityActivityStream />);
  expect(screen.queryByTestId('section-community-activity')).not.toBeInTheDocument();
  expect(screen.queryByTestId('community-activity-popups')).not.toBeInTheDocument();
  expect(screen.queryByTestId(`community-activity-popup-${activity.id}`)).not.toBeInTheDocument();
});

test('does not show an already-published event after Admin disables its type', () => {
  mocks.activityQuery.data.enabledEventTypes = ['task_completed'];
  render(<CommunityActivityStream />);
  expect(screen.queryByTestId(`community-activity-popup-${activity.id}`)).not.toBeInTheDocument();
  expect(screen.queryByTestId('section-community-activity')).not.toBeInTheDocument();
});

test('applies dynamically configured six-second duration', () => {
  vi.useFakeTimers();
  try {
    mocks.activityQuery.data.popupDurationSeconds = 6;
    render(<CommunityActivityStream />);
    expect(screen.getByTestId(`community-activity-popup-${activity.id}`)).toBeVisible();
    act(() => vi.advanceTimersByTime(6_000));
    expect(screen.getByTestId(`community-activity-popup-${activity.id}`)).toHaveClass('animate-out');
    act(() => vi.advanceTimersByTime(180));
    expect(screen.queryByTestId(`community-activity-popup-${activity.id}`)).not.toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});

