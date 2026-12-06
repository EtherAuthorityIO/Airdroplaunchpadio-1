import { useEffect, useState } from 'react';
import { AlertCircle, Copy, LoaderCircle, RefreshCw, X } from 'lucide-react';
import { safeErrorDetails } from '@/lib/error-feedback';

type ActionErrorEvent = CustomEvent<{ error: unknown; key?: string; retry?: () => Promise<unknown> }>;
type ActionRecoveredEvent = CustomEvent<{ key?: string }>;

export default function GlobalActionFeedback() {
  const [notice, setNotice] = useState<{ details: string; key?: string; retry?: () => Promise<unknown> } | null>(null);
  const [copyState, setCopyState] = useState('');
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    const invalidFields = new Set<string>();
    let validationTimer: number | undefined;
    const onError = (event: Event) => {
      const actionEvent = event as ActionErrorEvent;
      setNotice({
        details: safeErrorDetails(actionEvent.detail?.error),
        key: actionEvent.detail?.key,
        retry: actionEvent.detail?.retry,
      });
      setCopyState('');
      setRetrying(false);
    };
    const onRecovered = (event: Event) => {
      const recoveredEvent = event as ActionRecoveredEvent;
      setNotice((current) => {
        return current?.key && current.key === recoveredEvent.detail?.key ? null : current;
      });
    };
    const onInvalid = (event: Event) => {
      const field = event.target;
      if (!(field instanceof HTMLInputElement || field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement)) return;
      if (field.validity.valid || field.validity.customError) return;
      const name = field.getAttribute('aria-label') || field.name || 'Form field';
      invalidFields.add(`${name}: ${(field.validity.valueMissing && field.dataset.validationMessage) || field.validationMessage || 'Check this value and try again.'}`);
      if (validationTimer !== undefined) return;
      validationTimer = window.setTimeout(() => {
        setNotice({ details: Array.from(invalidFields).join('\n') });
        setCopyState('');
        setRetrying(false);
        invalidFields.clear();
        validationTimer = undefined;
      }, 0);
    };
    window.addEventListener('airdrop-launchpad:action-error', onError);
    window.addEventListener('airdrop-launchpad:action-recovered', onRecovered);
    document.addEventListener('invalid', onInvalid, true);
    return () => {
      window.removeEventListener('airdrop-launchpad:action-error', onError);
      window.removeEventListener('airdrop-launchpad:action-recovered', onRecovered);
      document.removeEventListener('invalid', onInvalid, true);
      if (validationTimer !== undefined) window.clearTimeout(validationTimer);
    };
  }, []);

  if (!notice) return null;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(notice.details);
      setCopyState('Error details copied.');
    } catch {
      setCopyState('Clipboard access failed. Select the error details above to copy them.');
    }
  };
  const retry = async () => {
    if (!notice.retry || retrying) return;
    setRetrying(true);
    try {
      await notice.retry();
    } catch {
      // The query cache publishes the failed retry's error details.
    } finally {
      setRetrying(false);
    }
  };

  return <aside role="alert" aria-live="assertive" aria-atomic="true" className="fixed inset-x-3 bottom-3 z-[100] mx-auto max-h-[45dvh] w-auto max-w-xl overflow-y-auto rounded-xl border border-destructive/30 bg-card p-4 text-destructive shadow-2xl sm:inset-x-auto sm:right-5 sm:bottom-5 sm:w-[min(92vw,36rem)]" data-testid="global-action-error">
    <div className="flex items-start gap-3">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <h2 className="text-sm font-bold">Action not completed</h2>
        <p className="mt-1 text-xs leading-5">No success was confirmed. Review the details and retry from the original action when appropriate.</p>
        <pre className="mt-2 max-h-28 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-destructive/[.04] p-2 font-mono text-[10px] leading-4">{notice.details}</pre>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {notice.retry && <button type="button" onClick={() => void retry()} disabled={retrying} className="inline-flex min-h-8 items-center gap-1.5 rounded-md bg-primary px-2.5 text-[10px] font-semibold text-primary-foreground disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><RefreshCw className={`h-3 w-3 ${retrying ? 'animate-spin' : ''}`} />{retrying ? 'Retrying…' : 'Retry request'}</button>}
          <button type="button" onClick={() => void copy()} className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-destructive/25 px-2.5 text-[10px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><Copy className="h-3 w-3" />{copyState === 'Error details copied.' ? 'Copied' : 'Copy details'}</button>
          {retrying && <span role="status" className="inline-flex items-center gap-1 text-[10px]"><LoaderCircle className="h-3 w-3 animate-spin" />Retry in progress…</span>}
          {copyState && <span role="status" className="text-[10px]">{copyState}</span>}
        </div>
      </div>
      <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss error details" className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><X className="h-4 w-4" /></button>
    </div>
  </aside>;
}
