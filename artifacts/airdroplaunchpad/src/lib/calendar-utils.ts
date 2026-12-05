export type CalendarStatusKey = 'upcoming' | 'running' | 'inactive' | 'complete';
export type ClaimStatusKey = 'live' | 'not_started' | 'closed';

export const STATUS_ORDER: CalendarStatusKey[] = ['upcoming', 'running', 'inactive', 'complete'];
export const STATUS_GROUP_TITLE: Record<CalendarStatusKey, string> = {
  upcoming: 'Upcoming Airdrop',
  running: 'Running Airdrop',
  inactive: 'Inactive Airdrop',
  complete: 'Completed Airdrop',
};
export const STATUS_LABEL: Record<CalendarStatusKey, string> = {
  upcoming: 'Upcoming',
  running: 'Running',
  inactive: 'Inactive',
  complete: 'Completed',
};
export const CLAIM_LABEL: Record<ClaimStatusKey, string> = {
  live: 'Claim Live',
  not_started: 'Claim Not Started',
  closed: 'Claim Closed',
};
/** Chip / badge tone classes per campaign status, kept within the brand palette. */
export const STATUS_TONE: Record<CalendarStatusKey, { chip: string; dot: string; badge: string }> = {
  upcoming: { chip: 'border-[#d9b56c]/60 bg-[#fbf3e1] text-[#6b4a12]', dot: 'bg-[#c48a1d]', badge: 'bg-[#fbf3e1] text-[#6b4a12] ring-[#d9b56c]/50' },
  running: { chip: 'border-primary/30 bg-primary/10 text-[#1f4f4a]', dot: 'bg-primary', badge: 'bg-primary/10 text-[#1f4f4a] ring-primary/30' },
  inactive: { chip: 'border-[#b8c4c6] bg-[#eef1f1] text-[#4b5a5d]', dot: 'bg-[#8796a0]', badge: 'bg-[#eef1f1] text-[#4b5a5d] ring-[#b8c4c6]' },
  complete: { chip: 'border-[#a9bfd0] bg-[#e9f0f5] text-[#2d4a60]', dot: 'bg-[#4d7491]', badge: 'bg-[#e9f0f5] text-[#2d4a60] ring-[#a9bfd0]' },
};
export const CLAIM_TONE: Record<ClaimStatusKey, string> = {
  live: 'bg-[#e4f3ea] text-[#1d5a37] ring-[#9ccbb0]',
  not_started: 'bg-muted text-muted-foreground ring-border',
  closed: 'bg-[#f7e9ea] text-[#7c2a33] ring-[#e0b6bb]',
};

export const pad = (n: number) => String(n).padStart(2, '0');
export const ymd = (year: number, month0: number, day: number) => `${year}-${pad(month0 + 1)}-${pad(day)}`;
export const daysInMonth = (year: number, month0: number) => new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
export const firstWeekdayMonday = (year: number, month0: number) => (new Date(Date.UTC(year, month0, 1)).getUTCDay() + 6) % 7;
export function addMonths(year: number, month0: number, n: number) {
  const total = year * 12 + month0 + n;
  return { year: Math.floor(total / 12), month: ((total % 12) + 12) % 12 };
}
export const parseYmd = (value: string) => {
  const [y, m, d] = value.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};
export const isYmd = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value)
  && !Number.isNaN(parseYmd(value)) && new Date(parseYmd(value)).toISOString().slice(0, 10) === value;
export const daySpan = (from: string, to: string) => Math.round((parseYmd(to) - parseYmd(from)) / 86_400_000) + 1;
export const todayUtc = (now: Date = new Date()) => ymd(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
export function monthsBetween(from: string, to: string) {
  const [fy, fm] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  const out: { year: number; month: number }[] = [];
  for (let t = fy * 12 + fm - 1; t <= ty * 12 + tm - 1 && out.length < 14; t += 1) out.push({ year: Math.floor(t / 12), month: t % 12 });
  return out;
}
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const dateFormatter = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric' });
const dateTimeFormatter = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
export function fmtDate(value?: string | null) {
  if (!value) return '—';
  const date = new Date(isYmd(value) ? `${value}T00:00:00Z` : value);
  return Number.isNaN(date.getTime()) ? '—' : dateFormatter.format(date);
}
export function fmtDateTime(value?: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : `${dateTimeFormatter.format(date)} UTC`;
}
export const isSafeHttps = (value?: string | null): value is string => {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && value.length <= 2048;
  } catch {
    return false;
  }
};
/** ISO date-time -> value for <input type="datetime-local"> interpreted as UTC. */
export const isoToUtcInput = (iso?: string | null) => {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 16);
};
export const utcInputToIso = (value: string) => value ? new Date(`${value}:00.000Z`).toISOString() : '';
