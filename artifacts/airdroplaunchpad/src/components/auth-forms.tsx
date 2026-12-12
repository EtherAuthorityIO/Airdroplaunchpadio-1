import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'wouter';
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  LoaderCircle,
  Lock,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import { BrandLogo } from '@/components/brand-mark';
import GoogleOAuthButton from '@/components/google-oauth-button';
import { Input } from '@/components/ui/input';
import {
  AuthApiError,
  confirmPasswordReset,
  loginWithPassword,
  registerWithPassword,
  requestPasswordReset,
  useAuth,
} from '@/lib/app-auth';

type PanelKey = 'user' | 'project_desk' | 'admin';

const MIN_PASSWORD_LENGTH = 6;

export function LocalSignInForm({ panel }: { panel: PanelKey }) {
  const [, setLocation] = useLocation();
  const { setAuthenticatedUser } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [pending, setPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage('');
    setPending(true);
    try {
      const result = await loginWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });
      setAuthenticatedUser(result.user);
      setLocation(`/auth/continue?panel=${panel}`);
    } catch (error) {
      setErrorMessage(
        error instanceof AuthApiError
          ? error.message
          : 'Could not sign in right now. Please try again.',
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <section
      className="overflow-hidden rounded-2xl border border-card-border bg-card shadow-[0_20px_60px_-38px_hsl(174_45%_24%/0.35)]"
      aria-labelledby="local-signin-heading"
      data-testid="section-local-sign-in"
    >
      <div className="border-b border-border/80 bg-secondary/35 px-6 py-5 sm:px-8">
        <div className="mb-3">
          <BrandLogo />
        </div>
        <h1 id="local-signin-heading" className="font-display text-xl font-bold tracking-tight text-foreground">
          Welcome back
        </h1>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          Sign in to access your Airdrop Launchpad account.
        </p>
      </div>

      <form className="space-y-4 px-6 py-6 sm:px-8 sm:py-7" onSubmit={(e) => void handleSubmit(e)}>
        <GoogleOAuthButton panel={panel} flow="sign-in" />
        <div className="flex items-center gap-3 py-1 text-[11px] text-muted-foreground" aria-hidden="true">
          <span className="h-px flex-1 bg-border" />
          <span>or sign in with email</span>
          <span className="h-px flex-1 bg-border" />
        </div>
        <label htmlFor="signin-email" className="block text-xs font-semibold text-foreground">
          Email address
          <span className="relative mt-1.5 block">
            <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              id="signin-email"
              name="email"
              type="email"
              autoComplete="email"
              required
              maxLength={254}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              data-testid="input-signin-email"
              className="h-11 bg-background pl-10 text-sm"
            />
          </span>
        </label>

        <label htmlFor="signin-password" className="block text-xs font-semibold text-foreground">
          <span className="flex items-center justify-between gap-2">
            <span>Password</span>
            <Link
              href={`/forgot-password?panel=${panel}`}
              data-testid="link-forgot-password"
              className="text-xs font-semibold text-primary underline-offset-4 hover:underline"
            >
              Forgot password?
            </Link>
          </span>
          <span className="relative mt-1.5 block">
            <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              id="signin-password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              required
              maxLength={128}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Enter your password"
              data-testid="input-signin-password"
              className="h-11 bg-background pl-10 pr-10 text-sm"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </span>
        </label>

        {errorMessage && (
          <div
            role="alert"
            data-testid="status-signin-error"
            className="rounded-lg border border-destructive/20 bg-destructive/[.04] px-3 py-2.5 text-xs leading-5 text-destructive"
          >
            {errorMessage}
          </div>
        )}

        <button
          type="submit"
          disabled={!email.trim() || !password || pending}
          data-testid="button-signin-submit"
          className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-55"
        >
          {pending ? (
            <>
              <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
              Signing in…
            </>
          ) : (
            'Sign in'
          )}
        </button>

        <p className="pt-2 text-center text-sm text-muted-foreground">
          Don’t have an account?{' '}
          <Link
            href={`/sign-up?panel=${panel}`}
            data-testid="link-goto-signup"
            className="font-semibold text-primary underline-offset-4 hover:underline"
          >
            Create account
          </Link>
        </p>
        <p className="text-center text-xs text-muted-foreground">
          Have an existing Clerk account?{' '}
          <Link
            href={`/sign-in?panel=${panel}`}
            data-testid="link-existing-clerk-signin"
            className="font-semibold text-primary underline-offset-4 hover:underline"
          >
            Use Clerk sign-in
          </Link>
        </p>
      </form>
    </section>
  );
}

export function LocalPasswordSignUpForm({
  email,
  countryCode,
  referralCode,
  referralSource,
  panel,
  onClearStoredSignup,
}: {
  email: string;
  countryCode: string;
  referralCode?: string;
  referralSource?: 'referral_link' | 'user_edited';
  panel: PanelKey;
  onClearStoredSignup: () => void;
}) {
  const [, setLocation] = useLocation();
  const { setAuthenticatedUser } = useAuth();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [pending, setPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const passwordTooShort = password.length > 0 && password.length < MIN_PASSWORD_LENGTH;
  const passwordsMismatch = confirmPassword.length > 0 && password !== confirmPassword;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage('');
    if (password.length < MIN_PASSWORD_LENGTH) {
      setErrorMessage(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    if (password !== confirmPassword) {
      setErrorMessage('Passwords do not match.');
      return;
    }
    setPending(true);
    try {
      const result = await registerWithPassword({
        email,
        password,
        countryCode,
        ...(referralCode ? { referralCode, ...(referralSource ? { referralSource } : {}) } : {}),
      });
      onClearStoredSignup();
      setAuthenticatedUser(result.user);
      setLocation(`/auth/continue?panel=${panel}`);
    } catch (error) {
      setErrorMessage(
        error instanceof AuthApiError
          ? error.message
          : 'Could not create your account right now. Please try again.',
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <section
      className="overflow-hidden rounded-2xl border border-card-border bg-card shadow-[0_20px_60px_-38px_hsl(174_45%_24%/0.35)]"
      aria-labelledby="local-signup-password-heading"
      data-testid="section-local-sign-up-password"
    >
      <div className="border-b border-border/80 bg-secondary/35 px-6 py-5 sm:px-8">
        <div className="mb-3">
          <BrandLogo />
        </div>
        <h1 id="local-signup-password-heading" className="font-display text-xl font-bold tracking-tight text-foreground">
          Create your password
        </h1>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          Your email is confirmed. Set a password of at least {MIN_PASSWORD_LENGTH} characters to finish creating your account.
        </p>
      </div>

      <form className="space-y-4 px-6 py-6 sm:px-8 sm:py-7" onSubmit={(e) => void handleSubmit(e)}>
        <div className="flex items-center gap-2 rounded-lg border border-primary/20 bg-primary/[.05] px-3 py-2.5 text-xs">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
          <span className="truncate font-semibold text-foreground" data-testid="text-verified-signup-email">
            {email}
          </span>
        </div>

        <label htmlFor="signup-password" className="block text-xs font-semibold text-foreground">
          Password
          <span className="relative mt-1.5 block">
            <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              id="signup-password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              required
              minLength={MIN_PASSWORD_LENGTH}
              maxLength={128}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder={`At least ${MIN_PASSWORD_LENGTH} characters`}
              data-testid="input-signup-password"
              className="h-11 bg-background pl-10 pr-10 text-sm"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </span>
          <span className={`mt-1 block text-[11px] font-normal ${passwordTooShort ? 'text-destructive' : 'text-muted-foreground'}`}>
            Minimum {MIN_PASSWORD_LENGTH} characters.
          </span>
        </label>

        <label htmlFor="signup-confirm-password" className="block text-xs font-semibold text-foreground">
          Confirm password
          <span className="relative mt-1.5 block">
            <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              id="signup-confirm-password"
              name="confirmPassword"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              required
              minLength={MIN_PASSWORD_LENGTH}
              maxLength={128}
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              placeholder="Re-enter your password"
              data-testid="input-signup-confirm-password"
              className="h-11 bg-background pl-10 text-sm"
            />
          </span>
          {passwordsMismatch && (
            <span className="mt-1 block text-[11px] font-normal text-destructive">
              Passwords do not match.
            </span>
          )}
        </label>

        {errorMessage && (
          <div
            role="alert"
            data-testid="status-signup-password-error"
            className="rounded-lg border border-destructive/20 bg-destructive/[.04] px-3 py-2.5 text-xs leading-5 text-destructive"
          >
            {errorMessage}
          </div>
        )}

        <button
          type="submit"
          disabled={password.length < MIN_PASSWORD_LENGTH || password !== confirmPassword || pending}
          data-testid="button-signup-complete"
          className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-55"
        >
          {pending ? (
            <>
              <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
              Creating account…
            </>
          ) : (
            <>
              Create account
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            </>
          )}
        </button>
      </form>
    </section>
  );
}

export function ForgotPasswordForm({ panel }: { panel: PanelKey }) {
  const [stage, setStage] = useState<'request' | 'confirm' | 'done'>('request');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [resendAvailableAt, setResendAvailableAt] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState(0);

  useEffect(() => {
    const update = () => setRemainingSeconds(Math.max(0, Math.ceil((resendAvailableAt - Date.now()) / 1000)));
    update();
    if (!resendAvailableAt) return;
    const interval = window.setInterval(update, 1_000);
    return () => window.clearInterval(interval);
  }, [resendAvailableAt]);

  const normalizedEmail = email.trim().toLowerCase();

  const handleRequestCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage('');
    setMessage('');
    setPending(true);
    try {
      const result = await requestPasswordReset({ email: normalizedEmail });
      setMessage(result.message);
      setResendAvailableAt(Date.parse(result.resendAvailableAt) || Date.now() + 60_000);
      setStage('confirm');
    } catch (error) {
      setErrorMessage(
        error instanceof AuthApiError
          ? error.message
          : 'Could not send a reset code right now. Please try again shortly.',
      );
    } finally {
      setPending(false);
    }
  };

  const handleConfirmReset = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage('');
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      setErrorMessage(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMessage('Passwords do not match.');
      return;
    }
    setPending(true);
    try {
      const result = await confirmPasswordReset({
        email: normalizedEmail,
        code,
        newPassword,
      });
      setMessage(result.message);
      setStage('done');
    } catch (error) {
      setErrorMessage(
        error instanceof AuthApiError
          ? error.message
          : 'Could not reset your password. Check the code and try again.',
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <section
      className="overflow-hidden rounded-2xl border border-card-border bg-card shadow-[0_20px_60px_-38px_hsl(174_45%_24%/0.35)]"
      aria-labelledby="forgot-password-heading"
      data-testid="section-forgot-password"
    >
      <div className="border-b border-border/80 bg-secondary/35 px-6 py-5 sm:px-8">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary text-primary-foreground">
            <KeyRound className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[.16em] text-primary">Airdrop Launchpad</p>
            <h1 id="forgot-password-heading" className="font-display mt-0.5 text-xl font-bold tracking-tight">
              Reset your password
            </h1>
          </div>
        </div>
      </div>

      {stage === 'request' && (
        <form className="space-y-4 px-6 py-6 sm:px-8 sm:py-7" onSubmit={(e) => void handleRequestCode(e)}>
          <p className="text-xs leading-5 text-muted-foreground">
            Enter your account email and we’ll send a six-digit code so you can set a new password (at least {MIN_PASSWORD_LENGTH} characters).
          </p>
          <label htmlFor="reset-email" className="block text-xs font-semibold text-foreground">
            Email address
            <span className="relative mt-1.5 block">
              <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input
                id="reset-email"
                name="email"
                type="email"
                autoComplete="email"
                required
                maxLength={254}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
                data-testid="input-reset-email"
                className="h-11 bg-background pl-10 text-sm"
              />
            </span>
          </label>
          {errorMessage && (
            <div role="alert" className="rounded-lg border border-destructive/20 bg-destructive/[.04] px-3 py-2.5 text-xs text-destructive">
              {errorMessage}
            </div>
          )}
          <button
            type="submit"
            disabled={!normalizedEmail || pending}
            data-testid="button-request-reset-code"
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-55"
          >
            {pending ? <><LoaderCircle className="h-4 w-4 animate-spin" />Sending code…</> : 'Send reset code'}
          </button>
          <p className="pt-1 text-center text-sm text-muted-foreground">
            <Link href={`/password-sign-in?panel=${panel}`} className="font-semibold text-primary underline-offset-4 hover:underline">
              Back to sign in
            </Link>
          </p>
        </form>
      )}

      {stage === 'confirm' && (
        <form className="space-y-4 px-6 py-6 sm:px-8 sm:py-7" onSubmit={(e) => void handleConfirmReset(e)}>
          {message && (
            <p role="status" className="rounded-lg border border-primary/15 bg-primary/[.04] px-3 py-2.5 text-xs leading-5 text-muted-foreground">
              {message}
            </p>
          )}
          <label htmlFor="reset-code" className="block text-xs font-semibold text-foreground">
            Six-digit reset code
            <Input
              id="reset-code"
              name="code"
              type="text"
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="000000"
              data-testid="input-reset-code"
              className="mt-1.5 h-12 bg-background text-center font-mono text-xl tracking-[.42em]"
            />
          </label>
          <label htmlFor="reset-new-password" className="block text-xs font-semibold text-foreground">
            New password
            <span className="relative mt-1.5 block">
              <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input
                id="reset-new-password"
                name="newPassword"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                required
                minLength={MIN_PASSWORD_LENGTH}
                maxLength={128}
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                placeholder={`At least ${MIN_PASSWORD_LENGTH} characters`}
                data-testid="input-reset-new-password"
                className="h-11 bg-background pl-10 pr-10 text-sm"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </span>
          </label>
          <label htmlFor="reset-confirm-password" className="block text-xs font-semibold text-foreground">
            Confirm new password
            <Input
              id="reset-confirm-password"
              name="confirmPassword"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              required
              minLength={MIN_PASSWORD_LENGTH}
              maxLength={128}
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              placeholder="Re-enter new password"
              data-testid="input-reset-confirm-password"
              className="mt-1.5 h-11 bg-background text-sm"
            />
          </label>
          {errorMessage && (
            <div role="alert" className="rounded-lg border border-destructive/20 bg-destructive/[.04] px-3 py-2.5 text-xs text-destructive">
              {errorMessage}
            </div>
          )}
          <button
            type="submit"
            disabled={code.length !== 6 || newPassword.length < MIN_PASSWORD_LENGTH || newPassword !== confirmPassword || pending}
            data-testid="button-confirm-reset-password"
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-55"
          >
            {pending ? <><LoaderCircle className="h-4 w-4 animate-spin" />Updating password…</> : 'Update password'}
          </button>
          <div className="flex items-center justify-between border-t border-border/70 pt-3 text-xs">
            <button
              type="button"
              onClick={() => { setStage('request'); setErrorMessage(''); }}
              className="inline-flex items-center gap-1 font-semibold text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Change email
            </button>
            <button
              type="button"
              disabled={remainingSeconds > 0 || pending}
              onClick={() => void handleRequestCode({ preventDefault() {} } as FormEvent<HTMLFormElement>)}
              className="font-semibold text-primary underline-offset-4 hover:underline disabled:opacity-50"
            >
              {remainingSeconds > 0 ? `Resend in ${remainingSeconds}s` : 'Resend code'}
            </button>
          </div>
        </form>
      )}

      {stage === 'done' && (
        <div className="space-y-4 px-6 py-6 sm:px-8 sm:py-7">
          <div className="flex items-start gap-2.5 rounded-lg border border-primary/20 bg-primary/[.05] p-3.5 text-xs leading-5 text-foreground">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <span>{message || 'Your password has been updated. You can now sign in.'}</span>
          </div>
          <Link
            href={`/password-sign-in?panel=${panel}`}
            data-testid="link-reset-complete-signin"
            className="inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Continue to sign in
          </Link>
        </div>
      )}
    </section>
  );
}
