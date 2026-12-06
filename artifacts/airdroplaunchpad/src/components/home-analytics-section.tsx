import { lazy, Suspense, useState } from 'react';
import { Activity, ChevronDown } from 'lucide-react';
import type { RangeDays } from './platform-analytics';

const HomeAnalyticsContent = lazy(() => import('./home-analytics-content'));

export default function HomeAnalyticsSection({ days, onDaysChange }: { days: RangeDays; onDaysChange: (days: RangeDays) => void }) {
  const [open, setOpen] = useState(false);
  return <section className="rounded-[1.4rem] border border-white/10 bg-[#0f2629]/80 p-4 text-[#eef3e4] shadow-[0_40px_90px_-50px_rgba(0,0,0,.8)] backdrop-blur sm:p-5" aria-labelledby="home-analytics-title" data-testid="home-analytics-on-demand">
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <p className="inline-flex items-center gap-2 font-mono text-[9px] uppercase tracking-[.18em] text-[#9fc0bb]"><Activity className="h-3.5 w-3.5 text-[#CED14E]" aria-hidden="true" />Platform transparency</p>
        <h2 id="home-analytics-title" className="font-display mt-2 text-xl font-bold sm:text-2xl">Live platform activity</h2>
        <p className="mt-2 max-w-md text-xs leading-5 text-[#b9d0cb]">Open the recorded metrics, activity trends, date ranges, and data table when you need the detail.</p>
      </div>
      <button type="button" aria-expanded={open} aria-controls="home-analytics-details" onClick={() => setOpen((value) => !value)} className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg bg-[#CED14E] px-3.5 text-xs font-bold text-[#17302f] transition hover:bg-[#d9dc7a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white sm:px-4" data-testid="button-toggle-home-analytics">
        {open ? 'Hide analytics' : 'View analytics'}<ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
    </div>
    {open && <div id="home-analytics-details" className="mt-5" data-testid="panel-home-analytics">
      <Suspense fallback={<div role="status" aria-label="Loading platform analytics" className="space-y-3"><div className="skeleton h-56 rounded-xl opacity-20" /><div className="grid gap-3 sm:grid-cols-2"><div className="skeleton h-36 rounded-xl opacity-20" /><div className="skeleton h-36 rounded-xl opacity-20" /></div></div>}>
        <HomeAnalyticsContent days={days} onDaysChange={onDaysChange} />
      </Suspense>
    </div>}
  </section>;
}
