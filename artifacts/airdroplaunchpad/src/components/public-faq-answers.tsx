import { useMemo } from 'react';
import { ChevronDown, CircleHelp } from 'lucide-react';
import { getListPublicFaqsQueryKey, useListPublicFaqs } from '@workspace/api-client-react';

export default function PublicFaqAnswers() {
  const query = useListPublicFaqs({ query: { queryKey: getListPublicFaqsQueryKey(), staleTime: 5 * 60_000, refetchOnWindowFocus: true } });
  const items = useMemo(() => [...(query.data?.items ?? [])].filter((faq) => faq.active).sort((a, b) => a.sortOrder - b.sortOrder), [query.data?.items]);

  return <div data-testid="faq-content">
    {query.isLoading ? <div role="status" aria-label="Loading frequently asked questions" className="space-y-4" data-testid="status-faq-loading">
      {[0, 1, 2].map((group) => <div key={group} className="space-y-2 rounded-2xl border border-border bg-card p-5"><div className="skeleton h-4 w-28 rounded" /><div className="skeleton h-12 rounded-lg" /><div className="skeleton h-12 rounded-lg" /></div>)}
    </div> : query.isError ? <div role="alert" className="rounded-2xl border border-destructive/20 bg-destructive/[.04] p-5 text-sm text-destructive" data-testid="status-faq-error">
      Frequently asked questions could not be loaded. <button type="button" onClick={() => void query.refetch()} className="font-bold underline underline-offset-4" data-testid="button-retry-faq">Try again</button>
    </div> : items.length === 0 ? <div className="rounded-2xl border border-dashed border-border bg-card/60 px-6 py-12 text-center" data-testid="empty-faq">
      <CircleHelp aria-hidden="true" className="mx-auto h-7 w-7 text-primary/60" /><p className="mt-3 text-sm font-semibold">No answers have been published yet.</p><p className="mt-1 text-xs text-muted-foreground">Please check back soon.</p>
    </div> : <div className="rounded-2xl border border-card-border bg-card p-4 shadow-sm sm:p-5" data-testid="list-faq-categories">
      <div className="divide-y divide-border/70">
        {items.map((faq) => <details key={faq.id} className="group">
          <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-3 text-left text-sm font-semibold marker:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden" data-testid={`toggle-faq-${faq.id}`}>
            <span className="flex min-w-0 items-center gap-3"><span className="shrink-0 rounded-full bg-primary/[.07] px-2 py-1 font-mono text-[9px] uppercase tracking-wide text-primary">{faq.category}</span><span>{faq.question}</span></span><ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
          </summary>
          <div className="max-w-[72ch] whitespace-pre-line pb-4 pr-8 text-[13px] leading-6 text-muted-foreground" data-testid={`answer-faq-${faq.id}`}>{faq.answer}</div>
        </details>)}
      </div>
    </div>}
  </div>;
}
