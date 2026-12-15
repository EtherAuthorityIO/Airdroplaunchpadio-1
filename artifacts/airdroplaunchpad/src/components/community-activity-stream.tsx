import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useListCommunityActivities, type CommunityActivityItem, type CommunityActivityFallback } from '@workspace/api-client-react';

type PopupState = {
  seenIds: string[];
  queued: CommunityActivityItem[];
  popupTimes: number[];
  fallbackIds?: string[];
  fallbackLastAt?: number;
};

type VisibleToast = (CommunityActivityItem | CommunityActivityFallback) & { leaving?: boolean };

const POPUP_STATE_KEY = 'airdrop-launchpad:community-activity-popup-state:v1';
const EXIT_ANIMATION_MS = 180;
const MAX_VISIBLE_POPUPS = 1;

function readPopupState(): PopupState {
  try {
    const parsed = JSON.parse(window.sessionStorage.getItem(POPUP_STATE_KEY) ?? '{}') as Partial<PopupState>;
    return {
      seenIds: Array.isArray(parsed.seenIds) ? parsed.seenIds.filter((id): id is string => typeof id === 'string').slice(-200) : [],
      queued: Array.isArray(parsed.queued) ? parsed.queued.filter((event): event is CommunityActivityItem => Boolean(event && typeof event.id === 'string')) : [],
      popupTimes: Array.isArray(parsed.popupTimes) ? parsed.popupTimes.filter((value): value is number => Number.isFinite(value) && value > 0).slice(-3) : [],
      fallbackIds: Array.isArray(parsed.fallbackIds) ? parsed.fallbackIds.filter((id): id is string => typeof id === 'string').slice(-24) : [],
      fallbackLastAt: typeof parsed.fallbackLastAt === 'number' && Number.isFinite(parsed.fallbackLastAt) ? Math.min(parsed.fallbackLastAt, Date.now()) : 0,
    };
  } catch {
    return { seenIds: [], queued: [], popupTimes: [] };
  }
}

function countryFlag(code: string) {
  const normalized = code.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(normalized)) return null;
  return String.fromCodePoint(...[...normalized].map((letter) => 127397 + letter.charCodeAt(0)));
}

export default function CommunityActivityStream({
  onVisibilityChange,
  inlinePopups = false,
}: {
  onVisibilityChange?: (visible: boolean) => void;
  inlinePopups?: boolean;
} = {}) {
  const query = useListCommunityActivities({ query: { staleTime: 5_000, refetchInterval: 10_000, refetchOnWindowFocus: true, retry: 1 } });
  const initialState = useRef<PopupState | null>(null);
  if (initialState.current === null) initialState.current = readPopupState();
  const persisted = initialState.current;
  const [toasts, setToasts] = useState<VisibleToast[]>([]);
  const seenIds = useRef(new Set(persisted.seenIds));
  const queue = useRef(persisted.queued);
  const timers = useRef(new Map<string, number>());
  const popupTimes = useRef(persisted.popupTimes);
  const fallbackIds = useRef(persisted.fallbackIds ?? []);
  const fallbackLastAt = useRef(persisted.fallbackLastAt ?? 0);
  const mode = useRef<string | null>(null);
  const pumpTimer = useRef<number | null>(null);
  const [pumpTick, setPumpTick] = useState(0);

  const saveState = () => {
    try {
      window.sessionStorage.setItem(POPUP_STATE_KEY, JSON.stringify({
        seenIds: [...seenIds.current].slice(-200),
        queued: queue.current.slice(0, 100),
        popupTimes: popupTimes.current.slice(-3),
        fallbackIds: fallbackIds.current.slice(-24),
        fallbackLastAt: fallbackLastAt.current,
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
    const nextMode = data?.mode ?? 'live';

    if (!data?.publicEnabled || query.isError || query.isPaused || (mode.current !== null && mode.current !== nextMode)) {
      if (!data?.publicEnabled) for (const event of data?.popupEvents ?? []) seenIds.current.add(event.id);
      for (const timer of timers.current.values()) window.clearTimeout(timer);
      timers.current.clear();
      if (pumpTimer.current !== null) window.clearTimeout(pumpTimer.current);
      pumpTimer.current = null;
      queue.current = [];
      if (toasts.length) setToasts([]);
      mode.current = nextMode;
      saveState();
      if (!data?.publicEnabled || query.isError || query.isPaused) return;
    }
    mode.current = nextMode;
    // New Admin settings must replace, not inherit, a timer made with the
    // previous rate/spacing. Display/exit timers remain untouched.
    if (pumpTimer.current !== null) window.clearTimeout(pumpTimer.current);
    pumpTimer.current = null;

    const enabledEventTypes = new Set(data.enabledEventTypes);
    const allowedToasts = toasts.filter((event) => enabledEventTypes.has(event.eventType)
      && (nextMode === 'fallback' ? 'source' in event : !('source' in event)));
    if (allowedToasts.length !== toasts.length) {
      const allowedIds = new Set(allowedToasts.map((event) => event.id));
      for (const event of toasts) {
        if (allowedIds.has(event.id)) continue;
        const timer = timers.current.get(event.id);
        if (timer !== undefined) window.clearTimeout(timer);
        timers.current.delete(event.id);
      }
      setToasts(allowedToasts);
    }
    const canonical = new Map([...data.items, ...data.popupEvents].map((event) => [event.id, event]));
    queue.current = nextMode === 'live' ? queue.current.flatMap((event) => {
      const recorded = canonical.get(event.id);
      return recorded && enabledEventTypes.has(recorded.eventType) ? [recorded] : [];
    }) : [];
    const newEvents = nextMode === 'live' ? data.popupEvents.filter((event) => !seenIds.current.has(event.id)) : [];
    for (const event of [...newEvents].sort((left, right) => left.createdAt.localeCompare(right.createdAt))) {
      seenIds.current.add(event.id);
      if (enabledEventTypes.has(event.eventType)) queue.current.push(event);
    }
    while (seenIds.current.size > 200) {
      const oldest = seenIds.current.values().next().value;
      if (!oldest) break;
      seenIds.current.delete(oldest);
    }
    saveState();
  }, [query.data, query.isError, query.isPaused, toasts]);

  useEffect(() => {
    const data = query.data;
    if (!data?.publicEnabled || query.isError || query.isPaused) return;
    if (toasts.length > MAX_VISIBLE_POPUPS) {
      const removed = toasts.slice(MAX_VISIBLE_POPUPS);
      for (const toast of removed) {
        const timer = timers.current.get(toast.id);
        if (timer !== undefined) window.clearTimeout(timer);
        timers.current.delete(toast.id);
      }
      setToasts(toasts.slice(0, MAX_VISIBLE_POPUPS));
      return;
    }
    if (pumpTimer.current !== null) return;
    const now = Date.now();
    if ((data.mode ?? 'live') === 'fallback') {
      if (toasts.length) return;
      const candidates = (data.fallbackEvents ?? []).filter((event) => data.enabledEventTypes.includes(event.eventType));
      if (!candidates.length) return;
      const spacing = Math.max(60_000 / data.notificationsPerMinute, (data.minimumIntervalSeconds ?? 1) * 1_000, candidates.length === 1 ? 120_000 : 0);
      const wait = Math.max(0, fallbackLastAt.current + spacing - now);
      if (wait) {
        pumpTimer.current = window.setTimeout(() => { pumpTimer.current = null; setPumpTick((tick) => tick + 1); }, wait);
        return;
      }
      const last = fallbackIds.current.at(-1);
      const pool = candidates.length > 1 ? candidates.filter((event) => event.id !== last) : candidates;
      const item = pool.find((event) => !fallbackIds.current.includes(event.id))
        ?? [...pool].sort((a, b) => fallbackIds.current.indexOf(a.id) - fallbackIds.current.indexOf(b.id))[0];
      if (!item) return;
      fallbackIds.current = [...fallbackIds.current.filter((id) => id !== item.id), item.id].slice(-24);
      fallbackLastAt.current = now;
      timers.current.set(item.id, window.setTimeout(() => beginDismiss(item.id), data.popupDurationSeconds * 1_000));
      setToasts([item]);
      saveState();
      return;
    }
    if (!queue.current.length) return;
    if (data.mode) queue.current = queue.current.filter((event) => now - Date.parse(event.createdAt) < 60_000);
    if (!queue.current.length) return;
    popupTimes.current = popupTimes.current.filter((timestamp) => now - timestamp < 60_000);
    const rateWait = Math.max(popupTimes.current.length >= data.notificationsPerMinute
      ? Math.max(1, popupTimes.current[0] + 60_000 - now)
      : 0, popupTimes.current.length ? (popupTimes.current.at(-1)! + (data.minimumIntervalSeconds ?? 1) * 1_000 - now) : 0);
    const visibleCount = toasts.length;
    const capacity = Math.max(0, MAX_VISIBLE_POPUPS - visibleCount);

    if (capacity > 0 && rateWait === 0) {
      const batchSize = Math.min(capacity, queue.current.length, 1);
      const batch = queue.current.splice(0, batchSize);
      const shownAt = Date.now();
      for (const item of batch) {
        const timer = window.setTimeout(() => beginDismiss(item.id), data.popupDurationSeconds * 1_000);
        timers.current.set(item.id, timer);
        popupTimes.current.push(shownAt);
      }
      if (batch.length) {
         setToasts((items) => [...items, ...batch].slice(-MAX_VISIBLE_POPUPS));
        saveState();
        return;
      }
    }

    if (queue.current.length && capacity > 0 && rateWait > 0) {
      pumpTimer.current = window.setTimeout(() => {
        pumpTimer.current = null;
        setPumpTick((tick) => tick + 1);
      }, rateWait);
    }
  }, [query.data, query.isError, query.isPaused, toasts, pumpTick]);

  useEffect(() => {
    onVisibilityChange?.(Boolean(query.data?.publicEnabled && !query.isError && !query.isPaused && toasts.length));
  }, [onVisibilityChange, query.data?.publicEnabled, query.isError, query.isPaused, toasts]);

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
      {query.data?.publicEnabled && !query.isError && !query.isPaused && (
        <div className={`pointer-events-none ${inlinePopups
          ? 'relative z-[1] m-3 w-auto max-w-none'
          : 'fixed bottom-4 right-4 z-[100] w-[min(92vw,340px)] sm:bottom-6 sm:right-6 max-sm:static max-sm:inset-auto max-sm:m-3 max-sm:w-auto max-sm:max-w-none max-sm:z-[1]'
        } flex flex-col gap-2`} aria-live="polite" aria-relevant="additions" data-testid="community-activity-popups">
        {toasts.map((item) => {
            const flag = item.countryCode ? countryFlag(item.countryCode) : null;
            return (
            <div key={item.id} role="status" className={`${item.leaving ? 'animate-out fade-out slide-out-to-right-2' : 'rise'} pointer-events-auto flex items-center gap-2 rounded-xl border border-primary/20 bg-card/95 px-3 py-2.5 shadow-[0_16px_50px_-24px_rgba(17,52,46,.45)] backdrop-blur`} data-testid={`community-activity-popup-${item.id}`}>
              {flag && <span role="img" aria-label={item.countryName ? `Country: ${item.countryName}` : `Country code: ${item.countryCode}`} className="shrink-0 text-base leading-none">{flag}</span>}
              <div className="min-w-0 flex-1">
                <p className={`mb-0.5 text-[10px] font-bold uppercase tracking-wide ${'source' in item ? 'text-amber-700' : 'text-primary'}`}>
                  {'source' in item ? item.source === 'historical' ? 'Historical activity · not live' : 'Demo example · not real activity' : 'Recorded activity'}
                </p>
                <p className="line-clamp-3 break-words text-xs font-semibold leading-5">{item.message}</p>
                {'source' in item && item.occurredAt && <time className="text-[10px] text-muted-foreground" dateTime={item.occurredAt}>{new Date(item.occurredAt).toLocaleString()}</time>}
              </div>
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
