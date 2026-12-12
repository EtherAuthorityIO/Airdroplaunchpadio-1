import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useClerk as useClerkClient, useUser as useClerkUser } from '@clerk/react';
import { useQueryClient } from '@tanstack/react-query';

export interface AppAuthUser {
  id: string;
  email: string;
  role: string;
  status: string;
  projectDeskAccess: boolean;
  primaryEmailAddress: { emailAddress: string; verification: { status: string } };
  fullName: string | null;
  firstName: string | null;
}

interface SessionApiUser {
  id: string;
  email: string;
  role: string;
  status: string;
  projectDeskAccess: boolean;
}

interface SessionApiResponse {
  authenticated: boolean;
  user: SessionApiUser | null;
}

interface AppAuthContextValue {
  isLoaded: boolean;
  isSignedIn: boolean;
  userId: string | null;
  user: AppAuthUser | null;
  refreshSession: () => Promise<AppAuthUser | null>;
  setAuthenticatedUser: (user: SessionApiUser | null) => void;
  signOut: (options?: { redirectUrl?: string }) => Promise<void>;
}

const AppAuthContext = createContext<AppAuthContextValue | null>(null);

function apiBase(): string {
  const base = import.meta.env.BASE_URL || '/';
  return base.endsWith('/') ? base : `${base}/`;
}

function toAppAuthUser(raw: SessionApiUser | null): AppAuthUser | null {
  if (!raw) return null;
  return {
    id: raw.id,
    email: raw.email,
    role: raw.role,
    status: raw.status,
    projectDeskAccess: raw.projectDeskAccess,
    primaryEmailAddress: { emailAddress: raw.email, verification: { status: 'verified' } },
    fullName: null,
    firstName: null,
  };
}

export class AuthApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

async function parseJsonResponse<T>(response: Response): Promise<T> {
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const errObj = payload && typeof payload === 'object' && 'error' in payload ? payload.error : null;
    const code = errObj && typeof errObj === 'object' && 'code' in errObj && typeof errObj.code === 'string'
      ? errObj.code
      : 'AUTH_ERROR';
    const message = errObj && typeof errObj === 'object' && 'message' in errObj && typeof errObj.message === 'string'
      ? errObj.message
      : 'The request could not be completed. Please try again.';
    throw new AuthApiError(response.status, code, message);
  }
  return payload as T;
}

export async function loginWithPassword(input: { email: string; password: string }): Promise<{ user: SessionApiUser }> {
  const response = await fetch(`${apiBase()}api/auth/login`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return parseJsonResponse<{ user: SessionApiUser }>(response);
}

export async function registerWithPassword(input: {
  email: string;
  password: string;
  countryCode: string;
  referralCode?: string;
  referralSource?: 'referral_link' | 'user_edited';
}): Promise<{ user: SessionApiUser; referralAttribution: 'none' | 'attached' | 'not_applied' }> {
  const response = await fetch(`${apiBase()}api/auth/register`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return parseJsonResponse<{ user: SessionApiUser; referralAttribution: 'none' | 'attached' | 'not_applied' }>(response);
}

export async function requestPasswordReset(input: {
  email: string;
}): Promise<{ message: string; expiresAt: string; resendAvailableAt: string }> {
  const response = await fetch(`${apiBase()}api/auth/password-reset/request`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return parseJsonResponse<{ message: string; expiresAt: string; resendAvailableAt: string }>(response);
}

export async function confirmPasswordReset(input: {
  email: string;
  code: string;
  newPassword: string;
}): Promise<{ ok: boolean; message: string }> {
  const response = await fetch(`${apiBase()}api/auth/password-reset/confirm`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return parseJsonResponse<{ ok: boolean; message: string }>(response);
}

export function AppAuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const clerk = useClerkClient();
  const { isLoaded: clerkLoaded, isSignedIn: clerkIsSignedIn, user: clerkUser } = useClerkUser();
  const [isLoaded, setIsLoaded] = useState(false);
  const [user, setUser] = useState<AppAuthUser | null>(null);
  const previousUserIdRef = useRef<string | null | undefined>(undefined);
  const clerkFallbackUser = useMemo<AppAuthUser | null>(() => {
    if (!clerkIsSignedIn || !clerkUser) return null;
    const primaryEmail = clerkUser.primaryEmailAddress;
    const email = primaryEmail?.emailAddress ?? clerkUser.emailAddresses[0]?.emailAddress ?? '';
    return {
      id: clerkUser.id,
      email,
      role: 'user',
      status: 'active',
      projectDeskAccess: false,
      primaryEmailAddress: {
        emailAddress: email,
        verification: { status: primaryEmail?.verification?.status ?? 'unverified' },
      },
      fullName: clerkUser.fullName,
      firstName: clerkUser.firstName,
    };
  }, [clerkIsSignedIn, clerkUser]);

  const applyUser = useCallback((nextRaw: SessionApiUser | null) => {
    const next = toAppAuthUser(nextRaw);
    const nextId = next?.id ?? null;
    if (previousUserIdRef.current !== undefined && previousUserIdRef.current !== nextId) {
      queryClient.clear();
    }
    previousUserIdRef.current = nextId;
    setUser(next);
    setIsLoaded(true);
    return next;
  }, [queryClient]);

  const refreshSession = useCallback(async (): Promise<AppAuthUser | null> => {
    try {
      const response = await fetch(`${apiBase()}api/auth/session`, {
        method: 'GET',
        credentials: 'include',
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) {
        return applyUser(null);
      }
      const data = await response.json() as SessionApiResponse;
      return applyUser(data.authenticated && data.user ? data.user : null);
    } catch {
      return applyUser(null);
    }
  }, [applyUser]);

  useEffect(() => {
    if (clerkLoaded) void refreshSession();
  }, [clerkLoaded, clerkUser?.id, refreshSession]);

  const signOut = useCallback(async (options?: { redirectUrl?: string }) => {
    try {
      await fetch(`${apiBase()}api/auth/logout`, {
        method: 'POST',
        credentials: 'include',
      });
    } finally {
      await queryClient.cancelQueries();
      queryClient.clear();
      previousUserIdRef.current = null;
      setUser(null);
      setIsLoaded(true);
      if (clerkIsSignedIn) {
        await clerk.signOut(options?.redirectUrl ? { redirectUrl: options.redirectUrl } : undefined);
      } else if (options?.redirectUrl) {
        window.location.assign(options.redirectUrl);
      }
    }
  }, [clerk, clerkIsSignedIn, queryClient]);

  const value = useMemo<AppAuthContextValue>(() => ({
    isLoaded: isLoaded && clerkLoaded,
    isSignedIn: Boolean(user ?? clerkFallbackUser),
    userId: user?.id ?? clerkFallbackUser?.id ?? null,
    user: user ?? clerkFallbackUser,
    refreshSession,
    setAuthenticatedUser: (nextRaw) => { applyUser(nextRaw); },
    signOut,
  }), [applyUser, clerkFallbackUser, clerkLoaded, isLoaded, refreshSession, signOut, user]);

  return (
    <AppAuthContext.Provider value={value}>
      {children}
    </AppAuthContext.Provider>
  );
}

const fallbackAuthContext: AppAuthContextValue = {
  isLoaded: true,
  isSignedIn: false,
  userId: null,
  user: null,
  refreshSession: async () => null,
  setAuthenticatedUser: () => {},
  signOut: async () => {},
};

export function useAuth() {
  const ctx = useContext(AppAuthContext) ?? fallbackAuthContext;
  return {
    isLoaded: ctx.isLoaded,
    isSignedIn: ctx.isSignedIn,
    userId: ctx.userId,
    getToken: async () => null as string | null,
    refreshSession: ctx.refreshSession,
    setAuthenticatedUser: ctx.setAuthenticatedUser,
  };
}

export function useUser() {
  const ctx = useContext(AppAuthContext) ?? fallbackAuthContext;
  return {
    isLoaded: ctx.isLoaded,
    isSignedIn: ctx.isSignedIn,
    user: ctx.user,
  };
}

export function useClerk() {
  const ctx = useContext(AppAuthContext) ?? fallbackAuthContext;
  return {
    signOut: ctx.signOut,
  };
}
