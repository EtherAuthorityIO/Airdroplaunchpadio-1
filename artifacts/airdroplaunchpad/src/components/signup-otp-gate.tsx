import { useEffect, useState, type FormEvent } from 'react';
import { useRequestSignupEmailOtp, useVerifySignupEmailOtp } from '@workspace/api-client-react';
import { ArrowLeft, CheckCircle2, Copy, KeyRound, LoaderCircle, Mail, ShieldCheck } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { countryOptions } from '@/lib/country-options';

type SignupOtpGateProps = {
  onVerified: (email: string, countryCode: string) => void;
  initialEmail?: string;
  readOnlyEmail?: boolean;
};

const GENERIC_REQUEST_SUCCESS = 'If this email can be used to create an account, a code will be sent shortly.';

export default function SignupOtpGate({ onVerified, initialEmail = '', readOnlyEmail = false }: SignupOtpGateProps) {
  const privacySafeMutation = { meta: { suppressGlobalError: true } };
  const requestOtp = useRequestSignupEmailOtp({ mutation: privacySafeMutation });
  const verifyOtp = useVerifySignupEmailOtp({ mutation: privacySafeMutation });
  const [email, setEmail] = useState(initialEmail);
  const [countryCode, setCountryCode] = useState('');
  const [code, setCode] = useState('');
  const [stage, setStage] = useState<'email' | 'code'>('email');
  const [message, setMessage] = useState('');
  const [requestComplete, setRequestComplete] = useState(false);
  const [verificationFailed, setVerificationFailed] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [copied, setCopied] = useState(false);
  const [developmentOtp, setDevelopmentOtp] = useState<{ code: string; expiresAt: string } | null>(null);

  useEffect(() => {
    if (!developmentOtp) return;
    const timeout = window.setTimeout(() => setDevelopmentOtp(null),
      Math.max(0, Date.parse(developmentOtp.expiresAt) - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [developmentOtp]);

  const showDevelopmentOtp = (preview?: { code: string; expiresAt: string }) => {
    const enabled = import.meta.env.DEV && preview && /^[0-9]{6}$/.test(preview.code)
      && Date.parse(preview.expiresAt) > Date.now();
    setDevelopmentOtp(enabled ? preview : null);
    return Boolean(enabled);
  };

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
    setDevelopmentOtp(null);
    requestOtp.mutate({ data: { email: normalizedEmail } }, {
      onSuccess: (result) => {
        setRequestComplete(true);
        setStage('code');
        setCode('');
        setMessage(showDevelopmentOtp(result.developmentOtp)
          ? 'Testing mode: your temporary code is shown below. Enter it to continue.'
          : result.message === 'If this address can be registered, the temporary code will appear in the API Server development log.'
          ? 'For this preview, check the API Server development log for your temporary six-digit code. It expires in 10 minutes.'
          : GENERIC_REQUEST_SUCCESS);
      },
      onError: () => {
        // Never surface provider or account-specific details at the signup boundary.
        setHasError(true);
        setMessage('We could not process that request right now. Please try again shortly.');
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
          setDevelopmentOtp(null);
          setMessage('Email confirmed. Continue to secure account setup.');
          onVerified(result.email, countryCode);
          return;
        }
        setVerificationFailed(true);
        setHasError(true);
        setMessage('That code could not be verified. Check it and try again.');
      },
      onError: () => {
        setVerificationFailed(true);
        setHasError(true);
        setMessage('That code could not be verified. Check it and try again.');
      },
    });
  };

  const resendCode = () => {
    setMessage('');
    setHasError(false);
    setCopied(false);
    setVerificationFailed(false);
    setRequestComplete(false);
    setDevelopmentOtp(null);
    requestOtp.mutate({ data: { email: normalizedEmail } }, {
      onSuccess: (result) => {
        setCode('');
        setRequestComplete(true);
        setMessage(showDevelopmentOtp(result.developmentOtp)
          ? 'Testing mode: your new temporary code is shown below. The previous code no longer works.'
          : result.message === 'If this address can be registered, the temporary code will appear in the API Server development log.'
          ? 'For this preview, check the API Server development log for your temporary six-digit code. It expires in 10 minutes.'
          : GENERIC_REQUEST_SUCCESS);
      },
      onError: () => {
        setHasError(true);
        setMessage('We could not process that request right now. Please try again shortly.');
      },
    });
  };

  return (
    <section className="overflow-hidden rounded-2xl border border-card-border bg-card shadow-[0_20px_60px_-38px_hsl(174_45%_24%/0.35)]" aria-labelledby="signup-otp-heading" data-testid="signup-otp-gate">
      <div className="border-b border-border/80 bg-secondary/35 px-6 py-5 sm:px-8">
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-[14px] bg-primary text-primary-foreground"><ShieldCheck className="h-5 w-5" aria-hidden="true" /></span>
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[.16em] text-primary">Drop Connect · account check</p>
            <h2 id="signup-otp-heading" className="font-display mt-1 text-xl font-bold tracking-tight">Confirm your email</h2>
          </div>
        </div>
      </div>

      {stage === 'email' ? (
        <form className="space-y-5 px-6 py-6 sm:px-8 sm:py-7" onSubmit={requestCode}>
          <div>
            <p className="text-sm leading-6 text-muted-foreground">We’ll check your inbox before account setup. Email confirmation is a separate step from your secure sign-in.</p>
          </div>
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
          <button type="submit" disabled={!normalizedEmail || !countryCode || requestOtp.isPending} data-testid="button-request-signup-otp" className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-55">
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
          {import.meta.env.DEV && developmentOtp && <aside aria-label="Temporary testing OTP" className="rounded-xl border border-amber-500/40 bg-amber-50 p-4 text-amber-950" data-testid="development-otp-preview">
            <p className="text-xs font-bold uppercase tracking-wide">Temporary testing mode</p>
            <p className="mt-2 text-sm">Your test verification code</p>
            <p className="mt-2 select-all font-mono text-3xl font-bold tracking-[.25em]" data-testid="development-otp-code">{developmentOtp.code}</p>
            <p className="mt-2 text-xs leading-5">Valid until {new Date(developmentOtp.expiresAt).toLocaleTimeString()}. This tests the signup flow; it does not prove ownership of this email. Not available in production.</p>
            <button type="button" onClick={() => setCode(developmentOtp.code)} className="mt-3 min-h-10 rounded-lg border border-amber-700/30 bg-white px-3 text-sm font-semibold" data-testid="button-use-development-otp">Use this test code</button>
          </aside>}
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
          <button type="submit" disabled={code.length !== 6 || verifyOtp.isPending} data-testid="button-verify-signup-otp" className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-55">
            {verifyOtp.isPending ? <><LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />Checking code</> : <>Confirm email<ShieldCheck className="h-4 w-4" aria-hidden="true" /></>}
          </button>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-4">
            {!readOnlyEmail && <button type="button" disabled={requestOtp.isPending} onClick={() => { setStage('email'); setCode(''); setMessage(''); setHasError(false); setVerificationFailed(false); setCopied(false); setDevelopmentOtp(null); }} data-testid="button-change-signup-email" className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"><ArrowLeft className="h-3.5 w-3.5" />Change email</button>}
            <button type="button" disabled={requestOtp.isPending} onClick={resendCode} data-testid="button-resend-signup-otp" className="text-xs font-semibold text-primary underline-offset-4 hover:underline">{requestOtp.isPending ? 'Requesting…' : 'Send a new code'}</button>
          </div>
        </form>
      )}
    </section>
  );
}
