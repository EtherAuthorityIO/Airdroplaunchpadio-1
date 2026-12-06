import { useEffect } from 'react';
import { useLocation } from 'wouter';
import { recordPlatformVisit } from '@workspace/api-client-react';

const HEARTBEAT_MS = 60_000;
const ROUTE_MIN_GAP_MS = 10_000;

// Module-level guards so StrictMode double effects and multiple mounts never send parallel
// first requests (which could mint two browser cookies).
let inFlight: Promise<void> | null = null;
let lastAttemptAt = 0;

export function __resetPlatformVisitTracker() {
  inFlight = null;
  lastAttemptAt = 0;
}

export function sendPlatformVisit(minGapMs: number): Promise<void> | null {
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return null;
  if (inFlight) return inFlight;
  const now = Date.now();
  if (lastAttemptAt && now - lastAttemptAt < minGapMs) return null;
  lastAttemptAt = now;
  inFlight = recordPlatformVisit({ credentials: 'include' })
    .then(() => undefined)
    // Tracking is best-effort: failures are silent and the next heartbeat retries.
    .catch(() => undefined)
    .finally(() => { inFlight = null; });
  return inFlight;
}

export default function PlatformVisitTracker() {
  const [location] = useLocation();

  useEffect(() => {
    if (location.split('?')[0].replace(/\/+$/, '') === '/stay-safe/preview') return;
    void sendPlatformVisit(ROUTE_MIN_GAP_MS);
  }, [location]);

  useEffect(() => {
    const timer = window.setInterval(() => { void sendPlatformVisit(HEARTBEAT_MS - 5_000); }, HEARTBEAT_MS);
    const onVisible = () => { if (document.visibilityState === 'visible') void sendPlatformVisit(HEARTBEAT_MS - 5_000); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  return null;
}
