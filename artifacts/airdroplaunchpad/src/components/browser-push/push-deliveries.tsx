import { useState } from 'react';
import { getListAdminBrowserPushDeliveriesQueryKey, useListAdminBrowserPushDeliveries } from '@workspace/api-client-react';
import { safeErrorDetails } from '@/lib/error-feedback';
import { nf, pushDate, PushErrorPanel } from './push-shared';

const tone: Record<string, string> = {
  accepted: 'text-emerald-800', failed: 'text-rose-800', unknown: 'text-amber-800', skipped: 'text-muted-foreground', pending: 'text-muted-foreground', attempting: 'text-primary',
};

export default function PushDeliveries({ notificationId, active }: { notificationId: string; active: boolean }) {
  const [page, setPage] = useState(1);
  const params = { page };
  const list = useListAdminBrowserPushDeliveries(notificationId, params, { query: {
    enabled: !!notificationId,
    queryKey: getListAdminBrowserPushDeliveriesQueryKey(notificationId, params),
    refetchInterval: active ? 6000 : false,
  } });
  const data = list.data;
  const pages = data ? Math.max(1, Math.ceil(data.total / Math.max(1, data.pageSize))) : 1;

  return <section className="rounded-xl border border-border" data-testid="section-push-deliveries">
    <div className="flex flex-wrap items-end justify-between gap-2 border-b border-border/70 px-4 py-3">
      <div>
        <p className="font-mono text-[9px] uppercase tracking-[.15em] text-primary">Per-device attempts</p>
        <h5 className="text-sm font-bold">Delivery history</h5>
        <p className="text-[10px] text-muted-foreground">Subscription IDs are opaque. Endpoints and keys are never shown. "Accepted" is a provider response, not OS confirmation.</p>
      </div>
      <span className="font-mono text-[10px] text-muted-foreground">{data ? `${nf(data.total)} rows` : '—'}{active && ' · refreshing every 6s'}</span>
    </div>
    {list.isLoading ? <div role="status" aria-label="Loading deliveries" className="space-y-2 p-4"><div className="skeleton h-9 rounded-lg" /><div className="skeleton h-9 rounded-lg" /></div>
      : list.isError ? <div className="p-3"><PushErrorPanel title="Delivery history could not load." detail={safeErrorDetails(list.error)} onRetry={() => list.refetch()} testId="error-push-deliveries" /></div>
        : !data?.items.length ? <p className="px-4 py-8 text-center text-xs text-muted-foreground">No delivery rows yet. Rows appear once a send is queued.</p>
          : <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-[11px]">
            <thead className="bg-muted/60 font-mono text-[9px] uppercase text-muted-foreground"><tr>{['Subscription', 'Status', 'HTTP', 'Reason', 'Attempted', 'Accepted', 'Display req.', 'Clicked'].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-border/70">{data.items.map((row) => <tr key={row.id} data-testid={`row-delivery-${row.id}`}>
              <td className="px-3 py-2 font-mono text-[10px]">{row.subscriptionId.slice(0, 8)}…{row.subscriptionId.slice(-4)}</td>
              <td className={`px-3 py-2 font-semibold capitalize ${tone[row.status] ?? ''}`}>{row.status}</td>
              <td className="px-3 py-2 font-mono">{row.httpStatus ?? '—'}</td>
              <td className="max-w-[200px] break-words px-3 py-2 text-muted-foreground">{row.reason ?? '—'}</td>
              <td className="px-3 py-2 text-muted-foreground">{pushDate(row.attemptedAt)}</td>
              <td className="px-3 py-2 text-muted-foreground">{pushDate(row.acceptedAt)}</td>
              <td className="px-3 py-2 text-muted-foreground">{pushDate(row.displayRequestedAt)}</td>
              <td className="px-3 py-2 text-muted-foreground">{pushDate(row.clickedAt)}</td>
            </tr>)}</tbody>
          </table></div>}
    {data && pages > 1 && <div className="flex items-center justify-between border-t border-border/70 px-4 py-2">
      <span className="text-[10px] text-muted-foreground">Page {page} of {pages}</span>
      <div className="flex gap-2">
        <button type="button" className="blog-btn !min-h-8" disabled={page <= 1 || list.isFetching} onClick={() => setPage((p) => Math.max(1, p - 1))}>Previous</button>
        <button type="button" className="blog-btn !min-h-8" disabled={page >= pages || list.isFetching} onClick={() => setPage((p) => p + 1)}>Next</button>
      </div>
    </div>}
  </section>;
}
