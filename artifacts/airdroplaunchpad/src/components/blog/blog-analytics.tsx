import { Activity, BarChart3, Eye, RefreshCw } from 'lucide-react';
import { getGetAdminBlogAnalyticsQueryKey, useGetAdminBlogAnalytics } from '@workspace/api-client-react';
import { fmtDateTime, fmtNumber, safeErrorDetails } from './blog-utils';
import { Callout } from './feedback';

const ACTION_LABEL: Record<string, string> = { created: 'Created', updated: 'Updated', published: 'Published', scheduled: 'Scheduled', unpublished: 'Unpublished', deleted: 'Deleted', drafted: 'Moved to draft' };

export default function BlogAnalytics({ onOpenPost }: { onOpenPost: (id: string) => void }) {
  const analytics = useGetAdminBlogAnalytics({ query: { queryKey: getGetAdminBlogAnalyticsQueryKey() } });
  if (analytics.isLoading) return <div role="status" aria-label="Loading blog analytics" className="grid gap-4 p-5 lg:grid-cols-3"><div className="skeleton h-32 rounded-2xl" /><div className="skeleton h-64 rounded-2xl lg:col-span-2" /></div>;
  if (analytics.isError || !analytics.data) return <div className="p-5"><Callout tone="error" title="Blog analytics could not load." details={safeErrorDetails(analytics.error)} action={<button type="button" className="blog-btn min-h-8 bg-white" onClick={() => void analytics.refetch()}>Retry</button>} /></div>;
  const data = analytics.data;
  const max = Math.max(1, ...data.mostViewed.map((p) => p.views));

  return <div className="grid gap-5 p-4 sm:p-6 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)]" data-testid="blog-analytics">
    <div className="space-y-4">
      <section className="relative overflow-hidden rounded-2xl bg-[#17302f] p-5 text-[#eef3e4]">
        <div className="hero-grid pointer-events-none absolute inset-0 opacity-70" aria-hidden="true" />
        <div className="relative">
          <p className="inline-flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-[.16em] text-[#d9dc7a]"><Eye className="h-3.5 w-3.5" />Total recorded views</p>
          <p className="font-display mt-2 text-5xl font-bold tracking-tight" data-testid="text-total-views">{fmtNumber(data.totalViews)}</p>
          <p className="mt-3 text-[11px] leading-5 text-[#c9dbd5]" data-testid="text-views-definition">{data.definition}</p>
        </div>
      </section>
      <button type="button" onClick={() => void analytics.refetch()} disabled={analytics.isFetching} className="blog-btn w-full"><RefreshCw className={`h-3.5 w-3.5 ${analytics.isFetching ? 'animate-spin' : ''}`} />Refresh figures</button>
      <section className="rounded-2xl border border-card-border bg-card p-4">
        <p className="font-mono text-[9px] uppercase tracking-[.16em] text-primary">Recently published</p>
        {!data.recentlyPublished.length ? <p className="mt-3 text-xs text-muted-foreground">Nothing has been published yet.</p>
          : <ul className="mt-2 divide-y divide-border/70">{data.recentlyPublished.map((p) => <li key={p.id}><button type="button" onClick={() => onOpenPost(p.id)} className="w-full py-2 text-left hover:text-primary"><span className="line-clamp-1 text-xs font-semibold">{p.title}</span><span className="font-mono text-[10px] text-muted-foreground">{fmtDateTime(p.publishedAt)} · {fmtNumber(p.views)} views</span></button></li>)}</ul>}
      </section>
    </div>

    <div className="space-y-5">
      <section className="rounded-2xl border border-card-border bg-card">
        <div className="flex items-center gap-2 border-b border-border/70 px-4 py-3"><BarChart3 className="h-4 w-4 text-primary" /><h3 className="font-display font-bold">Most viewed articles</h3></div>
        {!data.mostViewed.length ? <p className="p-5 text-xs text-muted-foreground">No views have been recorded yet. Figures appear once readers open published articles.</p>
          : <ol className="divide-y divide-border/70">{data.mostViewed.map((p, i) => <li key={p.id}><button type="button" onClick={() => onOpenPost(p.id)} className="grid w-full grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 text-left hover:bg-muted/40" data-testid={`row-most-viewed-${p.id}`}>
            <span className="font-mono text-xs text-muted-foreground">{String(i + 1).padStart(2, '0')}</span>
            <span className="min-w-0"><span className="block truncate text-sm font-semibold">{p.title}</span><span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-muted"><span className="block h-full origin-left rounded-full bg-primary" style={{ transform: `scaleX(${p.views / max})` }} /></span></span>
            <span className="font-mono text-sm font-semibold">{fmtNumber(p.views)}</span>
          </button></li>)}</ol>}
      </section>
      <section className="rounded-2xl border border-card-border bg-card">
        <div className="flex items-center gap-2 border-b border-border/70 px-4 py-3"><Activity className="h-4 w-4 text-primary" /><h3 className="font-display font-bold">Publication activity</h3></div>
        {!data.activity.length ? <p className="p-5 text-xs text-muted-foreground">No editorial activity recorded yet.</p>
          : <ol className="relative space-y-0 px-4 py-3">{data.activity.map((a) => <li key={a.id} className="relative grid grid-cols-[1rem_minmax(0,1fr)] gap-3 pb-3 last:pb-0">
            <span className="relative mt-1.5 flex justify-center"><span className={`h-2.5 w-2.5 rounded-full ${a.action === 'published' ? 'bg-[#ced14e] ring-2 ring-[#17302f]' : a.action === 'deleted' || a.action === 'unpublished' ? 'bg-destructive/70' : 'bg-primary/60'}`} /></span>
            <div className="min-w-0 border-b border-border/50 pb-3"><p className="text-xs"><span className="font-semibold">{ACTION_LABEL[a.action] ?? a.action}</span> · <span className="text-muted-foreground">{a.title}</span></p><p className="font-mono text-[10px] text-muted-foreground">{fmtDateTime(a.createdAt)}</p></div>
          </li>)}</ol>}
      </section>
    </div>
  </div>;
}
