import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import GoogleOAuthButton from '../src/components/google-oauth-button';

const mocks = vi.hoisted(() => ({
  signIn: { sso: vi.fn() },
  signUp: { sso: vi.fn() },
  refreshSession: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock('@clerk/react', () => ({
  useSignIn: () => ({ signIn: mocks.signIn }),
  useSignUp: () => ({ signUp: mocks.signUp }),
}));
vi.mock('@/lib/app-auth', () => ({
  useAuth: () => ({ refreshSession: mocks.refreshSession }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.fetch.mockResolvedValue({ ok: true });
  vi.stubGlobal('fetch', mocks.fetch);
  mocks.refreshSession.mockResolvedValue(null);
  mocks.signIn.sso.mockResolvedValue({ error: null });
  mocks.signUp.sso.mockResolvedValue({ error: null });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test('starts Google sign-up and returns to the selected panel access check', async () => {
  render(<GoogleOAuthButton panel="admin" flow="sign-up" />);
  fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));
  await waitFor(() => expect(mocks.signUp.sso).toHaveBeenCalledOnce());

  const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');
  expect(mocks.signUp.sso).toHaveBeenCalledWith({
    strategy: 'oauth_google',
    redirectCallbackUrl: `${window.location.origin}${basePath}/sign-in/sso-callback?panel=admin`,
    redirectUrl: `${window.location.origin}${basePath}/auth/continue?panel=admin`,
  });
  expect(mocks.fetch).toHaveBeenCalledWith('/api/auth/logout', {
    method: 'POST',
    credentials: 'include',
  });
  expect(mocks.refreshSession).toHaveBeenCalledOnce();
  expect(mocks.fetch.mock.invocationCallOrder[0]).toBeLessThan(mocks.signUp.sso.mock.invocationCallOrder[0]!);
  expect(mocks.signIn.sso).not.toHaveBeenCalled();
});

test('starts Google sign-in from the local password page', async () => {
  render(<GoogleOAuthButton panel="user" flow="sign-in" />);
  fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));
  await waitFor(() => expect(mocks.signIn.sso).toHaveBeenCalledOnce());
  expect(mocks.signIn.sso).toHaveBeenCalledWith(
    expect.objectContaining({
      strategy: 'oauth_google',
      redirectCallbackUrl: expect.stringContaining('/sign-in/sso-callback?panel=user'),
      redirectUrl: expect.stringContaining('/auth/continue?panel=user'),
    }),
  );
  expect(mocks.signUp.sso).not.toHaveBeenCalled();
});
