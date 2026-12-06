import { render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import PublicFooter from '../src/components/public-footer';

const { query } = vi.hoisted(() => ({ query: vi.fn() }));

vi.mock('@workspace/api-client-react', () => ({
  getGetPublicFooterSettingsQueryKey: () => ['site-footer'],
  useGetPublicFooterSettings: query,
  getGetPublicOfficialSocialAccountsQueryKey: () => ['official-social-public'],
  useGetPublicOfficialSocialAccounts: () => ({
    data: { items: [] }, isLoading: false, isError: false, refetch: vi.fn(),
  }),
}));

beforeEach(() => {
  query.mockReturnValue({
    data: {
      socialLinks: [{ platform: 'youtube', url: 'https://youtube.com/@airdroplaunchpad' }],
      telegramSupportUrl: null,
      telegramChannelUrl: null,
      telegramGroupUrl: null,
      supportEmail: null,
      footerText: 'Airdrop Launchpad campaign information.',
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  });
});

test('footer keeps support links and uses the official account section instead of legacy icons', () => {
  render(<PublicFooter />);
  expect(screen.getByTestId('link-footer-live-chat')).toHaveAttribute('href', '/support?mode=chat');
  expect(screen.getByTestId('link-footer-query')).toHaveAttribute('href', '/support?mode=query');
  expect(screen.queryByTestId('link-footer-social-youtube')).not.toBeInTheDocument();
  expect(screen.queryByTestId('link-footer-social-instagram')).not.toBeInTheDocument();
  expect(screen.queryByTestId('link-footer-telegram-support')).not.toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Only Trust Our Official Accounts' })).toBeInTheDocument();
});

test('footer remains reachable with chat and query when public settings fail', () => {
  query.mockReturnValue({ data: undefined, isLoading: false, isError: true, refetch: vi.fn() });
  render(<PublicFooter />);
  expect(screen.getByRole('alert')).toHaveTextContent('Footer settings could not load.');
  expect(screen.getByRole('link', { name: 'Live chat' })).toHaveAttribute('href', '/support?mode=chat');
  expect(screen.getByRole('link', { name: 'Submit a query' })).toHaveAttribute('href', '/support?mode=query');
});

test('configured Telegram support links directly to its validated support address', () => {
  query.mockReturnValue({
    data: {
      socialLinks: [],
      telegramSupportUrl: 'https://t.me/airdroplaunchpad_help',
      telegramChannelUrl: 'https://t.me/airdroplaunchpad_news',
      telegramGroupUrl: 'https://t.me/airdroplaunchpad_chat',
      supportEmail: null,
      footerText: 'Airdrop Launchpad campaign information.',
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  });
  render(<PublicFooter />);
  expect(screen.getByTestId('link-footer-telegram-support')).toHaveAttribute('href', 'https://t.me/airdroplaunchpad_help');
  expect(screen.getByTestId('link-footer-telegram-support')).toHaveAttribute('target', '_blank');
  expect(screen.getByTestId('link-footer-telegram-channel')).toHaveAttribute('href', 'https://t.me/airdroplaunchpad_news');
  expect(screen.getByTestId('link-footer-telegram-group')).toHaveAttribute('href', 'https://t.me/airdroplaunchpad_chat');
});
