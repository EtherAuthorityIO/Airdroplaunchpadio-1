import { useEffect, useRef, useState } from 'react';
import { Activity, BellRing, Clock3, RefreshCw } from 'lucide-react';
import { useListCommunityActivities } from '@workspace/api-client-react';

type ActivityItem = {
  id: string;
  message: string;
  createdAt: string;
};

function formatTime(value: string) {
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(value));
}

export default function CommunityActivityStream() {
  const query = useListCommunityActivities({ query: { refetchInterval: 3_000 } });
  const [toasts, setToasts] = useState<ActivityItem[]>([]);
  const seenIds = useRef(new Set<string>());
  const timers = useRef(new Map<string, number>());

  useEffect(() => {
    if (!query.data?.publicEnabled) return;
    const newEvents = query.data.popupEvents.filter((event) => !seenIds.current.has(event.id));
    if (!newEvents.length) return;
    for (const event of newEvents) {
      seenIds.current.add(event.id);
      const timer = window.setTimeout(() => {
        setToasts((items) => items.filter((item) => item.id !== event.id));
        timers.current.delete(event.id);
      }, 5_000);
      timers.current.set(event.id, timer);
    }
    while (seenIds.current.size > 100) {
      const oldest = seenIds.current.values().next().value;
      if (!oldest) break;
      seenIds.current.delete(oldest);
    }
    setToasts((items) => [...items, ...newEvents].slice(-3));
  }, [query.data]);

  useEffect(() => () => {
    for (const timer of timers.current.values()) window.clearTimeout(timer);
    timers.current.clear();
  }, []);

  return (
    <>
      <section className="mt-6 overflow-hidden rounded-2xl border border-card-border bg-card" aria-labelledby="community-activity-heading" data-testid="section-community-activity">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 px-5 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-primary/10 text-primary"><Activity className="h-4 w-4" aria-hidden="true" /></span>
            <div><p className="font-mono text-[9px] uppercase tracking-[.16em] text-primary">Live community</p><h2 id="community-activity-heading" className="mt-1 text-sm font-bold">Latest activity</h2></div>
          </div>
          <div className="flex items-center gap-3">
            {query.data && !query.data.publicEnabled && <span className="rounded-full bg-muted px-2.5 py-1 text-[10px] text-muted-foreground">Pop-ups paused</span>}
            <button type="button" onClick={() => query.refetch()} disabled={query.isFetching} aria-label="Refresh community activity" data-testid="button-refresh-community-activity" className="grid h-8 w-8 place-items-center rounded-lg border border-border text-muted-foreground hover:bg-secondary disabled:opacity-50"><RefreshCw className={`h-3.5 w-3.5 ${query.isFetching ? 'animate-spin' : ''}`} aria-hidden="true" /></button>
          </div>
        </header>
        {query.isLoading ? <div role="status" aria-label="Loading community activity" className="space-y-3 p-5">{[1, 2, 3].map((item) => <div key={item} className="skeleton h-12 rounded-lg" />)}</div> :
          query.isError ? <div role="alert" className="p-5 text-xs text-destructive" data-testid="error-community-activity">Community activity could not load. <button type="button" onClick={() => query.refetch()} className="font-semibold underline">Retry</button></div> :
          !query.data?.items.length ? <div className="px-5 py-8 text-center text-xs text-muted-foreground" data-testid="empty-community-activity">No recorded community activity yet.</div> :
          <div className="divide-y divide-border/60" data-testid="list-community-activity">
            {query.data?.items.map((item) => <article key={item.id} className="flex items-start justify-between gap-4 px-5 py-3.5 sm:px-6" data-testid={`community-activity-${item.id}`}>
              <p className="min-w-0 text-xs leading-5 text-foreground">{item.message}</p>
              <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[9px] text-muted-foreground"><Clock3 className="h-3 w-3" aria-hidden="true" />{formatTime(item.createdAt)}</span>
            </article>)}
          </div>}
        {query.data && <footer className="border-t border-border/60 px-5 py-3 text-[10px] text-muted-foreground sm:px-6">Showing the latest {query.data.items.length} recorded activities. The feed refreshes automatically.</footer>}
      </section>
      <div className="pointer-events-none fixed bottom-4 right-4 z-[100] flex w-[min(92vw,340px)] flex-col gap-2 sm:bottom-6 sm:right-6" aria-live="polite" aria-relevant="additions" data-testid="community-activity-popups">
        {toasts.map((item) => <div key={item.id} role="status" className="pointer-events-auto flex items-start gap-3 rounded-xl border border-primary/20 bg-card/95 px-4 py-3 shadow-[0_16px_50px_-24px_rgba(17,52,46,.45)] backdrop-blur" data-testid={`community-activity-popup-${item.id}`}>
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><BellRing className="h-4 w-4" aria-hidden="true" /></span>
          <div className="min-w-0"><p className="text-xs font-semibold leading-5">{item.message}</p><p className="mt-1 font-mono text-[9px] uppercase tracking-wide text-muted-foreground">Airdrop Launchpad community</p></div>
        </div>)}
      </div>
    </>
  );
}
