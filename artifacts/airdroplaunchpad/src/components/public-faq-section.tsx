import { lazy, Suspense, useState } from 'react';
import { ChevronDown, CircleHelp } from 'lucide-react';

const PublicFaqAnswers = lazy(() => import('./public-faq-answers'));

export default function PublicFaqSection() {
  const [open, setOpen] = useState(false);
  return <section id="faq" aria-labelledby="faq-title" className="mx-auto max-w-7xl scroll-mt-24 px-5 py-14 sm:px-8 sm:py-20" data-testid="section-faq">
    <div className="grid gap-8 lg:grid-cols-[.72fr_1.28fr] lg:gap-14">
      <header className="lg:sticky lg:top-28 lg:self-start">
        <p className="font-mono text-[10px] uppercase tracking-[.18em] text-primary">Straight answers</p>
        <h2 id="faq-title" className="font-display mt-3 text-3xl font-bold leading-tight sm:text-4xl">Frequently asked questions</h2>
        <p className="mt-3 max-w-md text-sm leading-6 text-muted-foreground">Helpful information about finding and following airdrop campaigns on Airdrop Launchpad.</p>
        <span className="mt-6 inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 font-mono text-[10px] text-muted-foreground"><CircleHelp className="h-4 w-4 text-primary" />Answers managed by our team</span>
      </header>
      <div className="min-w-0">
        <button
          type="button"
          aria-expanded={open}
          aria-controls="faq-answers"
          onClick={() => setOpen((value) => !value)}
          className="flex min-h-12 w-full items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 text-left text-sm font-bold shadow-sm transition hover:border-primary/40 hover:bg-primary/[.025] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          data-testid="button-toggle-faq"
        >
          <span>{open ? 'Hide answers' : 'Load frequently asked questions'}</span>
          <ChevronDown className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>
        {open && <div id="faq-answers" className="mt-4" data-testid="panel-faq-answers">
          <Suspense fallback={<div role="status" aria-label="Loading FAQ section" className="space-y-3"><div className="skeleton h-12 rounded-xl" /><div className="skeleton h-16 rounded-xl" /></div>}>
            <PublicFaqAnswers />
          </Suspense>
        </div>}
      </div>
    </div>
  </section>;
}
