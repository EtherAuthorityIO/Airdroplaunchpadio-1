import { useState } from 'react';
import { useClerk } from '@clerk/react';
import { useQueryClient } from '@tanstack/react-query';
import { Copy, ExternalLink, LoaderCircle, LogIn, ShieldCheck } from 'lucide-react';
import { safeErrorDetails } from '@/lib/error-feedback';

export default function SessionRecovery({ signInPath, details }: { signInPath: string; details: string }) {
  const { signOut } = useClerk();
  const client = useQueryClient();
  const [pending, setPending] = useState(false);
  const [resetError, setResetError] = useState('');
  const [copyState, setCopyState] = useState('');

  const signInAgain = async () => {
    if (pending) return;
    setPending(true);
    setResetError('');
    setCopyState('');
    try {
      await client.cancelQueries();
      client.clear();
      // Use Clerk's own logout so a cached signed-in SDK state cannot redirect
      // the visitor straight back into the same server-rejected session.
      await signOut({ redirectUrl: signInPath });
    } catch (error) {
      setResetError(safeErrorDetails(error));
    } finally {
      setPending(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(resetError || details);
      setCopyState('Details copied.');
    } catch {
      setCopyState('Clipboard unavailable. Select the details to copy them.');
    }
  };

  return <section data-testid="section-session-recovery" className="rounded-2xl border border-card-border bg-card p-7 shadow-sm sm:p-9">
    <span className="grid h-12 w-12 place-items-center rounded-2xl bg-primary/10 text-primary"><ShieldCheck className="h-6 w-6" aria-hidden="true" /></span>
    <h1 className="font-display mt-5 text-2xl font-bold">Please sign in again</h1>
    <p className="mt-2 text-sm leading-6 text-muted-foreground">Your browser remembers a sign-in, but the server could not authenticate this request. Sign in again to refresh your session. Your account and saved information will not be deleted.</p>
    <button type="button" onClick={() => void signInAgain()} disabled={pending} aria-busy={pending} data-testid="button-refresh-sign-in" className="mt-6 inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
      {pending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />}
      {pending ? 'Opening secure sign-in…' : 'Sign in again'}
    </button>
    <p className="mt-4 text-xs leading-5 text-muted-foreground">If sign-in keeps failing inside Preview, open sign-in in a new tab.</p>
    <a href={signInPath} target="_blank" rel="noopener noreferrer" data-testid="link-standalone-sign-in" className="mt-2 inline-flex min-h-10 items-center gap-1.5 text-xs font-semibold text-primary underline-offset-4 hover:underline">Open sign-in in a new tab<ExternalLink className="h-3.5 w-3.5" /></a>
    {resetError && <div role="alert" className="mt-4 text-sm text-destructive">The session could not be reset. Try signing in again, or use the new-tab link.</div>}
    <details className="mt-4 text-xs text-muted-foreground">
      <summary className="cursor-pointer font-semibold">Technical details</summary>
      <pre data-testid="details-session-recovery" className="mt-2 whitespace-pre-wrap break-words rounded-lg border border-border bg-muted/40 p-3 font-mono text-[10px]">{resetError || details}</pre>
      <button type="button" onClick={() => void copy()} className="mt-2 inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border px-3 font-semibold"><Copy className="h-3.5 w-3.5" />Copy details</button>
    </details>
    {copyState && <p role="status" className="mt-2 text-xs text-muted-foreground">{copyState}</p>}
  </section>;
}
