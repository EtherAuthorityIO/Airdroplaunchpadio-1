import { useState, type ReactNode } from 'react';
import { AlertTriangle, Check, CheckCircle2, Copy, Info, LoaderCircle } from 'lucide-react';

export type Tone = 'success' | 'error' | 'warning' | 'info' | 'pending';

const TONES: Record<Tone, string> = {
  success: 'border-[#b9d6c8] bg-[#eef7f1] text-[#174a3b]',
  error: 'border-[#ecc3c7] bg-[#fff5f5] text-[#7d1f2c]',
  warning: 'border-[#e5d49a] bg-[#fdf9e8] text-[#5b4a0e]',
  info: 'border-border bg-muted/50 text-foreground',
  pending: 'border-primary/25 bg-primary/5 text-foreground',
};
const ICONS: Record<Tone, ReactNode> = {
  success: <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />,
  error: <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />,
  warning: <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />,
  info: <Info className="h-4 w-4 shrink-0" aria-hidden="true" />,
  pending: <LoaderCircle className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />,
};

export function CopyDetailsButton({ details, testId = 'button-copy-details' }: { details: string; testId?: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(details);
      setState('copied');
      window.setTimeout(() => setState('idle'), 1800);
    } catch {
      setState('failed');
    }
  };
  return <span className="inline-flex flex-wrap items-center gap-2">
    <button type="button" onClick={() => void copy()} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-current/25 bg-white/60 px-2.5 text-[11px] font-semibold transition hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid={testId}>
      {state === 'copied' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}{state === 'copied' ? 'Copied' : 'Copy details'}
    </button>
    {state === 'failed' && <span role="status" className="text-[11px]">Clipboard unavailable — select the text above to copy it.</span>}
  </span>;
}

export function Callout({ tone, title, details, children, action, testId }: { tone: Tone; title: string; details?: string; children?: ReactNode; action?: ReactNode; testId?: string }) {
  return <div role={tone === 'error' ? 'alert' : 'status'} aria-live="polite" className={`blog-callout rounded-xl border px-3.5 py-3 text-xs ${TONES[tone]}`} data-testid={testId}>
    <div className="flex items-start gap-2.5">
      <span className="mt-0.5">{ICONS[tone]}</span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold leading-5">{title}</p>
        {children && <div className="mt-1 leading-5 opacity-90">{children}</div>}
        {details && <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-white/60 p-2 font-mono text-[10px] leading-4">{details}</pre>}
        {(details || action) && <div className="mt-2 flex flex-wrap items-center gap-2">{action}{details && <CopyDetailsButton details={details} />}</div>}
      </div>
    </div>
  </div>;
}
