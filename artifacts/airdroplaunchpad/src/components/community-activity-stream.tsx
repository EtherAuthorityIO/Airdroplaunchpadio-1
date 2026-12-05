import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useListCommunityActivities, type CommunityActivityItem } from '@workspace/api-client-react';

type PopupState = {
  seenIds: string[];
  queued: CommunityActivityItem[];
  popupTimes: number[];
};

type VisibleToast = CommunityActivityItem & { leaving?: boolean };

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

export default function CommunityActivityStream() {
  const query = useListCommunityActivities({ query: { refetchInterval: 3000 } });
  const initialState = useRef<PopupState | null>(null);
  if (initialState.current === null) initialState.current = readPopupState();
  const persisted = initialState.current;
  const [toasts, setToasts] = useState<VisibleToast[]>([]);
  const seenIds = useRef(new Set(persisted.seenIds));
  const queue = useRef(persisted.queued);
  const timers = useRef(new Map<string, number>());
  const popupTimes = useRef(persisted.popupTimes);
  const pumpTimer = useRef<number | null>(null);
  const [pumpTick, setPumpTick] = useState(0);

  const saveState = () => {
    try {
      window.sessionStorage.setItem(POPUP_STATE_KEY, JSON.stringify({
        seenIds: [...seenIds.current].slice(-200),
        queued: queue.current.slice(0, 100),
        popupTimes: popupTimes.current.slice(-3),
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
      if (toasts.length) setToasts([]);
      saveState();
      return;
    }

    const enabledEventTypes = new Set(data.enabledEventTypes);
    const allowedToasts = toasts.filter((event) => enabledEventTypes.has(event.eventType));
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
    queue.current = queue.current.filter((event) => enabledEventTypes.has(event.eventType));
    const newEvents = data.popupEvents.filter((event) => !seenIds.current.has(event.id));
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
  }, [query.data, toasts]);

  useEffect(() => {
    const data = query.data;
    if (!data?.publicEnabled) return;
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
    if (!queue.current.length || pumpTimer.current !== null) return;
    const now = Date.now();
    popupTimes.current = popupTimes.current.filter((timestamp) => now - timestamp < 60_000);
    const rateWait = popupTimes.current.length >= data.notificationsPerMinute
      ? Math.max(1, popupTimes.current[0] + 60_000 - now)
      : 0;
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
