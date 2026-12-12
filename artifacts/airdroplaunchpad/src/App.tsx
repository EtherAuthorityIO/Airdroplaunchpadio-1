import { lazy, Suspense, type ReactNode, useEffect, useRef, useState } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { ClerkProvider, HandleSSOCallback, SignIn as ClerkSignIn } from '@clerk/react';
import { publishableKeyFromHost } from '@clerk/react/internal';
import { shadcn } from '@clerk/themes';
import { CircleAlert, Copy, LoaderCircle, LogOut, MoveLeft, ShieldCheck } from 'lucide-react';
import { BrandLogo } from '@/components/brand-mark';
import PublicFooter from '@/components/public-footer';
import { Link, Redirect, Route, Switch, useLocation, Router as WouterRouter } from 'wouter';
import { useCheckPanelAccess } from '@workspace/api-client-react';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AppAuthProvider, useAuth, useClerk, useUser } from '@/lib/app-auth';
import { ForgotPasswordForm, LocalPasswordSignUpForm, LocalSignInForm } from '@/components/auth-forms';
import NotFound from '@/pages/not-found';
import Home from '@/pages/launchpad-home';
import LoginPage from '@/pages/login';
const UserEmailPanel = lazy(() => import('@/components/user-email-panel'));
const TelegramOnboardingGate = lazy(() => import('@/components/telegram-onboarding-gate'));
import UserPanelHeaderActions from '@/components/user-panel-header-actions';
const AdminPanelNavigation = lazy(() => import('@/components/admin-panel-navigation'));
const ProjectDeskPanel = lazy(() => import('@/components/project-desk-panel'));
const OfficialInformationPage = lazy(() => import('@/pages/official-information'));
import CommunityActivityStream from '@/components/community-activity-stream';
const CommunityPopupEmbed = lazy(() => import('@/components/community-popup-embed'));
const SupportPage = lazy(() => import('@/pages/support'));
const SupportInbox = lazy(() => import('@/components/support-inbox'));
import SignupOtpGate from '@/components/signup-otp-gate';
import SessionRecovery from '@/components/session-recovery';
import GlobalActionFeedback from '@/components/global-action-feedback';
import PlatformVisitTracker from '@/components/platform-visit-tracker';
import UserAccountMenu from '@/components/user-account-menu';
const DiscoveryRoute = lazy(() => import('@/pages/discovery'));
const ProjectDetailRoute = lazy(() => import('@/pages/project-detail'));
const CommunityPage = lazy(() => import('@/pages/community'));
const CalendarPage = lazy(() => import('@/pages/calendar'));
const StaySafePage = lazy(() => import('@/pages/stay-safe'));
const AboutPage = lazy(() => import('@/pages/about'));
const CommunityVotingPage = lazy(() => import('@/components/community-voting'));
const CommunityVotingHistory = lazy(() => import('@/components/community-voting-history'));
import DeferredAirdropCalendar from '@/components/deferred-airdrop-calendar';
import { panelAccessFailureFrom, type PanelAccessFailure } from '@/lib/panel-access-error';
import { emitGlobalActionError, safeErrorDetails } from '@/lib/error-feedback';
import { createFeedbackQueryClient } from '@/lib/query-client';

type PanelKey = 'user' | 'project_desk' | 'admin';
const referralStorageKey = 'airdrop-launchpad-referral-code';
const referralSourceStorageKey = 'airdrop-launchpad-referral-source';
const registrationCountryStorageKey = 'airdrop-launchpad-registration-country';
const legacyReferralStorageKey = 'drop-connect-referral-code';
const legacyRegistrationCountryStorageKey = 'drop-connect-registration-country';
const referralInputPattern = /^@?[A-Za-z0-9_-]{3,64}$/;

function storedRegistrationCountry(): string | undefined {
  try {
    const value = (window.sessionStorage.getItem(registrationCountryStorageKey)
      ?? window.sessionStorage.getItem(legacyRegistrationCountryStorageKey))?.trim().toUpperCase();
    return value && /^[A-Z]{2}$/.test(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

const queryClient = createFeedbackQueryClient();
const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');
const clerkPublishableKey = publishableKeyFromHost(
  window.location.hostname,
  import.meta.env.VITE_CLERK_PUBLISHABLE_KEY,
);
const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL;
if (!clerkPublishableKey) {
  throw new Error('Missing VITE_CLERK_PUBLISHABLE_KEY for existing-account sign-in.');
}

const clerkAppearance = {
  theme: shadcn,
  cssLayerName: 'clerk',
  options: {
    logoPlacement: 'inside' as const,
    logoLinkUrl: basePath || '/',
    logoImageUrl: `${window.location.origin}${basePath}/brand/clerk-logo.svg`,
  },
  variables: {
    colorPrimary: 'hsl(172.8 34.9% 32.5%)',
    colorForeground: 'hsl(190 22.5% 15.7%)',
    colorMutedForeground: 'hsl(186 9.8% 40%)',
    colorBackground: 'hsl(160 24% 99%)',
    colorInput: 'hsl(160 20% 97.1%)',
    colorInputForeground: 'hsl(190 22.5% 15.7%)',
    colorDanger: 'hsl(354 58% 43%)',
    colorNeutral: 'hsl(190 22.5% 15.7%)',
    fontFamily: 'Plus Jakarta Sans, system-ui, sans-serif',
    borderRadius: '0.75rem',
  },
};

function readPanel(value: string | null): PanelKey | null {
  return value === 'user' || value === 'project_desk' || value === 'admin' ? value : null;
}

function storedReferralCode(): string | undefined {
  try {
    const fromUrl = new URLSearchParams(window.location.search).get('ref')?.trim();
    if (fromUrl && referralInputPattern.test(fromUrl)) {
      return fromUrl;
    }
    const value = (window.sessionStorage.getItem(referralStorageKey)
      ?? window.sessionStorage.getItem(legacyReferralStorageKey))?.trim();
    return value && referralInputPattern.test(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

function storedReferralSource(): 'referral_link' | 'user_edited' | undefined {
  try {
    const value = window.sessionStorage.getItem(referralSourceStorageKey);
    return value === 'user_edited' || value === 'referral_link' ? value : undefined;
  } catch {
    return undefined;
  }
}

function persistConfirmedReferral(referralCode: string, edited: boolean) {
  try {
    const trimmed = referralCode.trim();
    if (trimmed && referralInputPattern.test(trimmed)) {
      window.sessionStorage.setItem(referralStorageKey, trimmed);
      window.sessionStorage.setItem(referralSourceStorageKey, edited ? 'user_edited' : 'referral_link');
    } else {
      window.sessionStorage.removeItem(referralStorageKey);
      window.sessionStorage.removeItem(referralSourceStorageKey);
      window.sessionStorage.removeItem(legacyReferralStorageKey);
    }
  } catch {
    // Storage may be disabled; backend still applies default sponsor if blank.
  }
}

function ReferralCodeCapture() {
  const [location] = useLocation();
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get('ref')?.trim();
    if (!code || !referralInputPattern.test(code)) return;
    try {
      window.sessionStorage.setItem(referralStorageKey, code);
      window.sessionStorage.setItem(referralSourceStorageKey, 'referral_link');
    } catch {
      // Referral attribution is optional; registration remains available without storage.
    }
  }, [location]);
  return null;
}

function panelPath(panel: PanelKey): string {
  return `/panel/${panel}`;
}

function HomeRedirect() {
  return <Home />;
}

function LoginChooserRoute() {
  return <LoginPage />;
}

function AuthPageFrame({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-background px-4 py-8">
      <div className="w-full max-w-[440px]">
        <div className="mb-6 flex items-center justify-between">
          <Link href="/" data-testid="link-auth-home" className="inline-flex items-center gap-2 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground">
            <MoveLeft className="h-4 w-4" aria-hidden="true" />
            Back to Airdrop Launchpad
          </Link>
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-primary" data-testid="text-auth-secure">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            Secure sign-in
          </span>
        </div>
        {children}
      </div>
    </div>
  );
}

function clearStoredSignupStorage() {
  try {
    window.sessionStorage.removeItem(referralStorageKey);
    window.sessionStorage.removeItem(referralSourceStorageKey);
    window.sessionStorage.removeItem(registrationCountryStorageKey);
    window.sessionStorage.removeItem(legacyReferralStorageKey);
    window.sessionStorage.removeItem(legacyRegistrationCountryStorageKey);
  } catch {
    // Storage may be disabled.
  }
}

function SignInPage() {
  const panel = readPanel(new URLSearchParams(window.location.search).get('panel')) ?? 'user';

  return (
    <AuthPageFrame>
      <section className="overflow-hidden rounded-2xl border border-card-border bg-card p-5 shadow-[0_20px_60px_-38px_hsl(174_45%_24%/0.35)] sm:p-7" data-testid="section-clerk-existing-sign-in">
        <ClerkSignIn
          routing="path"
          path={`${basePath}/sign-in`}
          signUpUrl={`${basePath}/sign-up?panel=${panel}`}
          forceRedirectUrl={`${basePath}/auth/continue?panel=${panel}`}
        />
        <p className="mt-4 text-center text-sm text-muted-foreground">
          Already set a 6-character password?{' '}
          <Link
            href={`/password-sign-in?panel=${panel}`}
            data-testid="link-local-password-signin"
            className="font-semibold text-primary underline-offset-4 hover:underline"
          >
            Sign in with password
          </Link>
        </p>
      </section>
    </AuthPageFrame>
  );
}

function GoogleOAuthCallbackPage() {
  const panel = readPanel(new URLSearchParams(window.location.search).get('panel')) ?? 'user';

  return (
    <AuthPageFrame>
      <div className="flex min-h-32 flex-col items-center justify-center gap-3 text-center" role="status">
        <LoaderCircle className="h-6 w-6 animate-spin text-primary" aria-hidden="true" />
        <p className="text-sm text-muted-foreground">Finishing Google sign-in…</p>
      </div>
      <HandleSSOCallback
        navigateToApp={({ decorateUrl }) => {
          window.location.assign(decorateUrl(`${basePath}/auth/continue?panel=${panel}`));
        }}
        navigateToSignIn={() => {
          window.location.assign(`${basePath}/sign-in?panel=${panel}`);
        }}
        navigateToSignUp={() => {
          window.location.assign(`${basePath}/sign-up?panel=${panel}`);
        }}
      />
    </AuthPageFrame>
  );
}

function PasswordSignInPage() {
  const panel = readPanel(new URLSearchParams(window.location.search).get('panel')) ?? 'user';

  return (
    <AuthPageFrame>
      <LocalSignInForm panel={panel} />
    </AuthPageFrame>
  );
}

function ForgotPasswordPage() {
  const panel = readPanel(new URLSearchParams(window.location.search).get('panel')) ?? 'user';

  return (
    <AuthPageFrame>
      <ForgotPasswordForm panel={panel} />
    </AuthPageFrame>
  );
}

function SignUpPage() {
  const panel = readPanel(new URLSearchParams(window.location.search).get('panel')) ?? 'user';
  const [verifiedSignup, setVerifiedSignup] = useState<{
    email: string;
    countryCode: string;
    referralCode: string;
    referralSource?: 'referral_link' | 'user_edited';
  } | null>(null);

  return (
    <AuthPageFrame>
      {verifiedSignup ? (
        <LocalPasswordSignUpForm
          email={verifiedSignup.email}
          countryCode={verifiedSignup.countryCode}
          referralCode={verifiedSignup.referralCode || undefined}
          referralSource={verifiedSignup.referralSource}
          panel={panel}
          onClearStoredSignup={clearStoredSignupStorage}
        />
      ) : (
        <>
          <SignupOtpGate
            panel={panel}
            showGoogleOption
            initialReferralCode={storedReferralCode() ?? ''}
            onVerified={(email, countryCode, confirmedReferralCode, referralEdited) => {
              try {
                window.sessionStorage.setItem(registrationCountryStorageKey, countryCode);
              } catch {
                // Server-side registration still rejects a missing country rather than silently recording a guess.
              }
              persistConfirmedReferral(confirmedReferralCode, referralEdited);
              setVerifiedSignup({
                email,
                countryCode,
                referralCode: confirmedReferralCode,
                referralSource: confirmedReferralCode ? (referralEdited ? 'user_edited' : 'referral_link') : undefined,
              });
            }}
          />
          <p className="mt-5 text-center text-sm text-muted-foreground">
            Already registered?{' '}
            <Link href={`/password-sign-in?panel=${panel}`} className="font-semibold text-primary underline-offset-4 hover:underline">
              Sign in
            </Link>
          </p>
        </>
      )}
    </AuthPageFrame>
  );
}

function AuthLoading({ label }: { label: string }) {
  return (
    <div role="status" className="flex min-h-[45vh] flex-col items-center justify-center gap-3 text-center">
      <LoaderCircle className="h-7 w-7 animate-spin text-primary" aria-hidden="true" />
      <span className="text-sm text-muted-foreground" data-testid="status-auth-loading">{label}</span>
    </div>
  );
}

function AccessDenied({ panel, details }: { panel: PanelKey; details: string }) {
  const { user } = useUser();
  const label = panel === 'project_desk' ? 'Project Desk' : panel === 'admin' ? 'Admin Panel' : 'User Panel';
  if (panel === 'project_desk') {
    return (
      <main className="min-h-[100dvh] bg-background px-4 py-8 sm:px-8 sm:py-12">
        <section className="mx-auto max-w-5xl rounded-2xl border border-card-border bg-card p-5 shadow-sm sm:p-8" data-testid="section-project-owner-application">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border/80 pb-5">
            <div><p className="font-mono text-xs uppercase tracking-[0.16em] text-primary">Airdrop Launchpad</p><h1 className="font-display mt-2 text-2xl font-bold">Project Desk access</h1><p className="mt-2 text-sm text-muted-foreground">Project-owner access is granted after an Admin reviews your request.</p></div>
            <Link href="/" data-testid="link-return-to-launchpad" className="inline-flex items-center justify-center rounded-lg border border-border px-4 py-2.5 text-sm font-semibold transition-colors hover:bg-secondary">Return to Airdrop Launchpad</Link>
          </div>
          <ProjectDeskPanel accessRequestOnly />
        </section>
      </main>
    );
  }
  return (
    <AuthPageFrame>
      <SessionRecovery
        reason="permission"
        signInPath={`${basePath}/sign-in?panel=${panel}`}
        signedInEmail={user?.primaryEmailAddress?.emailAddress}
        panelLabel={label}
        details={details || `The server did not grant access to ${label}.`}
      >
        <Link href="/" data-testid="link-return-to-launchpad" className="mt-6 inline-flex items-center justify-center rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90">
          Return to Airdrop Launchpad
        </Link>
      </SessionRecovery>
    </AuthPageFrame>
  );
}

function AccessCheckFailed({ onRetry, details }: { onRetry: () => void; details: string }) {
  const [copyState, setCopyState] = useState('');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(details);
      setCopyState('Error details copied.');
    } catch {
      setCopyState('Clipboard unavailable. Select the details above to copy them.');
    }
  };
  return (
    <AuthPageFrame>
      <section className="rounded-2xl border border-card-border bg-card p-7 shadow-sm sm:p-9" data-testid="section-access-check-error">
        <div className="grid h-12 w-12 place-items-center rounded-2xl bg-amber-100 text-amber-800">
          <CircleAlert className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="font-display mt-5 text-2xl font-bold">Could not verify access</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground" data-testid="text-access-check-error">
          The access service did not confirm this request. No panel is shown until the server can verify it.
        </p>
        <pre className="mt-3 whitespace-pre-wrap break-words rounded-lg border border-border bg-muted/40 p-3 font-mono text-[10px] text-foreground" data-testid="details-access-check-error">{details}</pre>
        <button
          type="button"
          onClick={onRetry}
          data-testid="button-retry-access"
          className="mt-6 inline-flex items-center justify-center rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Try again
        </button>
        <button type="button" onClick={() => void copy()} data-testid="button-copy-access-check-error" className="ml-2 inline-flex min-h-10 items-center gap-2 rounded-lg border border-border px-4 text-sm font-semibold hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><Copy className="h-4 w-4" />{copyState === 'Error details copied.' ? 'Copied' : 'Copy details'}</button>
        {copyState && <p role="status" className="mt-2 text-xs text-muted-foreground">{copyState}</p>}
      </section>
    </AuthPageFrame>
  );
}

function PanelAccessRoute({ panel, redirectOnSuccess = false, campaignId }: { panel: PanelKey; redirectOnSuccess?: boolean; campaignId?: string }) {
  const { isLoaded, isSignedIn, refreshSession } = useAuth();
  const [, setLocation] = useLocation();
  const access = useCheckPanelAccess({ mutation: { meta: { suppressGlobalError: true } } });
  const started = useRef(false);
  const [failure, setFailure] = useState<PanelAccessFailure | null>(null);
  const [accessErrorDetails, setAccessErrorDetails] = useState('');
  const [allowed, setAllowed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [signOutPending, setSignOutPending] = useState(false);
  const { user } = useUser();
  const { signOut } = useClerk();

  useEffect(() => {
    if (!isLoaded) return;
    if (!isSignedIn) {
      setLocation(`/sign-in?panel=${panel}`);
      return;
    }
    if (started.current) return;
    started.current = true;
    const referralCode = storedReferralCode();
    const referralSource = storedReferralSource();
    const countryCode = storedRegistrationCountry();
    access.mutate({ data: {
      panel,
      ...(referralCode ? { referralCode, ...(referralSource ? { referralSource } : {}) } : {}),
      ...(countryCode ? { countryCode } : {}),
    } }, {
      onSuccess: async (result) => {
        try {
          window.sessionStorage.removeItem(referralStorageKey);
          window.sessionStorage.removeItem(referralSourceStorageKey);
          window.sessionStorage.removeItem(registrationCountryStorageKey);
          window.sessionStorage.removeItem(legacyReferralStorageKey);
          window.sessionStorage.removeItem(legacyRegistrationCountryStorageKey);
        } catch {
          // Storage may be disabled; the server still prevents late attribution.
        }
        if (!result.allowed) {
          setFailure('denied');
          return;
        }
        await refreshSession();
        setAllowed(true);
        setFailure(null);
        if (redirectOnSuccess) setLocation(panelPath(panel));
      },
      onError: (error) => {
        const accessFailure = panelAccessFailureFrom(error);
        setAccessErrorDetails(safeErrorDetails(error));
        if (accessFailure === 'denied') {
          try {
            window.sessionStorage.removeItem(referralStorageKey);
            window.sessionStorage.removeItem(legacyReferralStorageKey);
          } catch {
            // Storage may be disabled.
          }
        }
        setFailure(accessFailure);
      },
    });
  }, [access.mutate, attempt, isLoaded, isSignedIn, panel, redirectOnSuccess, refreshSession, setLocation]);

  if (!isLoaded || access.isPending || (!allowed && !failure)) {
    return <AuthLoading label="Checking your account access…" />;
  }
  if (!isSignedIn) return null;
  if (failure === 'authentication') {
    return <AuthPageFrame><SessionRecovery signInPath={`${basePath}/sign-in?panel=${panel}`} details={accessErrorDetails} /></AuthPageFrame>;
  }
  if (failure === 'denied') return <AccessDenied panel={panel} details={accessErrorDetails} />;
  if (failure === 'signup_otp') {
    return (
      <AuthPageFrame>
        <section className="space-y-5 rounded-2xl border border-card-border bg-card p-6 shadow-sm sm:p-8" data-testid="section-signup-otp-recovery">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[.16em] text-primary">Finish account setup</p>
            <h1 className="font-display mt-2 text-2xl font-bold">Confirm your email</h1>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">You are signed in, but Airdrop Launchpad still needs its signup email check. Request and verify a code here; we will then retry User Panel access.</p>
          </div>
          <SignupOtpGate
            initialEmail={user?.primaryEmailAddress?.emailAddress ?? ''}
            initialReferralCode={storedReferralCode() ?? ''}
            readOnlyEmail
            onVerified={(_email, countryCode, confirmedReferralCode, referralEdited) => {
              try {
                window.sessionStorage.setItem(registrationCountryStorageKey, countryCode);
              } catch {
                // The country remains required by the backend if storage is unavailable.
              }
              persistConfirmedReferral(confirmedReferralCode, referralEdited);
              started.current = false;
              setAllowed(false);
              setFailure(null);
              setAttempt((current) => current + 1);
            }}
          />
          <Link href="/login" data-testid="link-recovery-panel-choices" className="inline-flex text-sm font-semibold text-primary underline-offset-4 hover:underline">Return to panel choices</Link>
        </section>
      </AuthPageFrame>
    );
  }
  if (failure === 'service') {
    return <AccessCheckFailed details={accessErrorDetails} onRetry={() => {
      started.current = false;
      setAllowed(false);
      setFailure(null);
      setAccessErrorDetails('');
      setAttempt((current) => current + 1);
    }} />;
  }

  const handleSignOut = async () => {
    setSignOutPending(true);
    try {
      await signOut({ redirectUrl: basePath || '/' });
    } catch (error) {
      setSignOutPending(false);
      emitGlobalActionError(error);
    }
  };

  const labels: Record<PanelKey, string> = {
    user: 'User Panel',
    project_desk: 'Project Desk',
    admin: 'Admin Panel',
  };

    return (
      <main className={`min-h-[100dvh] bg-background px-4 py-6 sm:px-7 sm:py-8 ${panel === 'admin' ? 'admin-workspace' : ''}`}>
      <section className={`mx-auto rounded-[1.4rem] border border-card-border bg-card p-4 shadow-[0_20px_60px_-44px_rgba(34,62,68,.34)] sm:p-7 ${panel !== 'user' ? 'max-w-7xl' : 'max-w-7xl'}`} data-testid={`section-panel-${panel}`}>
        <Link href="/" className="inline-block py-3" aria-label="Airdrop Launchpad home"><BrandLogo /></Link>
        {panel !== 'user' && <div className="mt-6 flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.16em] text-primary">Airdrop Launchpad</p>
            <h1 className="font-display mt-2 text-3xl font-bold" data-testid="heading-panel-ready">{labels[panel]}</h1>
            <p className="mt-2 text-sm text-muted-foreground" data-testid="text-authenticated-email">
              Signed in as {user?.primaryEmailAddress?.emailAddress ?? 'your account'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleSignOut()}
              disabled={signOutPending}
              data-testid="button-sign-out"
              className="inline-flex items-center gap-2 rounded-lg border border-border px-4 py-2.5 text-sm font-semibold transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {signOutPending ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> : <LogOut className="h-4 w-4" aria-hidden="true" />}
              {signOutPending ? 'Signing out…' : 'Sign out'}
            </button>
          </div>
        </div>}
        {panel === 'user' && (
          <TelegramOnboardingGate>
            <div className="mt-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="font-mono text-xs uppercase tracking-[0.16em] text-primary">Airdrop Launchpad</p>
                <h1 className="font-display mt-2 text-3xl font-bold" data-testid="heading-panel-ready">{labels[panel]}</h1>
                <p className="mt-2 text-sm text-muted-foreground" data-testid="text-authenticated-email">
                  Signed in as {user?.primaryEmailAddress?.emailAddress ?? 'your account'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <UserPanelHeaderActions />
                <UserAccountMenu />
              </div>
            </div>
            <nav aria-label="Dashboard navigation" className="mt-5 flex flex-wrap items-center gap-2 border-y border-border/70 py-3" data-testid="user-panel-navigation">
              <Link href="/panel/user" data-testid="link-panel-home" className="inline-flex min-h-9 items-center rounded-lg bg-primary/10 px-3 text-xs font-bold text-primary">Dashboard</Link>
              {campaignId ? <Link href="/panel/user#official-campaign" data-testid="link-panel-official-campaign" className="inline-flex min-h-9 items-center rounded-lg px-3 text-xs font-semibold text-foreground/80 hover:bg-secondary">Official campaign</Link> : <a href="#official-campaign" data-testid="link-panel-official-campaign" className="inline-flex min-h-9 items-center rounded-lg px-3 text-xs font-semibold text-foreground/80 hover:bg-secondary">Official campaign</a>}
              <Link href="/discover" data-testid="link-panel-projects" className="inline-flex min-h-9 items-center rounded-lg px-3 text-xs font-semibold text-foreground/80 hover:bg-secondary">Explore projects</Link>
              <Link href="/calendar" data-testid="link-panel-calendar" className="inline-flex min-h-9 items-center rounded-lg px-3 text-xs font-semibold text-foreground/80 hover:bg-secondary">Airdrop calendar</Link>
              <Link href="/community" data-testid="link-panel-community" className="inline-flex min-h-9 items-center rounded-lg px-3 text-xs font-semibold text-foreground/80 hover:bg-secondary">Community</Link>
              <Link href="/community-voting" data-testid="link-panel-community-voting" className="inline-flex min-h-9 items-center rounded-lg px-3 text-xs font-semibold text-foreground/80 hover:bg-secondary">Community voting</Link>
              <Link href="/official-info" data-testid="link-panel-official-info" className="inline-flex min-h-9 items-center rounded-lg px-3 text-xs font-semibold text-foreground/80 hover:bg-secondary">Official information</Link>
            </nav>
            <UserEmailPanel campaignId={campaignId} />
            <CommunityVotingHistory />
            {!campaignId && <>
              <DeferredAirdropCalendar id="panel-calendar" />
              <CommunityActivityStream />
              <SupportInbox />
            </>}
            </div>
          </TelegramOnboardingGate>
        )}
        {panel === 'admin' && <AdminPanelNavigation />}
        {panel === 'project_desk' && <ProjectDeskPanel accessRequestOnly={false} />}
        {panel !== 'user' && (
          <Link href="/" data-testid="link-return-to-launchpad" className="mt-6 inline-flex text-sm font-semibold text-primary underline-offset-4 hover:underline">
            Return to Airdrop Launchpad
          </Link>
        )}
      </section>
    </main>
  );
}

function ContinueAfterSignIn() {
  const panel = readPanel(new URLSearchParams(window.location.search).get('panel'));
  if (!panel) return <Redirect to="/login" />;
  return <PanelAccessRoute panel={panel} redirectOnSuccess />;
}

function PanelRoute({ params }: { params: { panel: string } }) {
  const panel = readPanel(params.panel);
  if (!panel) return <NotFound />;
  return <PanelAccessRoute panel={panel} />;
}

function UserCampaignRoute({ params }: { params: { campaignId: string } }) {
  return <PanelAccessRoute panel="user" campaignId={params.campaignId} />;
}

function AuthSwitchRoutes() {
  const { isLoaded, isSignedIn } = useAuth();
  const [path] = useLocation();
  const showGlobalFooter = !/^\/(sign-in|password-sign-in|sign-up|forgot-password|auth|login)(\/|$)/.test(path);

  return (
    <>
      <PublicRouteActivity />
      <BrowserPushPreferences />
      <GlobalActionFeedback />
      <PlatformVisitTracker />
      {!isLoaded ? (
        <Home />
      ) : (
        <Suspense fallback={<RouteLoading />}>
          <Switch>
            <Route path="/" component={isSignedIn ? HomeRedirect : Home} />
            <Route path="/discover" component={DiscoveryRoute} />
            <Route path="/project/:projectId" component={ProjectDetailRoute} />
            <Route path="/community" component={CommunityPage} />
            <Route path="/community-voting" component={CommunityVotingPage} />
            <Route path="/community-voting/:campaignId" component={CommunityVotingPage} />
            <Route path="/calendar" component={CalendarPage} />
            <Route path="/stay-safe" component={StaySafePage} />
            <Route path="/about" component={AboutPage} />
            <Route path="/stay-safe/preview" component={StaySafePage} />
            <Route path="/official-info" component={OfficialInformationPage} />
            <Route path="/login" component={LoginChooserRoute} />
            <Route path="/support" component={isSignedIn ? SupportPage : () => <Redirect to="/login" />} />
            <Route path="/sign-in/sso-callback" component={GoogleOAuthCallbackPage} />
            <Route path="/sign-in/*?" component={SignInPage} />
            <Route path="/password-sign-in" component={PasswordSignInPage} />
            <Route path="/sign-up/*?" component={SignUpPage} />
            <Route path="/forgot-password" component={ForgotPasswordPage} />
            <Route path="/auth/continue" component={ContinueAfterSignIn} />
            <Route path="/panel/user/campaign/:campaignId" component={UserCampaignRoute} />
            <Route path="/panel/:panel" component={PanelRoute} />
            <Route component={NotFound} />
          </Switch>
        </Suspense>
      )}
      {showGlobalFooter && <div className="mx-auto max-w-7xl px-5 sm:px-8"><PublicFooter /></div>}
    </>
  );
}

function AppRoutes() {
  return (
    <>
      <ReferralCodeCapture />
      <QueryClientProvider client={queryClient}>
        <AppAuthProvider>
          <AuthSwitchRoutes />
        </AppAuthProvider>
      </QueryClientProvider>
    </>
  );
}

function stripBase(path: string): string {
  return basePath && path.startsWith(basePath)
    ? path.slice(basePath.length) || '/'
    : path;
}

function ClerkProviderWithRoutes() {
  const [, setLocation] = useLocation();
  return (
    <ClerkProvider
      publishableKey={clerkPublishableKey}
      proxyUrl={clerkProxyUrl}
      appearance={clerkAppearance}
      signInUrl={`${basePath}/sign-in`}
      signUpUrl={`${basePath}/sign-up`}
      localization={{
        signIn: {
          start: {
            title: 'Welcome back',
            subtitle: 'Sign in to access your Airdrop Launchpad account.',
          },
        },
      }}
      routerPush={(to) => setLocation(stripBase(to))}
      routerReplace={(to) => setLocation(stripBase(to), { replace: true })}
    >
      <RoutedErrorBoundary>
        <AppRoutes />
      </RoutedErrorBoundary>
    </ClerkProvider>
  );
}

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function App() {
  if (window.location.pathname === `${basePath}/community` && new URLSearchParams(window.location.search).get('popup') === '1') {
    return <QueryClientProvider client={queryClient}><Suspense fallback={null}><CommunityPopupEmbed /></Suspense></QueryClientProvider>;
  }
  return (
    <TooltipProvider>
      <WouterRouter base={basePath}>
          <ClerkProviderWithRoutes />
      </WouterRouter>
      <Toaster />
    </TooltipProvider>
  );
}

function BrowserPushPreferences() {
  useEffect(() => {
    let cancelled = false;
    void import('./components/browser-push/public-control').then(({ mountBrowserPushControl }) => {
      if (!cancelled) mountBrowserPushControl();
    });
    return () => { cancelled = true; };
  }, []);
  return null;
}

function RouteLoading() {
  return <main role="status" aria-label="Loading page" className="mx-auto grid min-h-[50dvh] max-w-7xl place-items-center px-5 py-12 text-sm text-muted-foreground" data-testid="status-route-loading">
    <span className="inline-flex items-center gap-2"><span className="h-4 w-4 animate-spin rounded-full border-2 border-primary/25 border-t-primary" />Loading…</span>
  </main>;
}

function PublicRouteActivity() {
  const [path] = useLocation();
  const { isLoaded } = useAuth();
  // Home, User Panel and Community already mount this same component.
  return isLoaded && path !== '/' && path !== '/community'
    && !/^\/(panel|auth|login|sign-in|sign-up|forgot-password|admin|project-desk)(\/|$)/.test(path)
    ? <CommunityActivityStream /> : null;
}

export default App;
