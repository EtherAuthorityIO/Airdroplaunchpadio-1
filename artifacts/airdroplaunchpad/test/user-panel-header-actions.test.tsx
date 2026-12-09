import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import UserPanelHeaderActions from '../src/components/user-panel-header-actions';

const mocks = vi.hoisted(() => ({
  footer: vi.fn(),
  inbox: vi.fn(),
  markRead: vi.fn(),
  invalidateQueries: vi.fn(),
}));

vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: mocks.invalidateQueries }),
}));

vi.mock('@workspace/api-client-react', () => ({
  getGetPublicFooterSettingsQueryKey: () => ['footer'],
  getListMyNotificationsQueryKey: () => ['notifications'],
  useGetPublicFooterSettings: mocks.footer,
  useListMyNotifications: mocks.inbox,
  useMarkNotificationRead: () => ({ mutate: mocks.markRead, isPending: false }),
}));

const notice = {
  id: 'cd8e8c36-c7da-4481-a1f1-aa99aeb4e1fe',
  subject: 'Campaign update',
  body: 'The new campaign starts tomorrow.',
  kind: 'announcement' as const,
  createdAt: '2026-12-01T08:00:00.000Z',
  readAt: null,
};

beforeEach(() => {
  mocks.footer.mockReset();
  mocks.inbox.mockReset();
  mocks.markRead.mockReset();
  mocks.invalidateQueries.mockReset();
  mocks.footer.mockReturnValue({
    data: { telegramChannelUrl: null, telegramGroupUrl: null },
    isLoading: false, isError: false, refetch: vi.fn(),
  });
  mocks.inbox.mockReturnValue({
    data: { items: [notice], unreadCount: 1 },
    isLoading: false, isError: false, refetch: vi.fn(),
  });
});

test('shows a Telegram icon that is inert when no links are configured', () => {
  render(<UserPanelHeaderActions />);
  expect(screen.getByTestId('button-header-telegram-disabled')).toBeDisabled();
  expect(screen.queryByTestId('menu-header-telegram')).not.toBeInTheDocument();
});

test('on the public homepage notification fetching waits until the inbox is opened', () => {
  render(<UserPanelHeaderActions pollWhileClosed={false} />);
  expect(mocks.inbox.mock.calls[0][0].query).toMatchObject({ enabled: false, refetchInterval: false });
  fireEvent.click(screen.getByTestId('button-header-notifications'));
  expect(mocks.inbox.mock.calls.at(-1)?.[0].query).toMatchObject({ enabled: true, refetchInterval: false });
});

test('shows only the configured Telegram destination', () => {
  mocks.footer.mockReturnValue({
    data: { telegramChannelUrl: null, telegramGroupUrl: 'https://t.me/airdroplaunchpad_chat' },
    isLoading: false, isError: false, refetch: vi.fn(),
  });
  render(<UserPanelHeaderActions />);
  fireEvent.click(screen.getByTestId('button-header-telegram'));
  expect(screen.getByTestId('link-header-telegram-group')).toHaveAttribute('href', 'https://t.me/airdroplaunchpad_chat');
  expect(screen.queryByTestId('link-header-telegram-channel')).not.toBeInTheDocument();
});

test('shows both Telegram destinations and the live unread count', () => {
  mocks.footer.mockReturnValue({
    data: {
      telegramChannelUrl: 'https://t.me/airdroplaunchpad_news',
      telegramGroupUrl: 'https://t.me/airdroplaunchpad_chat',
    },
    isLoading: false, isError: false, refetch: vi.fn(),
  });
  render(<UserPanelHeaderActions />);
  expect(screen.getByTestId('badge-header-unread-count')).toHaveTextContent('1');
  fireEvent.click(screen.getByTestId('button-header-telegram'));
  expect(screen.getByTestId('link-header-telegram-channel')).toHaveAttribute('href', 'https://t.me/airdroplaunchpad_news');
  expect(screen.getByTestId('link-header-telegram-group')).toHaveAttribute('href', 'https://t.me/airdroplaunchpad_chat');
});

test('notification bell opens current notices, marks one read, and links to the full inbox', () => {
  render(<UserPanelHeaderActions />);
  fireEvent.click(screen.getByTestId('button-header-notifications'));
  expect(screen.getByTestId(`header-notification-${notice.id}`)).toHaveTextContent(notice.subject);
  fireEvent.click(screen.getByTestId(`button-header-mark-read-${notice.id}`));
  expect(mocks.markRead).toHaveBeenCalledWith({ notificationId: notice.id }, expect.any(Object));
  expect(screen.getByTestId('link-header-see-all-notifications')).toHaveAttribute('href', '/panel/user#user-notifications');
});
