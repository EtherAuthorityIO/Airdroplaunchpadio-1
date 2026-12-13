import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { HandleSSOCallback, useClerk, useSignIn } from "@clerk/react";
import { LoaderCircle } from "lucide-react";
import { useLocation } from "wouter";
import { AuthApiError, exchangeGoogleIdentity } from "@/lib/app-auth";
import { clearGoogleSignupDraft, readGoogleSignupDraft } from "@/lib/google-oauth-draft";

type PanelKey = "user" | "project_desk" | "admin";
type GoogleMode = "signin" | "signup";
type GoogleRequest = { mode: GoogleMode; panel: PanelKey };
type StartGoogleOAuth = (request: GoogleRequest) => Promise<string | null>;

const GoogleOAuthContext = createContext<StartGoogleOAuth | null>(null);
const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

function appPath(path: string): string {
  return `${basePath}${path}` || "/";
}

function callbackPath(request: GoogleRequest, destination: "callback" | "complete"): string {
  const target = destination === "callback" ? "callback" : "complete";
  const path = destination === "callback"
    ? appPath("/auth/google/callback")
    : appPath("/auth/google/complete");
  const query = new URLSearchParams({ mode: request.mode, panel: request.panel });
  return `${path}?${query.toString()}`;
}

export function ClerkGoogleOAuthProvider({ children }: { children: ReactNode }) {
  const { signIn } = useSignIn();
  const startGoogleOAuth = useCallback<StartGoogleOAuth>(async (request) => {
    try {
      const { error } = await signIn.sso({
        strategy: "oauth_google",
        redirectCallbackUrl: callbackPath(request, "callback"),
        redirectUrl: callbackPath(request, "complete"),
      });
      if (error) return "Google sign-in is unavailable right now. Please try again or use email and password.";
      return null;
    } catch {
      return "Google sign-in is unavailable right now. Please try again or use email and password.";
    }
  }, [signIn]);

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

  return (
    <main className="flex min-h-[70dvh] flex-col items-center justify-center gap-4 px-4 text-center">
      <HandleSSOCallback
        navigateToApp={({ session, decorateUrl }) => {
          if (session?.currentTask) {
            setCallbackIssue("Your Google account needs an additional security step. Use email and password or contact support.");
            return;
          }
          window.location.assign(decorateUrl(completionUrl));
        }}
        navigateToSignIn={() => {
          setCallbackIssue("Google sign-in requires another verification step. Use email and password to continue.");
        }}
        navigateToSignUp={() => {
          setCallbackIssue("Your Google account needs more information before sign-up can finish. Return to sign-up and use email verification.");
        }}
      />
      {callbackIssue ? (
        <section className="max-w-md space-y-3 rounded-xl border border-border bg-card p-5 shadow-sm">
          <p role="alert" className="text-sm leading-6 text-destructive">{callbackIssue}</p>
          <a href={appPath(`/sign-in?panel=${panel}`)} className="text-sm font-semibold text-primary underline-offset-4 hover:underline">Return to sign in</a>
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
  const [accountNotRegistered, setAccountNotRegistered] = useState(false);
  const started = useRef(false);
  const clerk = useClerk();
  const [, setLocation] = useLocation();

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    let cancelled = false;

    const finish = async () => {
      const draft = mode === "signup" ? readGoogleSignupDraft() : null;
      if (mode === "signup" && !draft) {
        setErrorMessage("Your country and referral details were not available after Google sign-in. Restart sign-up and try again.");
        return;
      }

      try {
        await exchangeGoogleIdentity({
          mode,
          ...(draft ?? {}),
        });
        if (cancelled) return;
        clearGoogleSignupDraft();
        setStatusMessage("Google sign-in complete. Opening your account…");
        const destination = appPath(`/auth/continue?panel=${panel}`);
        try {
          await clerk.signOut({ redirectUrl: destination });
        } catch {
          window.location.assign(destination);
        }
      } catch (error) {
        if (cancelled) return;
        if (error instanceof AuthApiError && error.code === "GOOGLE_ACCOUNT_NOT_REGISTERED") {
          setAccountNotRegistered(true);
          setErrorMessage("No Airdrop Launchpad account matches this Google email. If you already had an account, recover it with the six-digit email code before creating a new account.");
          return;
        }
        setErrorMessage(error instanceof AuthApiError
          ? error.message
          : "Google sign-in could not be verified. Please try again or use email and password.");
      }
    };

    void finish();
    return () => { cancelled = true; };
  }, [clerk, mode, panel]);

  const createAccount = async () => {
    const destination = appPath(`/sign-up?panel=${panel}`);
    try {
      await clerk.signOut({ redirectUrl: destination });
    } catch {
      setLocation(`/sign-up?panel=${panel}`);
    }
  };

  return (
    <main className="flex min-h-[70dvh] flex-col items-center justify-center gap-4 px-4 text-center">
      <section className="w-full max-w-md space-y-3 rounded-xl border border-border bg-card p-6 shadow-sm">
        {errorMessage ? (
          <>
            <h1 className="text-lg font-bold text-foreground">Google sign-in could not finish</h1>
            <p role="alert" className="text-sm leading-6 text-destructive">{errorMessage}</p>
            <a href={appPath(`/sign-in?panel=${panel}`)} className="inline-flex min-h-10 items-center justify-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground">Return to sign in</a>
            {accountNotRegistered && (
              <div className="flex flex-wrap items-center justify-center gap-3">
                <a href={appPath(`/forgot-password?panel=${panel}`)} className="text-sm font-semibold text-primary underline-offset-4 hover:underline">Recover an existing account</a>
                <button type="button" onClick={() => void createAccount()} className="text-sm font-semibold text-primary underline-offset-4 hover:underline">Create a new account</button>
              </div>
            )}
          </>
        ) : (
          <p role="status" className="inline-flex items-center justify-center gap-2 text-sm text-muted-foreground">
            <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
            {statusMessage}
          </p>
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
