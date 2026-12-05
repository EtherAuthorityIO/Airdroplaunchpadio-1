import { HttpError } from "../middlewares/errors";
import { getDiscoveryStatus } from "./discovery";

export const calendarStatuses = ["upcoming", "running", "inactive", "complete"] as const;
export type CalendarStatus = typeof calendarStatuses[number];

/** Display dates are explicitly UTC; the DB continues to store actual instants. */
export function calendarDateRange(from: string, to: string) {
  const start = new Date(`${from}T00:00:00.000Z`);
  const last = new Date(`${to}T00:00:00.000Z`);
  if (!Number.isFinite(+start) || !Number.isFinite(+last)
    || start.toISOString().slice(0, 10) !== from || last.toISOString().slice(0, 10) !== to
    || +last < +start || +last - +start > 365 * 86_400_000) {
    throw new HttpError(400, "INVALID_CALENDAR_RANGE", "Choose real UTC dates in chronological order, spanning at most 366 days.");
  }
  return { start, endExclusive: new Date(+last + 86_400_000) };
}

export function calendarStatus(input: {
  startsAt: string; endsAt: string; statusOverride: string | null; enabled: boolean; exhausted: boolean;
}, now = Date.now()): CalendarStatus {
  return getDiscoveryStatus({
    startsAt: new Date(input.startsAt), endsAt: new Date(input.endsAt),
    enabled: input.enabled, statusOverride: input.statusOverride as "inactive" | "complete" | null,
    fundingCompletedAt: input.exhausted ? new Date(now) : null,
  }, new Date(now));
}

export function secureCalendarUrl(value: string | null, label: string): string | null {
  if (value === null) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || url.username || url.password || !url.hostname || url.href.length > 2048) throw new Error();
    return url.href;
  } catch {
    throw new HttpError(400, "INVALID_CALENDAR_URL", `${label} must be a complete HTTPS URL without embedded credentials.`);
  }
}

export function safePublicCalendarUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try { return secureCalendarUrl(value, "Link"); } catch { return null; }
}
