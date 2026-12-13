import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useAuth, AppAuthProvider } from '@/lib/app-auth';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
}));

function Probe() {
  const { isLoaded, isSignedIn, user, signOut } = useAuth();
  return (
    <div>
      <p data-testid="auth-state">{`${isLoaded}:${isSignedIn}:${user?.id ?? 'none'}`}</p>
      <p data-testid="auth-email">{user?.primaryEmailAddress.emailAddress ?? 'none'}</p>
      <button type="button" onClick={() => void signOut()}>Sign out</button>
    </div>
  );
}

describe('AppAuthProvider local-session authentication', () => {
  beforeEach(() => {
    mocks.fetch.mockReset().mockResolvedValue({
      ok: true,
      json: async () => ({ authenticated: false, user: null }),
    });
    vi.stubGlobal('fetch', mocks.fetch);
  });

  it('does not authenticate from a legacy Clerk identity when no local session exists', async () => {
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <AppAuthProvider><Probe /></AppAuthProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('auth-state')).toHaveTextContent('true:false:none');
      expect(screen.getByTestId('auth-email')).toHaveTextContent('none');
    });
  });

  it('ends only the app-owned session', async () => {
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <AppAuthProvider><Probe /></AppAuthProvider>
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(mocks.fetch).toHaveBeenCalledWith('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
    }));
  });
});
