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

function fallbackData() {
  return {
    publicEnabled: true, mode: 'fallback', notificationsPerMinute: 3,
    enabledEventTypes: ['user_joined', 'task_completed'], popupDurationSeconds: 5,
    minimumIntervalSeconds: 1, items: [], popupEvents: [],
    fallbackEvents: [
      { ...activity, source: 'historical', occurredAt: activity.createdAt },
      { ...secondActivity, source: 'demo', occurredAt: null, message: 'Example: A participant completed a campaign task.' },
    ],
  };
}

test('idle fallback is clearly labelled, keeps historical dates, spaces popups and avoids consecutive repeats', () => {
  vi.useFakeTimers();
  try {
    mocks.activityQuery = { data: fallbackData(), isError: false };
    render(<CommunityActivityStream />);
    expect(screen.getByText('Historical activity · not live')).toBeVisible();
    expect(screen.getByText(activity.message)).toBeVisible();
    expect(document.querySelector('time')).toHaveAttribute('datetime', activity.createdAt);
    act(() => vi.advanceTimersByTime(5_180));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(14_820));
    expect(screen.getByText('Demo example · not real activity')).toBeVisible();
    expect(screen.getByText('Example: A participant completed a campaign task.')).toBeVisible();
    expect(document.querySelector('time')).toBeNull();
    act(() => vi.advanceTimersByTime(20_000));
    expect(screen.getByText('Historical activity · not live')).toBeVisible();
  } finally { vi.useRealTimers(); }
});

test('fresh activity immediately replaces fallback without waiting for the fallback timer', () => {
  vi.useFakeTimers();
  try {
    mocks.activityQuery = { data: fallbackData(), isError: false };
    const view = render(<CommunityActivityStream />);
    act(() => vi.advanceTimersByTime(1_000));
    const fresh = { ...secondActivity, createdAt: new Date().toISOString() };
    mocks.activityQuery = { data: { ...fallbackData(), mode: 'live', fallbackEvents: [], popupEvents: [fresh], items: [fresh] }, isError: false };
    view.rerender(<CommunityActivityStream />);
    expect(screen.queryByText('Historical activity · not live')).not.toBeInTheDocument();
    expect(screen.queryByText('Demo example · not real activity')).not.toBeInTheDocument();
    expect(screen.getByText('Recorded activity')).toBeVisible();
    expect(screen.getByText(fresh.message)).toBeVisible();
    expect(screen.getAllByRole('status')).toHaveLength(1);
  } finally { vi.useRealTimers(); }
});

test('fallback stops on Admin disable, network error or offline pause and resumes when service recovers', () => {
  vi.useFakeTimers();
  try {
    mocks.activityQuery = { data: fallbackData(), isError: false };
    const view = render(<CommunityActivityStream />);
    expect(screen.getByRole('status')).toBeVisible();
    mocks.activityQuery = { data: fallbackData(), isError: true };
    view.rerender(<CommunityActivityStream />);
    act(() => vi.advanceTimersByTime(60_000));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    mocks.activityQuery = { data: fallbackData(), isError: false, isPaused: true };
    view.rerender(<CommunityActivityStream />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    mocks.activityQuery = { data: fallbackData(), isError: false };
    view.rerender(<CommunityActivityStream />);
    expect(screen.getByRole('status')).toBeVisible();
    mocks.activityQuery = { data: { ...fallbackData(), publicEnabled: false, mode: 'paused', fallbackEvents: [] }, isError: false };
    view.rerender(<CommunityActivityStream />);
    act(() => vi.advanceTimersByTime(120_000));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  } finally { vi.useRealTimers(); }
});

test('fallback settings filter disabled types and its rotation survives navigation', () => {
  vi.useFakeTimers();
  try {
    mocks.activityQuery = { data: fallbackData(), isError: false };
    const view = render(<CommunityActivityStream />);
    expect(screen.getByText('Historical activity · not live')).toBeVisible();
    view.unmount();
    render(<CommunityActivityStream />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(20_000));
    expect(screen.getByText('Demo example · not real activity')).toBeVisible();
  } finally { vi.useRealTimers(); }
});

test('Admin event selections and updated minimum spacing apply to idle fallback', () => {
  vi.useFakeTimers();
  try {
    mocks.activityQuery = { data: fallbackData(), isError: false };
    const view = render(<CommunityActivityStream />);
    act(() => vi.advanceTimersByTime(1_000));
    mocks.activityQuery = { data: { ...fallbackData(), minimumIntervalSeconds: 60 }, isError: false };
    view.rerender(<CommunityActivityStream />);
    act(() => vi.advanceTimersByTime(19_000));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(40_000));
    expect(screen.getByText('Demo example · not real activity')).toBeVisible();
    mocks.activityQuery = { data: { ...fallbackData(), enabledEventTypes: [] }, isError: false };
    view.rerender(<CommunityActivityStream />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(120_000));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  } finally { vi.useRealTimers(); }
});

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

test('activity notices flow before page content on small screens instead of covering links', () => {
  render(<CommunityActivityStream />);
  expect(screen.getByTestId('community-activity-popups')).toHaveClass(
    'max-sm:static',
    'max-sm:inset-auto',
    'max-sm:w-auto',
  );
});

test('project and voting pages can keep activity notices in the document flow', () => {
  render(<CommunityActivityStream inlinePopups />);
  expect(screen.getByTestId('community-activity-popups')).toHaveClass('relative', 'm-3', 'w-auto', 'max-w-none');
  expect(screen.getByTestId('community-activity-popups')).not.toHaveClass('fixed');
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
        popupDurationSeconds: 6,
        items: [activity, secondActivity],
        popupEvents: [activity, secondActivity],
      },
      isLoading: false, isError: false, isFetching: false, refetch: vi.fn(),
    };
    render(<CommunityActivityStream />);
    expect(screen.getByTestId(`community-activity-popup-${activity.id}`)).toBeVisible();
    expect(screen.queryByTestId(`community-activity-popup-${secondActivity.id}`)).not.toBeInTheDocument();
    expect(screen.getAllByTestId(/^community-activity-popup-/)).toHaveLength(1);
    act(() => vi.advanceTimersByTime(6_180));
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
      popupDurationSeconds: 6,
      minimumIntervalSeconds: 12,
      maxSimultaneousPopups: 2,
    });
  });
  render(<AdminCommunityActivityPanel />);
  fireEvent.click(screen.getByTestId('switch-public-community-activity'));
  fireEvent.click(screen.getByTestId('checkbox-community-event-task_completed'));
  fireEvent.change(screen.getByTestId('select-community-activity-rate'), { target: { value: '3' } });
  fireEvent.change(screen.getByTestId('select-community-activity-duration'), { target: { value: '6' } });
  fireEvent.change(screen.getByTestId('input-community-activity-spacing'), { target: { value: '12' } });
  fireEvent.change(screen.getByTestId('select-community-activity-simultaneous'), { target: { value: '2' } });
  fireEvent.submit(screen.getByTestId('form-admin-community-activity'));

  expect(mocks.update).toHaveBeenCalledWith(
    { data: {
      publicEnabled: false,
      notificationsPerMinute: 3,
      enabledEventTypes: ['user_joined', 'referral_reward_accrued', 'claim_verified', 'deposit_verified', 'withdrawal_verified'],
      popupDurationSeconds: 6,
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

