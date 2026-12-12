import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useClerk, useUser, AppAuthProvider } from '@/lib/app-auth';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  clerkSignOut: vi.fn(),
  clerkState: {
    isLoaded: true,
    isSignedIn: true,
    user: {
      id: 'user_existing_clerk',
      emailAddresses: [{ emailAddress: 'existing@example.com' }],
      primaryEmailAddress: {
        emailAddress: 'existing@example.com',
        verification: { status: 'verified' },
      },
      fullName: 'Existing Account',
      firstName: 'Existing',
    },
  },
}));

vi.mock('@clerk/react', () => ({
  useClerk: () => ({ signOut: mocks.clerkSignOut }),
  useUser: () => mocks.clerkState,
}));

function Probe() {
  const { isLoaded, isSignedIn, user } = useUser();
  const { signOut } = useClerk();
  return (
    <div>
      <p data-testid="auth-state">{`${isLoaded}:${isSignedIn}:${user?.id ?? 'none'}`}</p>
      <p data-testid="auth-email">{user?.primaryEmailAddress.emailAddress ?? 'none'}</p>
      <button type="button" onClick={() => void signOut({ redirectUrl: '/' })}>Sign out</button>
    </div>
  );
}

describe('AppAuthProvider Clerk compatibility', () => {
  beforeEach(() => {
    mocks.clerkSignOut.mockReset().mockResolvedValue(undefined);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ authenticated: false, user: null }),
    }));
  });

  it('keeps an existing Clerk user signed in when no local session exists', async () => {
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <AppAuthProvider><Probe /></AppAuthProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('auth-state')).toHaveTextContent('true:true:user_existing_clerk');
      expect(screen.getByTestId('auth-email')).toHaveTextContent('existing@example.com');
    });
  });

  it('signs out the local session and the Clerk session together', async () => {
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <AppAuthProvider><Probe /></AppAuthProvider>
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(mocks.clerkSignOut).toHaveBeenCalledWith({ redirectUrl: '/' }));
    expect(fetch).toHaveBeenCalledWith('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
    });
  });
});
