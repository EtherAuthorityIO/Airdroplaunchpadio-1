import { useEffect, useState, type FormEvent } from 'react';
import {
  getResolveReferralSponsorQueryKey,
  useRequestSignupEmailOtp,
  useResolveReferralSponsor,
  useVerifySignupEmailOtp,
} from '@workspace/api-client-react';
import { ArrowLeft, CheckCircle2, Copy, KeyRound, LoaderCircle, Mail, Pencil, ShieldCheck, UserCheck } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { countryOptions } from '@/lib/country-options';
import { GoogleOAuthButton } from '@/components/google-oauth-button';

type SignupOtpGateProps = {
  onVerified: (email: string, countryCode: string, confirmedReferralCode: string, referralEdited: boolean) => void;
  onBeforeGoogleSignUp?: (countryCode: string, referralCode: string, referralEdited: boolean) => boolean | void;
  initialEmail?: string;
  initialReferralCode?: string;
  readOnlyEmail?: boolean;
  panel?: 'user' | 'project_desk' | 'admin';
};

const GENERIC_REQUEST_SUCCESS = 'If this email can be used to create an account, a code will be sent shortly.';

function safeSignupFeedback(error: unknown, fallback: string) {
  const data = typeof error === 'object' && error !== null && 'data' in error ? error.data : null;
  const detail = typeof data === 'object' && data !== null && 'error' in data ? data.error : null;
  if (typeof detail !== 'object' || detail === null || !('code' in detail)) return fallback;
  if (detail.code === 'EMAIL_VERIFICATION_RATE_LIMITED') {
    if ('message' in detail && detail.message === 'Wait one minute before requesting another verification code.') {
      return detail.message;
    }
    return 'You can request up to 10 codes in 15 minutes, one minute apart, with up to 10 code-entry attempts. If a limit is reached, wait 15 minutes before trying again.';
  }
  if (detail.code === 'EMAIL_VERIFICATION_UNAVAILABLE') return 'Email verification is temporarily unavailable. No testing code or bypass is available. Please try again later.';
  if (detail.code === 'INVALID_EMAIL_CODE') return 'The code is invalid, expired, or already used. Request a new email code if needed.';
  return fallback;
}

export default function SignupOtpGate({
  onVerified,
  onBeforeGoogleSignUp,
  initialEmail = '',
  initialReferralCode = '',
  readOnlyEmail = false,
  panel = 'user',
}: SignupOtpGateProps) {
  const privacySafeMutation = { meta: { suppressGlobalError: true } };
  const requestOtp = useRequestSignupEmailOtp({ mutation: privacySafeMutation });
  const verifyOtp = useVerifySignupEmailOtp({ mutation: privacySafeMutation });
  const [email, setEmail] = useState(initialEmail);
  const [countryCode, setCountryCode] = useState('');
  const [referralInput, setReferralInput] = useState(initialReferralCode);
  const [editingReferral, setEditingReferral] = useState(false);
  const [referralEdited, setReferralEdited] = useState(false);
  const [code, setCode] = useState('');
  const [stage, setStage] = useState<'email' | 'code'>('email');
  const [message, setMessage] = useState('');
  const [requestComplete, setRequestComplete] = useState(false);
  const [verificationFailed, setVerificationFailed] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [copied, setCopied] = useState(false);
  const [resendAvailableAt, setResendAvailableAt] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState(0);

  const trimmedReferral = referralInput.trim();
  const resolveParams = trimmedReferral ? { ref: trimmedReferral } : undefined;
  const sponsorLookup = useResolveReferralSponsor(resolveParams, {
    query: {
      queryKey: getResolveReferralSponsorQueryKey(resolveParams),
      retry: false,
    },
  });
  const invalidExplicitReferral = Boolean(trimmedReferral)
    && !sponsorLookup.isLoading
    && sponsorLookup.data?.found === false;

  useEffect(() => {
    const update = () => setRemainingSeconds(Math.max(0, Math.ceil((resendAvailableAt - Date.now()) / 1000)));
    update();
    if (!resendAvailableAt) return;
    const interval = window.setInterval(update, 1_000);
    return () => window.clearInterval(interval);
  }, [resendAvailableAt]);

  const normalizedEmail = email.trim().toLowerCase();
  const copyFeedback = async () => {
    if (!message) return;
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
    } catch {
      setMessage(`${message} (Clipboard unavailable; select this message to copy it.)`);
    }
  };
  const requestCode = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setMessage('');
    setHasError(false);
    setCopied(false);
    setVerificationFailed(false);
    setRequestComplete(false);
    requestOtp.mutate({ data: { email: normalizedEmail } }, {
      onSuccess: (result) => {
        setRequestComplete(true);
        setStage('code');
        setCode('');
        setResendAvailableAt(Date.parse(result.resendAvailableAt) || Date.now() + 60_000);
        setMessage(GENERIC_REQUEST_SUCCESS);
      },
      onError: (error) => {
        // Never surface provider or account-specific details at the signup boundary.
        setHasError(true);
        setMessage(safeSignupFeedback(error, 'We could not process that request right now. Please try again shortly.'));
      },
    });
  };

  const verifyCode = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setRequestComplete(false);
    setMessage('');
    setHasError(false);
    setCopied(false);
    setVerificationFailed(false);
    if (!/^[0-9]{6}$/.test(code)) {
      setHasError(true);
      setMessage('Enter the six-digit code from your email.');
      setVerificationFailed(true);
      return;
    }
    verifyOtp.mutate({ data: { email: normalizedEmail, code } }, {
      onSuccess: (result) => {
        if (result.verified === true) {
          setMessage('Email confirmed. Continue to secure account setup.');
          const finalReferral = trimmedReferral
            ? (sponsorLookup.data?.found ? (sponsorLookup.data.canonicalCode ?? trimmedReferral) : trimmedReferral)
            : '';
          onVerified(result.email, countryCode, finalReferral, referralEdited);
          return;
        }
        setVerificationFailed(true);
        setHasError(true);
        setMessage('That code could not be verified. Check it and try again.');
      },
      onError: (error) => {
        setVerificationFailed(true);
        setHasError(true);
        setMessage(safeSignupFeedback(error, 'That code could not be verified. Check it and try again.'));
      },
    });
  };

  const resendCode = () => {
    setMessage('');
    setHasError(false);
    setCopied(false);
    setVerificationFailed(false);
    setRequestComplete(false);
    requestOtp.mutate({ data: { email: normalizedEmail } }, {
      onSuccess: (result) => {
        setCode('');
        setRequestComplete(true);
        setResendAvailableAt(Date.parse(result.resendAvailableAt) || Date.now() + 60_000);
        setMessage(GENERIC_REQUEST_SUCCESS);
      },
      onError: (error) => {
        setHasError(true);
        setMessage(safeSignupFeedback(error, 'We could not process that request right now. Please try again shortly.'));
      },
    });
  };

  return (
    <section className="overflow-hidden rounded-2xl border border-card-border bg-card shadow-[0_20px_60px_-38px_hsl(174_45%_24%/0.35)]" aria-labelledby="signup-otp-heading" data-testid="signup-otp-gate">
      <div className="border-b border-border/80 bg-secondary/35 px-6 py-5 sm:px-8">
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-[14px] bg-primary text-primary-foreground"><ShieldCheck className="h-5 w-5" aria-hidden="true" /></span>
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[.16em] text-primary">Airdrop Launchpad</p>
            <h2 id="signup-otp-heading" className="font-display mt-1 text-xl font-bold tracking-tight">
              {readOnlyEmail ? 'Confirm your email' : 'Create your account'}
            </h2>
          </div>
        </div>
      </div>

      {stage === 'email' ? (
        <form className="space-y-5 px-6 py-6 sm:px-8 sm:py-7" onSubmit={requestCode}>
          <div>
            <p className="text-sm leading-6 text-muted-foreground">
              {readOnlyEmail
                ? 'We’ll check your inbox before account setup. Email confirmation is a separate step from your secure sign-in.'
                : 'Continue with Google or register with your email, password, and a six-digit verification code.'}
            </p>
          </div>
          {!readOnlyEmail && (
            <>
              <div className="space-y-2">
                <GoogleOAuthButton
                  mode="signup"
                  panel={panel}
                  disabled={sponsorLookup.isLoading || invalidExplicitReferral}
                  beforeStart={() => {
                    const finalReferral = trimmedReferral
                      ? (sponsorLookup.data?.found ? (sponsorLookup.data.canonicalCode ?? trimmedReferral) : trimmedReferral)
                      : '';
                    return onBeforeGoogleSignUp?.(countryCode, finalReferral, referralEdited);
                  }}
                />
                <p className="text-center text-[11px] leading-4 text-muted-foreground">
                  Existing accounts link automatically. New Google users select their country to finish registration.
                </p>
              </div>
              <div className="flex items-center gap-3 text-[11px] text-muted-foreground" aria-hidden="true">
                <span className="h-px flex-1 bg-border" />
                <span>or continue with email</span>
                <span className="h-px flex-1 bg-border" />
              </div>
            </>
          )}
          <label htmlFor="signup-country" className="block text-xs font-semibold text-foreground">
            Country
            <select
              id="signup-country"
              name="countryCode"
              required
              value={countryCode}
              onChange={(event) => setCountryCode(event.target.value)}
              data-testid="select-signup-country"
              className="mt-2 h-11 w-full rounded-lg border border-input bg-background px-3 text-sm font-normal"
            >
              <option value="" disabled>Select your country</option>
              {countryOptions.map((country) => <option key={country.code} value={country.code}>{country.name}</option>)}
            </select>
          </label>
          <label htmlFor="signup-otp-email" className="block text-xs font-semibold text-foreground">
            Email address
            <span className="relative mt-2 block">
              <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input
                id="signup-otp-email"
                name="email"
                type="email"
                autoComplete="email"
                required
                maxLength={254}
                readOnly={readOnlyEmail}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
                data-testid="input-signup-otp-email"
                className="h-11 bg-background pl-10 text-sm"
              />
            </span>
          </label>
          <div className="rounded-xl border border-border/80 bg-background/70 p-3.5 space-y-2.5" data-testid="section-signup-sponsor">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2 min-w-0">
                <UserCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-foreground">Sponsor / Referral ID</p>
                  {sponsorLookup.isLoading ? (
                    <p className="mt-0.5 text-[11px] text-muted-foreground">Checking Referral ID…</p>
                  ) : sponsorLookup.data?.found && sponsorLookup.data.referralId ? (
                    <p className="mt-0.5 text-[11px] leading-5 text-primary font-medium" data-testid="text-sponsor-confirmation">
                      {sponsorLookup.data.isDefaultSponsor
                        ? `No referral ID entered. You will join through default sponsor: ${sponsorLookup.data.referralId}.`
                        : `You are joining through Referral ID: ${sponsorLookup.data.referralId}.`}
                    </p>
                  ) : invalidExplicitReferral ? (
                    <p role="alert" className="mt-0.5 text-[11px] leading-5 text-destructive" data-testid="text-sponsor-invalid">
                      Referral ID “{trimmedReferral}” was not found. Enter a valid Referral ID or leave blank to use the official default sponsor.
                    </p>
                  ) : (
                    <p className="mt-0.5 text-[11px] leading-5 text-muted-foreground" data-testid="text-sponsor-none">
                      Optional. Leave blank to join under the official default sponsor.
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingReferral((prev) => !prev)}
                data-testid="button-toggle-edit-referral"
                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-[11px] font-semibold text-foreground hover:bg-secondary"
              >
                <Pencil className="h-3 w-3" aria-hidden="true" />
                {editingReferral ? 'Done' : 'Edit'}
              </button>
            </div>
            {editingReferral && (
              <div className="space-y-1.5 pt-1">
                <label htmlFor="signup-referral-id" className="sr-only">Referral ID</label>
                <Input
                  id="signup-referral-id"
                  name="referralCode"
                  type="text"
                  maxLength={64}
                  value={referralInput}
                  onChange={(event) => {
                    setReferralInput(event.target.value);
                    setReferralEdited(true);
                  }}
                  placeholder="@telegram_handle or referral code (optional)"
                  data-testid="input-signup-referral-id"
                  className="h-10 bg-background text-xs font-mono"
                />
                <p className="text-[10px] leading-4 text-muted-foreground">
                  Review your sponsor before completing registration. Your sponsor becomes fixed once your account is created.
                </p>
              </div>
            )}
          </div>
          <button type="submit" disabled={!normalizedEmail || !countryCode || invalidExplicitReferral || requestOtp.isPending} data-testid="button-request-signup-otp" className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-55">
            {requestOtp.isPending ? <><LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />Requesting code</> : <>Email me a code<Mail className="h-4 w-4" aria-hidden="true" /></>}
          </button>
          {message && <div role={hasError ? 'alert' : 'status'} data-testid="status-signup-otp" className={`flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2.5 text-xs leading-5 ${hasError ? 'border-destructive/20 bg-destructive/[.04] text-destructive' : 'border-border bg-background text-muted-foreground'}`}><span className="min-w-0 flex-1">{message}</span>{hasError && <button type="button" onClick={() => void copyFeedback()} className="inline-flex items-center gap-1 rounded-md border border-current/20 px-2 py-1 font-semibold"><Copy className="h-3 w-3" />{copied ? 'Copied' : 'Copy details'}</button>}</div>}
          <p className="text-center text-[10px] leading-5 text-muted-foreground">For privacy, the response does not confirm whether this address is registered.</p>
        </form>
      ) : (
        <form className="space-y-5 px-6 py-6 sm:px-8 sm:py-7" onSubmit={verifyCode}>
          <div className="flex items-start gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><KeyRound className="h-4 w-4" aria-hidden="true" /></span>
            <div className="min-w-0">
              <p className="text-sm leading-6 text-muted-foreground">Enter the six-digit code sent to</p>
              <p className="mt-0.5 break-all text-sm font-semibold">{normalizedEmail}</p>
            </div>
          </div>
          {requestComplete && message && <p role="status" data-testid="status-signup-otp" className="rounded-lg border border-primary/15 bg-primary/[.04] px-3 py-2.5 text-xs leading-5 text-muted-foreground">{message}</p>}
          <p className="text-xs leading-5 text-muted-foreground">Codes expire after 10 minutes and work once only. Check your inbox and spam folder. A new code invalidates the previous one.</p>
          <label htmlFor="signup-otp-code" className="block text-xs font-semibold text-foreground">
            Verification code
            <Input
              id="signup-otp-code"
              name="code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              value={code}
              onChange={(event) => {
                setCode(event.target.value.replace(/\D/g, '').slice(0, 6));
                if (hasError) {
                  setHasError(false);
                  setVerificationFailed(false);
                  setMessage('');
                  setCopied(false);
                }
              }}
              placeholder="000000"
              data-testid="input-signup-otp-code"
              aria-describedby={message && message !== GENERIC_REQUEST_SUCCESS ? 'signup-otp-feedback' : undefined}
              aria-invalid={verificationFailed}
              className="mt-2 h-12 bg-background text-center font-mono text-xl tracking-[.42em]"
            />
          </label>
          {message && message !== GENERIC_REQUEST_SUCCESS && !requestComplete && <div id="signup-otp-feedback" role={hasError ? 'alert' : 'status'} data-testid="status-signup-otp" className={`flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2.5 text-xs leading-5 ${hasError ? 'border-destructive/20 bg-destructive/[.04] text-destructive' : 'border-primary/15 bg-primary/[.04] text-primary'}`}><span className="min-w-0 flex-1">{message}</span>{hasError && <button type="button" onClick={() => void copyFeedback()} className="inline-flex items-center gap-1 rounded-md border border-current/20 px-2 py-1 font-semibold"><Copy className="h-3 w-3" />{copied ? 'Copied' : 'Copy details'}</button>}</div>}
          {message === 'Email confirmed. Continue to secure account setup.' && <p role="status" data-testid="status-signup-otp-success" className="inline-flex items-center gap-2 text-xs font-semibold text-primary"><CheckCircle2 className="h-4 w-4" />Email confirmed</p>}
          <button type="submit" disabled={code.length !== 6 || verifyOtp.isPending || requestOtp.isPending} data-testid="button-verify-signup-otp" className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-55">
            {verifyOtp.isPending ? <><LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />Checking code</> : <>Confirm email<ShieldCheck className="h-4 w-4" aria-hidden="true" /></>}
          </button>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-4">
            {!readOnlyEmail && <button type="button" disabled={requestOtp.isPending || verifyOtp.isPending} onClick={() => { setStage('email'); setCode(''); setMessage(''); setHasError(false); setVerificationFailed(false); setCopied(false); }} data-testid="button-change-signup-email" className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"><ArrowLeft className="h-3.5 w-3.5" />Change email</button>}
            <button type="button" disabled={requestOtp.isPending || verifyOtp.isPending || remainingSeconds > 0} onClick={resendCode} data-testid="button-resend-signup-otp" className="text-xs font-semibold text-primary underline-offset-4 hover:underline disabled:opacity-50">{requestOtp.isPending ? 'Requesting…' : remainingSeconds > 0 ? `Resend in ${remainingSeconds}s` : 'Send a new code'}</button>
          </div>
        </form>
      )}
    </section>
  );
}
