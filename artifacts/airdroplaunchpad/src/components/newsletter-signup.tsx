import { useState, type FormEvent } from 'react';
import { Mail, Send } from 'lucide-react';
import { useCreateNewsletterSubscription } from '@workspace/api-client-react';
import { safeErrorDetails } from '@/lib/error-feedback';

const NEWSLETTER_DESCRIPTION = 'Subscribe to receive the latest airdrop updates, new project announcements, important alerts, and platform news directly in your inbox.';

export function NewsletterSignup() {
  const [email, setEmail] = useState('');
  const [consent, setConsent] = useState(false);
  const [message, setMessage] = useState('');
  const [errorText, setErrorText] = useState('');
  const subscription = useCreateNewsletterSubscription({ mutation: {
    onSuccess: (result) => {
      setMessage(result.message);
      setErrorText('');
      setEmail('');
      setConsent(false);
    },
    onError: (error) => {
      setMessage('');
      setErrorText(safeErrorDetails(error));
    },
  } });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setMessage('');
    setErrorText('');
    subscription.mutate({ data: { email: email.trim().toLowerCase(), consent } });
  };
  return <section aria-labelledby="newsletter-heading" className="rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5" data-testid="section-newsletter-signup">
    <div className="flex items-center gap-2 text-primary"><Mail aria-hidden="true" className="h-4 w-4" /><h3 id="newsletter-heading" className="font-display text-base font-bold text-foreground">Subscribe to Our Newsletter</h3></div>
    <p className="mt-2 text-xs leading-5 text-muted-foreground">{NEWSLETTER_DESCRIPTION}</p>
    <form className="mt-4 space-y-3" onSubmit={submit}>
      <label className="block text-xs font-semibold text-foreground">
        Email address
        <input type="email" required maxLength={254} autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring" placeholder="you@example.com" data-testid="input-newsletter-email" />
      </label>
      <label className="flex cursor-pointer items-start gap-2 text-[11px] leading-5 text-muted-foreground">
        <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} required className="mt-1 accent-[#cbd24e]" data-testid="checkbox-newsletter-consent" />
        <span>I agree to receive Airdrop Launchpad newsletter emails. I can unsubscribe at any time.</span>
      </label>
      <button type="submit" disabled={subscription.isPending || !consent} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-xs font-bold text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60" data-testid="button-newsletter-subscribe">
        <Send className="h-3.5 w-3.5" aria-hidden="true" />{subscription.isPending ? 'Submitting…' : 'Subscribe'}
      </button>
    </form>
    {message && <p role="status" className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs leading-5 text-emerald-900" data-testid="status-newsletter">{message}</p>}
    {errorText && <p role="alert" className="mt-3 break-words rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs leading-5 text-rose-900" data-testid="error-newsletter">{errorText}</p>}
  </section>;
}
