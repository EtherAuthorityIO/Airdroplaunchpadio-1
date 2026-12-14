import { lazy, Suspense, useState } from 'react';
import { CalendarDays, ChevronDown } from 'lucide-react';

const AirdropCalendar = lazy(() => import('./airdrop-calendar'));

export default function DeferredAirdropCalendar({ id, defaultOpen = false }: { id: string; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return <section id={id} className="mt-10 scroll-mt-24" aria-labelledby={`${id}-title`} data-testid={`deferred-calendar-${id}`}>
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <p className="inline-flex items-center gap-2 font-mono text-[9px] uppercase tracking-[.16em] text-primary"><CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />Approved campaign windows · UTC</p>
        <h2 id={`${id}-title`} className="font-display mt-1 text-2xl font-bold">Airdrop Calendar</h2>
        <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">Start and end dates of approved campaigns, with status and claim schedules.</p>
      </div>
      <button type="button" aria-expanded={open} aria-controls={`${id}-calendar-details`} onClick={() => setOpen((value) => !value)} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border bg-card px-4 text-xs font-bold text-primary transition hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid={`button-toggle-calendar-${id}`}>
        {open ? 'Hide calendar' : 'Load calendar'}<ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
    </div>
    {open && <div id={`${id}-calendar-details`} className="mt-3" data-testid={`panel-calendar-${id}`}>
      <Suspense fallback={<div role="status" aria-label="Loading calendar" className="space-y-3"><div className="skeleton h-12 rounded-xl" /><div className="skeleton h-48 rounded-xl" /></div>}>
        <AirdropCalendar id={`${id}-content`} heading={false} active />
      </Suspense>
    </div>}
  </section>;
}
