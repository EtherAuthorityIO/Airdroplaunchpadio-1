import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, Copy, RefreshCw, X } from 'lucide-react';
import type { BrowserPushAudienceType, BrowserPushCounts, BrowserPushNotificationStatus } from '@workspace/api-client-react';

export const localTimeZone = (() => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'local time'; } catch { return 'local time'; }
})();
export const nf = (value: number) => new Intl.NumberFormat().format(value);
export const pushDate = (value?: string | null) => value
  ? new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }).format(new Date(value))
  : '—';

export const AUDIENCE_OPTIONS: { value: BrowserPushAudienceType; label: string; hint: string }[] = [
  { value: 'all_subscribed', label: 'All Subscribed Users', hint: 'Every active opted-in browser subscription.' },
  { value: 'signed_in_users', label: 'Signed-In Users', hint: 'Active browser subscriptions linked to a registered account.' },
  { value: 'active_recent_30d', label: 'Recently Active (30 Days)', hint: 'Active browser subscriptions updated within the last 30 days.' },
];

export const audienceLabel = (value?: BrowserPushAudienceType | null) =>
  AUDIENCE_OPTIONS.find((item) => item.value === value)?.label ?? 'All Subscribed Users';

export const STATUS_META: Record<BrowserPushNotificationStatus, { label: string; className: string; editable: boolean }> = {
  draft: { label: 'Draft', className: 'bg-muted text-foreground', editable: true },
  scheduled: { label: 'Scheduled', className: 'bg-[#ced14e]/30 text-[#17302f]', editable: true },
  queued: { label: 'Queued', className: 'bg-sky-50 text-sky-900', editable: false },
  sending: { label: 'Sending', className: 'bg-primary/12 text-primary', editable: false },
  sent: { label: 'Sent', className: 'bg-emerald-50 text-emerald-900', editable: false },
  partial: { label: 'Partially Delivered', className: 'bg-amber-50 text-amber-900', editable: false },
  failed: { label: 'Failed', className: 'bg-rose-50 text-rose-900', editable: false },
  cancelled: { label: 'Cancelled', className: 'bg-slate-100 text-slate-700', editable: false },
  archived: { label: 'Archived', className: 'bg-zinc-100 text-zinc-700', editable: false },
};

export function StatusPill({ status }: { status: BrowserPushNotificationStatus }) {
  const meta = STATUS_META[status];
  return <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wide ${meta.className}`} data-testid={`status-push-${status}`}>
    {status === 'sending' && <span className="push-live-dot" aria-hidden="true" />}{meta.label}
  </span>;
}

/** Copyable, sanitized error surface. `detail` must already be passed through safeErrorDetails. */
export function PushErrorPanel({ title, detail, onRetry, onDismiss, testId = 'push-error' }: { title: string; detail: string; onRetry?: () => unknown; onDismiss?: () => void; testId?: string }) {
  const [copied, setCopied] = useState('');
  const copy = async () => {
    try { await navigator.clipboard.writeText(`${title}\n${detail}`); setCopied('Copied'); }
    catch { setCopied('Clipboard unavailable. Select the text to copy.'); }
    window.setTimeout(() => setCopied(''), 1800);
  };
  return <div role="alert" className="blog-callout rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-950" data-testid={testId}>
    <div className="flex items-start gap-2">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-bold">{title}</p>
        {detail && <code className="mt-1 block select-all whitespace-pre-wrap break-words font-mono text-[10px] leading-4">{detail}</code>}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {detail && <button type="button" onClick={() => void copy()} className="inline-flex items-center gap-1 rounded-md border border-current/25 px-2 py-1 text-[10px] font-semibold"><Copy className="h-3 w-3" />Copy details</button>}
          {onRetry && <button type="button" onClick={() => void onRetry()} className="inline-flex items-center gap-1 rounded-md border border-current/25 px-2 py-1 text-[10px] font-semibold" data-testid={`${testId}-retry`}><RefreshCw className="h-3 w-3" />Retry</button>}
          {copied && <span role="status" className="text-[10px]">{copied}</span>}
        </div>
      </div>
      {onDismiss && <button type="button" aria-label="Dismiss error" onClick={onDismiss} className="rounded p-1 hover:bg-amber-100"><X className="h-3.5 w-3.5" /></button>}
    </div>
  </div>;
}

export function ConfirmDialog({ open, title, tone = 'danger', confirmLabel, pending, onConfirm, onCancel, children, testId }: {
  open: boolean; title: string; tone?: 'danger' | 'signal'; confirmLabel: string; pending?: boolean;
  onConfirm: () => void; onCancel: () => void; children: ReactNode; testId: string;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const cancelFn = useRef(onCancel);
  cancelFn.current = onCancel;
  useEffect(() => {
    if (!open) return;
    cancelRef.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') cancelFn.current(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  if (!open) return null;
  return <div className="fixed inset-0 z-50 grid place-items-center bg-[#0c1f22]/55 p-4 backdrop-blur-[2px]" onMouseDown={(event) => { if (event.target === event.currentTarget && !pending) onCancel(); }}>
    <div role="alertdialog" aria-modal="true" aria-labelledby={`${testId}-title`} className="push-dialog w-full max-w-md overflow-hidden rounded-2xl border border-card-border bg-card shadow-2xl" data-testid={testId}>
      <div className={`h-1 ${tone === 'danger' ? 'bg-destructive' : 'bg-[#ced14e]'}`} />
      <div className="p-5">
        <h4 id={`${testId}-title`} className="font-display text-lg font-bold">{title}</h4>
        <div className="mt-3 space-y-2 text-xs leading-5 text-muted-foreground">{children}</div>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button ref={cancelRef} type="button" onClick={onCancel} disabled={pending} className="blog-btn" data-testid={`${testId}-cancel`}>Cancel</button>
          <button type="button" onClick={onConfirm} disabled={pending} className={tone === 'danger' ? 'blog-btn border-destructive bg-destructive text-destructive-foreground hover:!bg-destructive/90' : 'blog-btn blog-btn-signal'} data-testid={`${testId}-confirm`}>{pending ? 'Working…' : confirmLabel}</button>
        </div>
      </div>
    </div>
  </div>;
}

export const COUNT_DEFINITIONS: [keyof BrowserPushCounts, string, string][] = [
  ['recipients', 'Recipients', 'Devices targeted when the send was queued.'],
  ['pending', 'Pending', 'Waiting to be handed to the push provider.'],
  ['attempting', 'Attempting', 'Currently being submitted to the provider.'],
  ['accepted', 'Accepted by provider', 'The push service accepted the request. This is not confirmation that the device showed it.'],
  ['failed', 'Failed', 'The provider rejected the request.'],
  ['unknown', 'Unknown', 'No definitive provider result was recorded.'],
  ['skipped', 'Skipped', 'Not attempted, for example a subscription that became inactive.'],
  ['displayRequests', 'Display requests', 'Browser-reported. Not verified people.'],
  ['clicks', 'Clicks', 'Browser-reported. Not verified people.'],
];

export function CountGrid({ counts, compact }: { counts: BrowserPushCounts; compact?: boolean }) {
  return <dl className={`grid gap-px overflow-hidden rounded-xl border border-border bg-border/70 ${compact ? 'grid-cols-3 sm:grid-cols-5' : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5'}`}>
    {COUNT_DEFINITIONS.map(([key, name, hint]) => <div key={key} className="bg-card px-3 py-2.5" title={hint}>
      <dt className="text-[9px] leading-tight text-muted-foreground">{name}</dt>
      <dd className="mt-1 font-mono text-base font-semibold tracking-tight" data-testid={`count-${key}`}>{nf(counts[key])}</dd>
    </div>)}
  </dl>;
}
