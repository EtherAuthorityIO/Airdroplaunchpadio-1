import { lazy, Suspense, useEffect, useRef } from 'react';
import { getGetPublicPlatformAnalyticsQueryKey, useGetPublicPlatformAnalytics } from '@workspace/api-client-react';
import { Activity, ChevronDown, RotateCw } from 'lucide-react';
import type { RangeDays } from './platform-analytics';

const HomeAnalyticsContent = lazy(() => import('./home-analytics-content'));

const previewParams = { days: 1 } as const;
const previewQueryKey = getGetPublicPlatformAnalyticsQueryKey(previewParams);
const numberFormat = new Intl.NumberFormat('en-US');

function displayCount(value: number | null | undefined) {
  return typeof value === 'number' && Number.isFinite(value) ? numberFormat.format(value) : 'Unavailable';
}

export default function HomeAnalyticsSection({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const preview = useGetPublicPlatformAnalytics(previewParams, {
    query: {
      queryKey: previewQueryKey,
      staleTime: 30_000,
    },
  });

  return <section className="rounded-[1.4rem] border border-white/10 bg-[#0f2629]/80 p-4 text-[#eef3e4] shadow-[0_40px_90px_-50px_rgba(0,0,0,.8)] backdrop-blur sm:p-5" aria-labelledby="home-analytics-title" data-testid="home-analytics-on-demand">
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <p className="inline-flex items-center gap-2 font-mono text-[9px] uppercase tracking-[.18em] text-[#9fc0bb]"><Activity className="h-3.5 w-3.5 text-[#bfdcc9]" aria-hidden="true" />Platform transparency</p>
        <h2 id="home-analytics-title" className="font-display mt-2 text-xl font-bold sm:text-2xl">Platform activity, in brief</h2>
        <p className="mt-2 max-w-md text-xs leading-5 text-[#b9d0cb]">A light snapshot of today’s recorded activity, shown in UTC.</p>
      </div>
      <button type="button" aria-expanded={open} aria-controls="home-analytics-details" onClick={onToggle} className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg bg-[#bfdcc9] px-3.5 text-xs font-bold text-[#223e44] transition hover:bg-[#a9cfb7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white sm:px-4" data-testid="button-toggle-home-analytics">
        {open ? 'Hide analytics' : 'View analytics'}<ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
    </div>
    {preview.isLoading && <div role="status" aria-label="Loading platform activity preview" aria-busy="true" className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-3" data-testid="status-home-analytics-preview-loading">
      {[0, 1, 2].map((item) => <div key={item} className="skeleton h-[4.6rem] rounded-xl opacity-25" />)}
    </div>}
    {preview.isError && !preview.data && <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[.035] px-3 py-3" data-testid="status-home-analytics-preview-error">
      <p className="text-xs leading-5 text-[#c5d5d0]">Activity preview is temporarily unavailable. No figures are shown.</p>
      <button type="button" onClick={() => void preview.refetch()} disabled={preview.isFetching} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-white/15 px-3 text-xs font-semibold hover:bg-white/[.06] disabled:opacity-60" data-testid="button-retry-home-analytics-preview">
        <RotateCw className={`h-3.5 w-3.5 ${preview.isFetching ? 'animate-spin' : ''}`} aria-hidden="true" />Try again
      </button>
    </div>}
    {preview.data && <div className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-3" data-testid="home-analytics-preview">
      <div className="min-w-0 rounded-xl border border-white/10 bg-white/[.035] px-3 py-3" data-testid="preview-new-users">
        <p className="font-mono text-[9px] uppercase tracking-[.12em] text-[#9fc0bb]">New users · today UTC</p>
        <p className="mt-1 font-display text-2xl font-bold tabular-nums">{displayCount(preview.data.summary.newUsers)}</p>
      </div>
      <div className="min-w-0 rounded-xl border border-white/10 bg-white/[.035] px-3 py-3" data-testid="preview-task-completions">
        <p className="font-mono text-[9px] uppercase tracking-[.12em] text-[#9fc0bb]">Tasks completed · today UTC</p>
        <p className="mt-1 font-display text-2xl font-bold tabular-nums">{displayCount(preview.data.summary.taskCompletions)}</p>
      </div>
      <div className="min-w-0 rounded-xl border border-white/10 bg-white/[.035] px-3 py-3" data-testid="preview-running-campaigns">
        <p className="font-mono text-[9px] uppercase tracking-[.12em] text-[#9fc0bb]">Running campaigns · current</p>
        <p className="mt-1 font-display text-2xl font-bold tabular-nums">{displayCount(preview.data.campaigns.running)}</p>
      </div>
    </div>}
    {preview.isError && preview.data && <p role="status" className="mt-3 text-[11px] text-[#bfdcc9]" data-testid="text-home-analytics-preview-stale">Refresh failed; showing the last available preview.</p>}
  </section>;
}

export function HomeAnalyticsDetails({ open, days, onDaysChange }: { open: boolean; days: RangeDays; onDaysChange: (days: RangeDays) => void }) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    containerRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }, [open]);
  if (!open) return null;
  return <div ref={containerRef} id="home-analytics-details" className="mx-auto mt-6 max-w-[88rem] scroll-mt-24 px-5 sm:px-8" data-testid="panel-home-analytics">
    <Suspense fallback={<div role="status" aria-label="Loading platform analytics" className="space-y-3"><div className="skeleton h-56 rounded-xl opacity-20" /><div className="grid gap-3 sm:grid-cols-2"><div className="skeleton h-36 rounded-xl opacity-20" /><div className="skeleton h-36 rounded-xl opacity-20" /></div></div>}>
      <HomeAnalyticsContent days={days} onDaysChange={onDaysChange} />
    </Suspense>
  </div>;
}
