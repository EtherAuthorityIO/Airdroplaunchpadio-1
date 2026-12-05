import { useEffect, useRef, useState } from 'react';
import { Activity, BellRing, Clock3, RefreshCw, X } from 'lucide-react';
import { useListCommunityActivities, type CommunityActivityItem } from '@workspace/api-client-react';

type PopupState = {
  seenIds: string[];
  queued: CommunityActivityItem[];
  popupTimes: number[];
  lastPopupAt: number;
};

type VisibleToast = CommunityActivityItem & { leaving?: boolean };

const POPUP_STATE_KEY = 'airdrop-launchpad:community-activity-popup-state:v1';
const EXIT_ANIMATION_MS = 180;

function readPopupState(): PopupState {
  try {
    const parsed = JSON.parse(window.sessionStorage.getItem(POPUP_STATE_KEY) ?? '{}') as Partial<PopupState>;
    return {
      seenIds: Array.isArray(parsed.seenIds) ? parsed.seenIds.filter((id): id is string => typeof id === 'string').slice(-200) : [],
      queued: Array.isArray(parsed.queued) ? parsed.queued.filter((event): event is CommunityActivityItem => Boolean(event && typeof event.id === 'string')) : [],
      popupTimes: Array.isArray(parsed.popupTimes) ? parsed.popupTimes.filter((value): value is number => Number.isFinite(value) && value > 0).slice(-3) : [],
      lastPopupAt: typeof parsed.lastPopupAt === 'number' && Number.isFinite(parsed.lastPopupAt) ? parsed.lastPopupAt : 0,
    };
  } catch {
    return { seenIds: [], queued: [], popupTimes: [], lastPopupAt: 0 };
  }
}

function formatTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Time unavailable';
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(date);
}

function countryFlag(code: string) {
  const normalized = code.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(normalized)) return null;
  return String.fromCodePoint(...[...normalized].map((letter) => 127397 + letter.charCodeAt(0)));
}

export default function CommunityActivityStream() {
  const query = useListCommunityActivities({ query: { refetchInterval: 3000 } });
  const initialState = useRef<PopupState | null>(null);
  if (initialState.current === null) initialState.current = readPopupState();
  const persisted = initialState.current;
  const [toasts, setToasts] = useState<VisibleToast[]>([]);
  const seenIds = useRef(new Set(persisted.seenIds));
  const queue = useRef(persisted.queued);
  const timers = useRef(new Map<string, number>());
  const lastPopupAt = useRef(persisted.lastPopupAt);
  const popupTimes = useRef(persisted.popupTimes);
  const pumpTimer = useRef<number | null>(null);
  const [pumpTick, setPumpTick] = useState(0);

  const saveState = () => {
    try {
      window.sessionStorage.setItem(POPUP_STATE_KEY, JSON.stringify({
        seenIds: [...seenIds.current].slice(-200),
        queued: queue.current.slice(0, 100),
        popupTimes: popupTimes.current.slice(-3),
        lastPopupAt: lastPopupAt.current,
      } satisfies PopupState));
    } catch {
      // The backend remains the source of truth when browser storage is unavailable.
    }
  };

  const beginDismiss = (id: string) => {
    setToasts((items) => items.map((item) => item.id === id ? { ...item, leaving: true } : item));
    const exitTimer = window.setTimeout(() => {
      setToasts((items) => items.filter((item) => item.id !== id));
      timers.current.delete(id);
      if (pumpTimer.current !== null) window.clearTimeout(pumpTimer.current);
      pumpTimer.current = null;
      setPumpTick((tick) => tick + 1);
    }, EXIT_ANIMATION_MS);
    timers.current.set(id, exitTimer);
  };

  useEffect(() => {
    const data = query.data;
    if (!data) return;

    if (!data.publicEnabled) {
      for (const event of data.popupEvents) seenIds.current.add(event.id);
      for (const timer of timers.current.values()) window.clearTimeout(timer);
      timers.current.clear();
      if (pumpTimer.current !== null) window.clearTimeout(pumpTimer.current);
      pumpTimer.current = null;
      queue.current = [];
      setToasts([]);
      saveState();
      return;
    }

    const newEvents = data.popupEvents.filter((event) => !seenIds.current.has(event.id));
    for (const event of [...newEvents].sort((left, right) => left.createdAt.localeCompare(right.createdAt))) {
      seenIds.current.add(event.id);
      queue.current.push(event);
    }
    while (seenIds.current.size > 200) {
      const oldest = seenIds.current.values().next().value;
      if (!oldest) break;
      seenIds.current.delete(oldest);
    }
    saveState();
  }, [query.data]);

  useEffect(() => {
    const data = query.data;
    if (!data?.publicEnabled) return;
    if (toasts.length > data.maxSimultaneousPopups) {
      const removed = toasts.slice(data.maxSimultaneousPopups);
      for (const toast of removed) {
        const timer = timers.current.get(toast.id);
        if (timer !== undefined) window.clearTimeout(timer);
        timers.current.delete(toast.id);
      }
      setToasts(toasts.slice(0, data.maxSimultaneousPopups));
      return;
    }
    if (!queue.current.length || pumpTimer.current !== null) return;
    const now = Date.now();
    popupTimes.current = popupTimes.current.filter((timestamp) => now - timestamp < 60_000);
    const rateWait = popupTimes.current.length >= data.notificationsPerMinute
      ? Math.max(1, popupTimes.current[0] + 60_000 - now)
      : 0;
    const intervalWait = lastPopupAt.current
      ? Math.max(0, lastPopupAt.current + data.minimumIntervalSeconds * 1_000 - now)
      : 0;
    const visibleCount = toasts.length;
    const capacity = Math.max(0, data.maxSimultaneousPopups - visibleCount);
    const wait = Math.max(rateWait, intervalWait);

    if (capacity > 0 && wait === 0) {
      const batchSize = Math.min(capacity, queue.current.length, 1);
      const batch = queue.current.splice(0, batchSize);
      const shownAt = Date.now();
      for (const item of batch) {
        const timer = window.setTimeout(() => beginDismiss(item.id), data.popupDurationSeconds * 1_000);
        timers.current.set(item.id, timer);
        popupTimes.current.push(shownAt);
      }
      if (batch.length) {
        lastPopupAt.current = shownAt;
        setToasts((items) => [...items, ...batch].slice(-data.maxSimultaneousPopups));
        saveState();
        if (queue.current.length) {
          pumpTimer.current = window.setTimeout(() => {
            pumpTimer.current = null;
            setPumpTick((tick) => tick + 1);
          }, Math.max(1, data.minimumIntervalSeconds * 1_000));
        }
        return;
      }
    }

    if (queue.current.length && (wait > 0 || capacity === 0)) {
      const slotWait = capacity === 0 ? Math.max(1, data.popupDurationSeconds * 1_000) : wait;
      pumpTimer.current = window.setTimeout(() => {
        pumpTimer.current = null;
        setPumpTick((tick) => tick + 1);
      }, Math.max(1, slotWait));
    }
  }, [query.data, toasts, pumpTick]);

  useEffect(() => () => {
    for (const timer of timers.current.values()) window.clearTimeout(timer);
    timers.current.clear();
    if (pumpTimer.current !== null) window.clearTimeout(pumpTimer.current);
  }, []);

  const dismiss = (id: string) => {
    const timer = timers.current.get(id);
    if (timer !== undefined) window.clearTimeout(timer);
    beginDismiss(id);
  };

  return (
    <>
      <section className="mt-6 overflow-hidden rounded-2xl border border-card-border bg-card" aria-labelledby="community-activity-heading" data-testid="section-community-activity">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 px-5 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-primary/10 text-primary"><Activity className="h-4 w-4" aria-hidden="true" /></span>
            <div>
              <p className="font-mono text-[9px] uppercase tracking-[.16em] text-primary">Live community</p>
              <h2 id="community-activity-heading" className="mt-1 text-sm font-bold">Latest activity</h2>
            </div>
          </div>
          <div className="flex items-center gap-3">
            {query.data && !query.data.publicEnabled && <span className="rounded-full bg-muted px-2.5 py-1 text-[10px] text-muted-foreground">Pop-ups paused</span>}
            <button type="button" onClick={() => query.refetch()} disabled={query.isFetching} aria-label="Refresh community activity" data-testid="button-refresh-community-activity" className="grid h-8 w-8 place-items-center rounded-lg border border-border text-muted-foreground transition-colors hover:bg-secondary disabled:opacity-50">
              <RefreshCw className={`h-3.5 w-3.5 ${query.isFetching ? 'animate-spin' : ''}`} aria-hidden="true" />
            </button>
          </div>
        </header>
        {query.isLoading ? (
          <div role="status" aria-label="Loading community activity" className="space-y-3 p-5">{[1, 2, 3].map((item) => <div key={item} className="skeleton h-12 rounded-lg" />)}</div>
        ) : query.isError ? (
          <div role="alert" className="p-5 text-xs text-destructive" data-testid="error-community-activity">Community activity could not load. <button type="button" onClick={() => query.refetch()} className="font-semibold underline">Retry</button></div>
        ) : !query.data?.items.length ? (
          <div className="px-5 py-8 text-center text-xs text-muted-foreground" data-testid="empty-community-activity">No recorded community activity yet.</div>
        ) : (
          <div className="divide-y divide-border/60" data-testid="list-community-activity">
            {query.data.items.map((item) => {
              const flag = item.countryCode ? countryFlag(item.countryCode) : null;
              return (
                <article key={item.id} className="flex items-start justify-between gap-4 px-5 py-3.5 sm:px-6" data-testid={`community-activity-${item.id}`}>
                  <div className="flex min-w-0 items-start gap-2.5">
                    {flag && <span className="mt-0.5 shrink-0 text-sm leading-5" role="img" aria-label={item.countryName ? `Country: ${item.countryName}` : `Country code: ${item.countryCode}`}>{flag}</span>}
                    <div className="min-w-0">
                      <p className="text-xs leading-5 text-foreground">{item.message}</p>
                      {item.countryName && <p className="mt-0.5 text-[10px] text-muted-foreground">{item.countryName}</p>}
                    </div>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[9px] text-muted-foreground"><Clock3 className="h-3 w-3" aria-hidden="true" />{formatTime(item.createdAt)}</span>
                </article>
              );
            })}
          </div>
        )}
        {query.data && <footer className="border-t border-border/60 px-5 py-3 text-[10px] text-muted-foreground sm:px-6">Showing the latest {query.data.items.length} recorded activities. The feed refreshes automatically.</footer>}
      </section>

      {query.data?.publicEnabled && (
        <div className="pointer-events-none fixed bottom-4 right-4 z-[100] flex w-[min(92vw,340px)] flex-col gap-2 sm:bottom-6 sm:right-6" aria-live="polite" aria-relevant="additions" data-testid="community-activity-popups">
        {toasts.map((item) => {
            const flag = item.countryCode ? countryFlag(item.countryCode) : null;
            return (
            <div key={item.id} role="status" className={`${item.leaving ? 'animate-out fade-out slide-out-to-right-2' : 'rise'} pointer-events-auto flex items-center gap-2 rounded-xl border border-primary/20 bg-card/95 px-3 py-2.5 shadow-[0_16px_50px_-24px_rgba(17,52,46,.45)] backdrop-blur`} data-testid={`community-activity-popup-${item.id}`}>
              {flag && <span role="img" aria-label={item.countryName ? `Country: ${item.countryName}` : `Country code: ${item.countryCode}`} className="shrink-0 text-base leading-none">{flag}</span>}
              <p className="min-w-0 flex-1 truncate text-xs font-semibold leading-5">{item.message}</p>
              <button type="button" onClick={() => dismiss(item.id)} aria-label="Dismiss notification" data-testid={`button-dismiss-community-popup-${item.id}`} className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
            );
          })}
        </div>
      )}
    </>
  );
}
