import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { Router } from 'wouter';
import UserAccountMenu from '../src/components/user-account-menu';

const mocks = vi.hoisted(() => ({
  signOut: vi.fn(),
  profile: { data: { telegramUsername: 'alice_tg' } },
}));

vi.mock('@workspace/api-client-react', () => ({
  getGetAccountProfileQueryKey: () => ['/api/account/profile'],
  useGetAccountProfile: () => mocks.profile,
}));

vi.mock('@/lib/app-auth', () => ({
  useUser: () => ({
    user: {
      id: 'user-1',
      fullName: 'Test User',
      firstName: 'Test',
      primaryEmailAddress: { emailAddress: 'test@example.com' },
    },
  }),
  useClerk: () => ({ signOut: mocks.signOut }),
}));

beforeEach(() => {
  mocks.signOut.mockReset().mockResolvedValue(undefined);
  window.history.replaceState({}, '', '/');
});

test('groups User Dashboard account destinations and sign-out in the profile menu', async () => {
  render(<Router><UserAccountMenu /></Router>);
  expect(screen.getByTestId('button-user-account-menu')).toHaveTextContent('@alice_tg');
  fireEvent.pointerDown(screen.getByTestId('button-user-account-menu'), { button: 0, ctrlKey: false, pointerType: 'mouse' });

  expect(screen.getByTestId('menu-link-user-dashboard')).toHaveAttribute('href', '/panel/user');
  expect(screen.getByTestId('menu-link-user-account')).toHaveAttribute('href', '/panel/user#user-account');
  expect(screen.getByTestId('menu-link-user-wallets')).toHaveAttribute('href', '/panel/user#panel-wallet-management');
  expect(screen.getByTestId('menu-link-user-notifications')).toHaveAttribute('href', '/panel/user#user-notifications');

  fireEvent.click(screen.getByTestId('menu-action-sign-out'));
  await waitFor(() => expect(mocks.signOut).toHaveBeenCalledWith({ redirectUrl: '/' }));
});
