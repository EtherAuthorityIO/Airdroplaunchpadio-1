import { useMemo, useState } from 'react';
import { Download, Search, Users } from 'lucide-react';
import {
  exportAdminNewsletterSubscribers,
  getListAdminNewsletterSubscribersQueryKey,
  getListAdminNewsletterUnsubscribesQueryKey,
  useListAdminNewsletterSubscribers,
  useListAdminNewsletterUnsubscribes,
  useRemoveAdminNewsletterSubscriber,
  useUpdateAdminNewsletterSubscriber,
} from '@workspace/api-client-react';
import type { ListAdminNewsletterSubscribersParams } from '@workspace/api-client-react';
import { useQueryClient } from '@tanstack/react-query';
import { safeErrorDetails } from '@/lib/error-feedback';
import QueryErrorNotice from '@/components/query-error-notice';
import { AdminGuidance } from '@/components/admin-guidance';

const PAGE_SIZE = 20;
const date = (value: string | null) => value ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : '—';
const escapeCsv = (value: string) => `"${(/[=+\-@]/.test(value[0] ?? '') ? `'${value}` : value).replaceAll('"', '""')}"`;

export default function AdminNewsletterPanel() {
  const client = useQueryClient();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<ListAdminNewsletterSubscribersParams['status']>('all');
  const [page, setPage] = useState(1);
  const [showUnsubscribes, setShowUnsubscribes] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const params = useMemo<ListAdminNewsletterSubscribersParams>(() => ({ search: search.trim() || undefined, status, page, pageSize: PAGE_SIZE }), [search, status, page]);
  const subscribers = useListAdminNewsletterSubscribers(params, { query: { queryKey: getListAdminNewsletterSubscribersQueryKey(params), staleTime: 30_000 } });
  const unsubscribes = useListAdminNewsletterUnsubscribes(
    { page, pageSize: PAGE_SIZE, search: search.trim() || undefined },
    { query: { queryKey: getListAdminNewsletterUnsubscribesQueryKey({ page, pageSize: PAGE_SIZE, search: search.trim() || undefined }), enabled: showUnsubscribes, staleTime: 30_000 } },
  );
  const update = useUpdateAdminNewsletterSubscriber({ mutation: {
    onSuccess: async (result) => {
      await client.invalidateQueries({ queryKey: getListAdminNewsletterSubscribersQueryKey() });
      setFeedback(`Subscriber status updated to ${result.status}.`);
      setError('');
    },
    onError: (reason) => { setFeedback('Subscriber status could not be changed.'); setError(safeErrorDetails(reason)); },
  } });
  const remove = useRemoveAdminNewsletterSubscriber({ mutation: {
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: getListAdminNewsletterSubscribersQueryKey() }),
        client.invalidateQueries({ queryKey: getListAdminNewsletterUnsubscribesQueryKey() }),
      ]);
      setFeedback('The subscriber record was removed and suppressed from queued marketing mail.');
      setError('');
    },
    onError: (reason) => { setFeedback('The subscriber record could not be removed.'); setError(safeErrorDetails(reason)); },
  } });
  const exportCsv = async () => {
    setFeedback('Preparing the protected export…');
    setError('');
    try {
      const result = await exportAdminNewsletterSubscribers({ search: search.trim() || undefined, status });
      const rows = [['Email', 'Status', 'Consent date', 'Confirmation date', 'Unsubscribe date', 'Created date'], ...result.items.map((row) => [row.email, row.status, row.consentedAt, row.confirmedAt ?? '', row.unsubscribedAt ?? '', row.createdAt])];
      const blob = new Blob([`\uFEFF${rows.map((row) => row.map((value) => escapeCsv(String(value ?? ''))).join(',')).join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `airdrop-launchpad-newsletter-${new Date(result.exportedAt).toISOString().slice(0, 10)}.csv`;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setFeedback(`${result.items.length} matching subscriber records exported.`);
    } catch (reason) {
      setFeedback('The protected export could not be prepared.');
      setError(safeErrorDetails(reason));
    }
  };
  const total = showUnsubscribes ? unsubscribes.data?.total ?? 0 : subscribers.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const loading = showUnsubscribes ? unsubscribes.isLoading : subscribers.isLoading;
  const failed = showUnsubscribes ? unsubscribes.isError : subscribers.isError;
  const retry = () => { if (showUnsubscribes) void unsubscribes.refetch(); else void subscribers.refetch(); };

  return <section className="overflow-hidden rounded-2xl border border-card-border bg-card shadow-sm" data-testid="section-admin-newsletter">
    <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border/70 p-5 sm:p-6">
      <div><p className="font-mono text-[9px] uppercase tracking-[.16em] text-primary">Consent-based email updates</p><h3 className="font-display mt-1 text-xl font-bold">Newsletter Management</h3><p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">Only confirmed addresses are eligible for newsletter sends. Unsubscribed addresses remain suppressed unless they submit new consent and confirm again.</p></div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => { setShowUnsubscribes(false); setPage(1); }} aria-pressed={!showUnsubscribes} className={`min-h-9 rounded-lg px-3 text-xs font-bold ${!showUnsubscribes ? 'bg-primary text-primary-foreground' : 'border border-border hover:bg-secondary'}`}>Subscribers</button>
        <button type="button" onClick={() => { setShowUnsubscribes(true); setPage(1); }} aria-pressed={showUnsubscribes} className={`min-h-9 rounded-lg px-3 text-xs font-bold ${showUnsubscribes ? 'bg-primary text-primary-foreground' : 'border border-border hover:bg-secondary'}`}>Unsubscribe history</button>
        {!showUnsubscribes && <button type="button" onClick={() => void exportCsv()} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-border px-3 text-xs font-bold hover:bg-secondary" data-testid="button-export-newsletter"><Download className="h-3.5 w-3.5" />Export CSV</button>}
      </div>
    </header>
     <div className="px-5 pt-4 sm:px-6">
       <AdminGuidance
         purpose="Review confirmed newsletter subscribers and unsubscribe history, update subscriber status, or prepare a protected CSV export."
         scope="Subscriber records and marketing eligibility; unsubscribed addresses remain suppressed unless they submit and confirm new consent."
         confirm="Use the view and filters to find records. Status changes and removals take effect only after the API confirms them; Export CSV downloads the matching protected records."
       />
     </div>
    <div className="grid gap-3 border-b border-border/70 p-4 sm:grid-cols-[1fr_200px_auto] sm:p-5">
      <label className="relative"><span className="sr-only">Search newsletter email addresses</span><Search aria-hidden="true" className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Search email address" className="min-h-10 w-full rounded-lg border border-input bg-background pl-9 pr-3 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid="input-newsletter-search" /></label>
      {!showUnsubscribes && <label><span className="sr-only">Filter newsletter subscribers</span><select value={status} onChange={(event) => { setStatus(event.target.value as ListAdminNewsletterSubscribersParams['status']); setPage(1); }} className="min-h-10 w-full rounded-lg border border-input bg-background px-3 text-xs" data-testid="select-newsletter-status"><option value="all">All statuses</option><option value="active">Active</option><option value="pending">Pending confirmation</option><option value="deactivated">Deactivated</option><option value="unsubscribed">Unsubscribed</option></select></label>}
      <div className="flex items-center gap-2 rounded-lg bg-primary/[.04] px-3 text-xs font-semibold text-primary"><Users className="h-4 w-4" />{subscribers.data?.activeCount ?? '—'} active confirmed</div>
    </div>
    {feedback && <p role="status" className="px-5 pt-4 text-xs text-foreground" data-testid="status-newsletter-admin">{feedback}</p>}
    {error && <p role="alert" className="break-words px-5 pt-2 text-xs text-destructive" data-testid="error-newsletter-admin">{error}</p>}
    {failed ? <div className="p-5"><QueryErrorNotice title={showUnsubscribes ? 'Unsubscribe history could not load.' : 'Newsletter records could not load.'} error={showUnsubscribes ? unsubscribes.error : subscribers.error} onRetry={retry} /></div>
      : loading ? <div role="status" aria-label="Loading newsletter records" className="space-y-2 p-5"><div className="skeleton h-12 rounded-lg" /><div className="skeleton h-12 rounded-lg" /></div>
        : showUnsubscribes
          ? !unsubscribes.data?.items.length ? <div className="p-8 text-center text-sm text-muted-foreground">No matching unsubscribe records.</div>
            : <div className="divide-y divide-border/70">{unsubscribes.data.items.map((record) => <div key={record.id} className="flex flex-wrap items-center justify-between gap-4 px-5 py-4" data-testid={`row-newsletter-${record.id}`}><div><p className="break-all text-sm font-semibold text-foreground">{record.email}</p><p className="mt-1 text-[10px] text-muted-foreground">Unsubscribed {date(record.createdAt)}</p></div></div>)}</div>
          : !subscribers.data?.items.length ? <div className="p-8 text-center text-sm text-muted-foreground">No matching newsletter records.</div>
            : <div className="divide-y divide-border/70">{subscribers.data.items.map((record) => <div key={record.id} className="flex flex-wrap items-center justify-between gap-4 px-5 py-4" data-testid={`row-newsletter-${record.id}`}>
              <div className="min-w-0"><p className="break-all text-sm font-semibold text-foreground">{record.email}</p><p className="mt-1 text-[10px] leading-5 text-muted-foreground">Status {record.status} · Consented {date(record.consentedAt)} · Confirmed {date(record.confirmedAt)}</p></div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-muted px-2.5 py-1 font-mono text-[9px] uppercase tracking-wide text-muted-foreground">{record.status}</span>
                {(record.status === 'active' || record.status === 'deactivated') && <button type="button" disabled={update.isPending} onClick={() => update.mutate({ subscriberId: record.id, data: { status: record.status === 'active' ? 'deactivated' : 'active' } })} className="min-h-9 rounded-lg border border-border px-3 text-xs font-semibold hover:bg-secondary disabled:opacity-50" data-testid={`button-newsletter-toggle-${record.id}`}>{record.status === 'active' ? 'Deactivate' : 'Activate'}</button>}
                <button type="button" disabled={remove.isPending} onClick={() => { if (window.confirm(`Remove ${record.email} and suppress it from queued marketing mail?`)) remove.mutate({ subscriberId: record.id }); }} className="min-h-9 rounded-lg border border-destructive/30 px-3 text-xs font-semibold text-destructive hover:bg-destructive/5 disabled:opacity-50" data-testid={`button-newsletter-remove-${record.id}`}>Remove</button>
              </div>
            </div>)}</div>}
    <footer className="flex items-center justify-between gap-3 border-t border-border/70 px-5 py-4">
      <span className="font-mono text-[10px] text-muted-foreground">{total} records · page {page} of {totalPages}</span>
      <div className="flex gap-2"><button type="button" disabled={page <= 1} onClick={() => setPage((value) => value - 1)} className="min-h-9 rounded-lg border border-border px-3 text-xs font-semibold disabled:opacity-40">Previous</button><button type="button" disabled={page >= totalPages} onClick={() => setPage((value) => value + 1)} className="min-h-9 rounded-lg border border-border px-3 text-xs font-semibold disabled:opacity-40">Next</button></div>
    </footer>
  </section>;
}
