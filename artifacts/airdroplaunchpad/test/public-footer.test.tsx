import { render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import PublicFooter from '../src/components/public-footer';

const { query } = vi.hoisted(() => ({ query: vi.fn() }));

vi.mock('@workspace/api-client-react', () => ({
  getGetPublicFooterSettingsQueryKey: () => ['site-footer'],
  useGetPublicFooterSettings: query,
  useCreateNewsletterSubscription: () => ({ mutate: vi.fn(), isPending: false }),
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

test('footer keeps support links, groups official social channels, and omits Admin login', () => {
  render(<PublicFooter />);
  expect(screen.getByTestId('link-footer-live-chat')).toHaveAttribute('href', '/support?mode=chat');
  expect(screen.getByTestId('link-footer-query')).toHaveAttribute('href', '/support?mode=query');
  expect(screen.getByTestId('link-footer-project-owner')).toHaveAttribute('href', '/panel/project_desk');
  expect(screen.getByTestId('link-footer-project-owner')).toHaveTextContent('Project Owner / Get Listed');
  expect(screen.getByTestId('link-footer-stay-safe')).toHaveTextContent('Stay Safe Guide');
  expect(screen.getByTestId('link-footer-stay-safe')).toHaveAttribute('href', '/stay-safe');
  expect(screen.queryByTestId('link-footer-admin-login')).not.toBeInTheDocument();
  expect(screen.getByTestId('section-official-social-accounts')).toBeInTheDocument();
  expect(screen.queryByTestId('link-footer-social-youtube')).not.toBeInTheDocument();
  expect(screen.queryByTestId('link-footer-social-instagram')).not.toBeInTheDocument();
  expect(screen.queryByTestId('link-footer-telegram-support')).not.toBeInTheDocument();
  expect(screen.getByText('Official Social Channels')).toBeInTheDocument();
  expect(screen.getByTestId('footer-copyright')).toHaveTextContent('Airdrop Launchpad. All rights reserved.');
});

test('footer remains reachable with chat and query when public settings fail', () => {
  query.mockReturnValue({ data: undefined, isLoading: false, isError: true, refetch: vi.fn() });
  render(<PublicFooter />);
  expect(screen.getByRole('alert')).toHaveTextContent('Some footer links could not load.');
  expect(screen.getByRole('link', { name: 'Live chat' })).toHaveAttribute('href', '/support?mode=chat');
  expect(screen.getByRole('link', { name: 'Submit a query' })).toHaveAttribute('href', '/support?mode=query');
  expect(screen.getByTestId('link-footer-project-owner')).toHaveAttribute('href', '/panel/project_desk');
  expect(screen.queryByTestId('link-footer-admin-login')).not.toBeInTheDocument();
});

test('Explore footer links appear in the requested sequence with campaign filters', () => {
  render(<PublicFooter />);
  const expected = [
    'Home', 'E-Voting Airdrops', 'Upcoming Airdrops', 'Running Airdrops',
    'Inactive Airdrops', 'Completed Airdrops', 'Airdrop Calendar', 'Community updates', 'FAQ', 'Airdrop Alert',
  ];
  const explore = screen.getByRole('navigation', { name: 'Explore' });
  expect([...explore.querySelectorAll('a,button')].map((node) => node.textContent)).toEqual(expected);
  expect(screen.getByTestId('link-footer-explore-running-airdrops')).toHaveAttribute('href', '/discover#discovery-published-projects-status-running');
  expect(screen.getByTestId('link-footer-explore-e-voting-airdrops')).toHaveAttribute('href', '/community-voting');
  expect(screen.getByTestId('link-footer-explore-faq')).toHaveAttribute('href', '/#faq');
  expect(screen.getByTestId('button-footer-browser-alerts')).toBeInTheDocument();
  expect(screen.getByTestId('section-newsletter-signup')).toBeInTheDocument();
});

test('Project Owner and temporary Admin links remain visible while footer settings load', () => {
  query.mockReturnValue({ data: undefined, isLoading: true, isError: false, refetch: vi.fn() });
  render(<PublicFooter />);
  expect(screen.getByTestId('link-footer-project-owner')).toHaveAttribute('href', '/panel/project_desk');
  expect(screen.queryByTestId('link-footer-admin-login')).not.toBeInTheDocument();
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
