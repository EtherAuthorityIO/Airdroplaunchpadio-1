import { createContext, useCallback, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { HandleSSOCallback, useAuth as useClerkAuth, useClerk, useSignIn } from "@clerk/react";
import { LoaderCircle, ShieldCheck } from "lucide-react";
import { useLocation } from "wouter";
import { AuthApiError, exchangeGoogleIdentity } from "@/lib/app-auth";
import { clearGoogleSignupDraft, readGoogleSignupDraft } from "@/lib/google-oauth-draft";
import { countryOptions } from "@/lib/country-options";

type PanelKey = "user" | "project_desk" | "admin";
type GoogleMode = "signin" | "signup";
type GoogleRequest = { mode: GoogleMode; panel: PanelKey };
type StartGoogleOAuth = (request: GoogleRequest) => Promise<string | null>;

const GoogleOAuthContext = createContext<StartGoogleOAuth | null>(null);
const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");
const referralStorageKey = "airdrop-launchpad-referral-code";
const referralSourceStorageKey = "airdrop-launchpad-referral-source";
const referralInputPattern = /^@?[A-Za-z0-9_-]{3,64}$/;
const callbackHandoffGraceMs = 1_200;
const callbackTimeoutMs = 15_000;

function appPath(path: string): string {
  return `${basePath}${path}` || "/";
}

function readStoredReferral(): { referralCode: string; referralSource?: "referral_link" | "user_edited" } {
  try {
    const code = window.sessionStorage.getItem(referralStorageKey)?.trim() ?? "";
    if (!code || !referralInputPattern.test(code)) return { referralCode: "" };
    const source = window.sessionStorage.getItem(referralSourceStorageKey);
    return {
      referralCode: code,
      referralSource: source === "user_edited" || source === "referral_link" ? source : "referral_link",
    };
  } catch {
    return { referralCode: "" };
  }
}

function callbackPath(request: GoogleRequest, destination: "callback" | "complete"): string {
  const path = destination === "callback"
    ? appPath("/auth/google/callback")
    : appPath("/auth/google/complete");
  const query = new URLSearchParams({ mode: request.mode, panel: request.panel });
  return `${path}?${query.toString()}`;
}

export function ClerkGoogleOAuthProvider({ children }: { children: ReactNode }) {
  const clerk = useClerk();
  const { signIn } = useSignIn();
  const startGoogleOAuth = useCallback<StartGoogleOAuth>(async (request) => {
    try {
      if (clerk.session) {
        try {
          await clerk.signOut();
        } catch {
          // Proceed to start a fresh OAuth attempt even if clearing a stale session fails.
        }
      }
      const { error } = await signIn.sso({
        strategy: "oauth_google",
        redirectCallbackUrl: callbackPath(request, "callback"),
        // Always return through the callback component so Clerk can finalize
        // the session before the app exchanges the verified Google identity.
        redirectUrl: callbackPath(request, "callback"),
      });
      if (error) return "Google sign-in is unavailable right now. Please try again or use email and password.";
      return null;
    } catch {
      return "Google sign-in is unavailable right now. Please try again or use email and password.";
    }
  }, [clerk, signIn]);

  return (
    <GoogleOAuthContext.Provider value={startGoogleOAuth}>
      {children}
    </GoogleOAuthContext.Provider>
  );
}

export function GoogleOAuthCallbackPage({
  mode,
  panel,
}: {
  mode: GoogleMode;
  panel: PanelKey;
}) {
  const [callbackIssue, setCallbackIssue] = useState("");
  const completionUrl = callbackPath({ mode, panel }, "complete");
  const [, setLocation] = useLocation();
  const clerk = useClerk();
  const { isLoaded: clerkAuthLoaded, isSignedIn: clerkIsSignedIn } = useClerkAuth();
  const navigationStarted = useRef(false);

  const navigateToCompletion = useCallback((url: string, session?: { currentTask?: unknown } | null) => {
    if (session?.currentTask) {
      setCallbackIssue((current) => current || "Your Google account needs an additional security step. Use email and password or contact support.");
      return;
    }
    if (navigationStarted.current) return;

    try {
      const target = new URL(url, window.location.origin);
      if (target.origin !== window.location.origin) {
        setCallbackIssue((current) => current || "Google sign-in returned an invalid destination. Return to sign in and try again.");
        return;
      }
      const routerPath = basePath && target.pathname.startsWith(`${basePath}/`)
        ? target.pathname.slice(basePath.length)
        : target.pathname;
      navigationStarted.current = true;
      setLocation(`${routerPath}${target.search}${target.hash}`, { replace: true });
    } catch {
      setCallbackIssue((current) => current || "Google sign-in could not finish. Return to sign in and try again.");
    }
  }, [setLocation]);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      if (!navigationStarted.current) {
        setCallbackIssue((current) => current || "Google sign-in did not finish. Return to sign in and try again.");
      }
    }, callbackTimeoutMs);
    return () => window.clearTimeout(timeout);
  }, []);

  useEffect(() => {
    if (!clerkAuthLoaded || !clerkIsSignedIn) return;
    if (clerk.session?.currentTask) {
      setCallbackIssue((current) => current || "Your Google account needs an additional security step. Use email and password or contact support.");
      return;
    }

    const timeout = window.setTimeout(() => {
      navigateToCompletion(completionUrl, clerk.session);
    }, callbackHandoffGraceMs);
    return () => window.clearTimeout(timeout);
  }, [clerk.session, clerkAuthLoaded, clerkIsSignedIn, completionUrl, navigateToCompletion]);

  return (
    <main className="flex min-h-[70dvh] flex-col items-center justify-center gap-4 px-4 text-center">
      <HandleSSOCallback
        navigateToApp={({ session, decorateUrl }) => {
          try {
            navigateToCompletion(decorateUrl(completionUrl), session);
          } catch {
            setCallbackIssue((current) => current || "Google sign-in could not finish. Return to sign in and try again.");
          }
        }}
        navigateToSignIn={() => {
          setCallbackIssue((current) => current || "Google sign-in requires another verification step. Use email and password to continue.");
        }}
        navigateToSignUp={() => {
          setCallbackIssue((current) => current || "Your Google account needs more information before sign-up can finish. Return to sign-up and use email verification.");
        }}
      />
      {callbackIssue ? (
        <section className="max-w-md space-y-3 rounded-xl border border-border bg-card p-5 shadow-sm">
          <p role="alert" data-testid="google-callback-error" className="text-sm leading-6 text-destructive">{callbackIssue}</p>
          <a href={appPath(`/sign-in?panel=${panel}`)} data-testid="link-google-callback-retry" className="text-sm font-semibold text-primary underline-offset-4 hover:underline">Return to sign in</a>
        </section>
      ) : (
        <p role="status" className="inline-flex items-center gap-2 text-sm text-muted-foreground">
          <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
          Completing secure Google sign-in…
        </p>
      )}
      <div id="clerk-captcha" />
    </main>
  );
}

export function GoogleOAuthCompletePage({
  mode,
  panel,
}: {
  mode: GoogleMode;
  panel: PanelKey;
}) {
  const [statusMessage, setStatusMessage] = useState("Verifying your Google account…");
  const [errorMessage, setErrorMessage] = useState("");
  const [needsRegistrationDetails, setNeedsRegistrationDetails] = useState(false);
  const [countryCode, setCountryCode] = useState("");
  const initialStoredRef = readStoredReferral();
  const [referralCode, setReferralCode] = useState(initialStoredRef.referralCode);
  const [referralEdited, setReferralEdited] = useState(initialStoredRef.referralSource === "user_edited");
  const [submitting, setSubmitting] = useState(false);
  const started = useRef(false);
  const clerk = useClerk();
  const { isLoaded: clerkAuthLoaded, isSignedIn: clerkIsSignedIn } = useClerkAuth();
  const [, setLocation] = useLocation();

  const finalizeIntoApp = useCallback(async () => {
    clearGoogleSignupDraft();
    setStatusMessage("Google sign-in complete. Opening your account…");
    const destination = appPath(`/auth/continue?panel=${panel}`);
    try {
      await clerk.signOut({ redirectUrl: destination });
    } catch {
      window.location.assign(destination);
    }
  }, [clerk, panel]);

  useEffect(() => {
    if (!clerkAuthLoaded || started.current) return;
    started.current = true;
    if (!clerkIsSignedIn) {
      const authPath = mode === "signup" ? "/sign-up" : "/sign-in";
      setLocation(`${authPath}?panel=${panel}`, { replace: true });
      return;
    }
    let cancelled = false;

    const finish = async () => {
      const draft = mode === "signup" ? readGoogleSignupDraft() : null;
      const useDirectSignup = mode === "signup" && Boolean(draft?.countryCode);

      try {
        await exchangeGoogleIdentity(
          useDirectSignup && draft
            ? { mode: "signup", ...draft }
            : { mode: "signin" },
        );
        if (cancelled) return;
        await finalizeIntoApp();
      } catch (error) {
        if (cancelled) return;
        if (error instanceof AuthApiError && error.code === "GOOGLE_ACCOUNT_NOT_REGISTERED") {
          setNeedsRegistrationDetails(true);
          setErrorMessage("");
          return;
        }
        setErrorMessage(error instanceof AuthApiError
          ? error.message
          : "Google sign-in could not be verified. Please try again or use email and password.");
      }
    };

    void finish();
    return () => { cancelled = true; };
  }, [clerkAuthLoaded, clerkIsSignedIn, finalizeIntoApp, mode, panel, setLocation]);

  const handleCompleteRegistration = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!countryCode) {
      setErrorMessage("Choose your country before creating your account.");
      return;
    }
    const trimmedReferral = referralCode.trim();
    if (trimmedReferral && !referralInputPattern.test(trimmedReferral)) {
      setErrorMessage("Enter a valid Referral ID or leave it blank to use the official default sponsor.");
      return;
    }

    setErrorMessage("");
    setSubmitting(true);
    try {
      await exchangeGoogleIdentity({
        mode: "signup",
        countryCode,
        ...(trimmedReferral
          ? {
              referralCode: trimmedReferral,
              referralSource: referralEdited ? "user_edited" : "referral_link",
            }
          : {}),
      });
      await finalizeIntoApp();
    } catch (error) {
      setSubmitting(false);
      setErrorMessage(error instanceof AuthApiError
        ? error.message
        : "Could not complete your Google registration. Please try again.");
    }
  };

  const cancelAndReturn = async () => {
    clearGoogleSignupDraft();
    const destination = appPath(`/sign-in?panel=${panel}`);
    try {
      await clerk.signOut({ redirectUrl: destination });
    } catch {
      setLocation(`/sign-in?panel=${panel}`);
    }
  };

  return (
    <main className="flex min-h-[70dvh] flex-col items-center justify-center gap-4 px-4">
      <section className="w-full max-w-md overflow-hidden rounded-2xl border border-card-border bg-card shadow-[0_20px_60px_-38px_hsl(174_45%_24%/0.35)]">
        {needsRegistrationDetails ? (
          <>
            <div className="border-b border-border/80 bg-secondary/35 px-6 py-5 sm:px-7">
              <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary text-primary-foreground">
                  <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <p className="font-mono text-[10px] uppercase tracking-[.16em] text-primary">Airdrop Launchpad</p>
                  <h1 className="font-display mt-0.5 text-lg font-bold tracking-tight text-foreground">
                    Finish creating your account
                  </h1>
                </div>
              </div>
            </div>
            <form className="space-y-4 px-6 py-6 sm:px-7" onSubmit={(e) => void handleCompleteRegistration(e)} data-testid="form-google-complete-registration">
              <p className="text-xs leading-5 text-muted-foreground">
                Your Google email is verified. Choose your country and optional Referral ID to finish creating your Airdrop Launchpad account.
              </p>
              <label htmlFor="google-signup-country" className="block text-xs font-semibold text-foreground">
                Country
                <select
                  id="google-signup-country"
                  name="countryCode"
                  required
                  value={countryCode}
                  onChange={(event) => setCountryCode(event.target.value)}
                  data-testid="select-google-signup-country"
                  className="mt-1.5 h-11 w-full rounded-lg border border-input bg-background px-3 text-sm font-normal"
                >
                  <option value="" disabled>Select your country</option>
                  {countryOptions.map((country) => (
                    <option key={country.code} value={country.code}>{country.name}</option>
                  ))}
                </select>
              </label>
              <label htmlFor="google-signup-referral" className="block text-xs font-semibold text-foreground">
                Sponsor / Referral ID (optional)
                <input
                  id="google-signup-referral"
                  name="referralCode"
                  type="text"
                  maxLength={64}
                  value={referralCode}
                  onChange={(event) => {
                    setReferralCode(event.target.value);
                    setReferralEdited(true);
                  }}
                  placeholder="Leave blank for official default sponsor"
                  data-testid="input-google-signup-referral"
                  className="mt-1.5 h-11 w-full rounded-lg border border-input bg-background px-3 text-sm font-normal"
                />
              </label>
              {errorMessage && (
                <p role="alert" className="rounded-lg border border-destructive/20 bg-destructive/[.04] px-3 py-2 text-xs leading-5 text-destructive">
                  {errorMessage}
                </p>
              )}
              <button
                type="submit"
                disabled={!countryCode || submitting}
                data-testid="button-google-complete-signup"
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-55"
              >
                {submitting ? (
                  <>
                    <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Creating account…
                  </>
                ) : (
                  "Create account"
                )}
              </button>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3 text-xs">
                <a href={appPath(`/forgot-password?panel=${panel}`)} className="font-semibold text-primary underline-offset-4 hover:underline">
                  Recover an existing account
                </a>
                <button type="button" onClick={() => void cancelAndReturn()} className="font-semibold text-muted-foreground hover:text-foreground">
                  Cancel
                </button>
              </div>
            </form>
          </>
        ) : errorMessage ? (
          <div className="space-y-3 p-6 text-center">
            <h1 className="text-lg font-bold text-foreground">Google sign-in could not finish</h1>
            <p role="alert" className="text-sm leading-6 text-destructive">{errorMessage}</p>
            <button
              type="button"
              onClick={() => void cancelAndReturn()}
              className="inline-flex min-h-10 items-center justify-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground"
            >
              Return to sign in
            </button>
          </div>
        ) : (
          <div className="p-6 text-center">
            <p role="status" className="inline-flex items-center justify-center gap-2 text-sm text-muted-foreground">
              <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
              {statusMessage}
            </p>
          </div>
        )}
      </section>
    </main>
  );
}

export function GoogleOAuthButton({
  mode,
  panel,
  disabled = false,
  beforeStart,
}: {
  mode: GoogleMode;
  panel: PanelKey;
  disabled?: boolean;
  beforeStart?: () => boolean | void;
}) {
  const startGoogleOAuth = useContext(GoogleOAuthContext);
  const [pending, setPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const label = "Continue with Google";

  const start = async () => {
    setErrorMessage("");
    if (beforeStart?.() === false) {
      setErrorMessage("We could not retain your country and referral details. Use email sign-up or enable browser storage.");
      return;
    }
    if (!startGoogleOAuth) {
      setErrorMessage("Google sign-in is unavailable in this environment. Use email and password.");
      return;
    }
    setPending(true);
    const error = await startGoogleOAuth({ mode, panel });
    if (error) {
      setPending(false);
      setErrorMessage(error);
    }
  };

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => void start()}
        disabled={disabled || pending}
        data-testid={`button-google-${mode}`}
        className="inline-flex min-h-11 w-full items-center justify-center gap-3 rounded-lg border border-input bg-background px-4 text-sm font-semibold text-foreground transition-colors hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-55"
      >
        {pending ? (
          <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
        ) : (
          <svg viewBox="0 0 48 48" className="h-[18px] w-[18px]" aria-hidden="true">
            <path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.4 9.4 0 0 1-4.1 6.2v5.1h6.6c3.9-3.6 6.1-8.9 6.1-15z" />
            <path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.5-4.9l-6.6-5.1c-1.8 1.2-4.1 2-6.9 2-5.3 0-9.8-3.6-11.4-8.4H5.8v5.3A20 20 0 0 0 24 44z" />
            <path fill="#FBBC05" d="M12.6 27.6a12 12 0 0 1 0-7.2v-5.3H5.8a20 20 0 0 0 0 17.8l6.8-5.3z" />
            <path fill="#EA4335" d="M24 12c3 0 5.6 1 7.7 3.1l5.8-5.8C34 6 29.5 4 24 4A20 20 0 0 0 5.8 15.1l6.8 5.3C14.2 15.6 18.7 12 24 12z" />
          </svg>
        )}
        {pending ? "Connecting to Google…" : label}
      </button>
      {errorMessage && <p role="alert" className="text-xs leading-5 text-destructive">{errorMessage}</p>}
    </div>
  );
}
