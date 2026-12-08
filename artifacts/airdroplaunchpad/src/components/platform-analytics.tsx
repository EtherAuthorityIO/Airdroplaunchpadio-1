import { useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetAdminPlatformAnalyticsQueryKey,
  getGetPublicPlatformAnalyticsQueryKey,
  useGetAdminPlatformAnalytics,
  useGetPublicPlatformAnalytics,
  useUpdatePlatformAnalyticsSettings,
} from '@workspace/api-client-react';
import type { AnalyticsCounts, AnalyticsPoint, GetAdminPlatformAnalyticsParams, PlatformAnalytics } from '@workspace/api-client-react';
import { Activity, CalendarRange, CheckCircle2, ChevronDown, Clock3, Info, Layers3, LoaderCircle, MousePointerClick, Power, Table2, Users } from 'lucide-react';
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import QueryErrorNotice from '@/components/query-error-notice';
import { safeErrorDetails } from '@/lib/error-feedback';
import { AdminFieldError, AdminGuidance } from '@/components/admin-guidance';

export type RangeDays = 1 | 7 | 30 | 90;
export const RANGE_OPTIONS: { days: RangeDays; label: string }[] = [
  { days: 1, label: 'Today' },
  { days: 7, label: '7 Days' },
  { days: 30, label: '30 Days' },
  { days: 90, label: '90 Days' },
];

type SeriesKey = 'visitors' | 'newUsers' | 'activeUsers' | 'taskCompletions' | 'claimActivities';
export const SERIES: { key: SeriesKey; label: string; color: string }[] = [
  { key: 'visitors', label: 'Visitors', color: '#61A9BD' },
  { key: 'newUsers', label: 'New users', color: '#CED14E' },
  { key: 'activeUsers', label: 'Active users', color: '#44986D' },
  { key: 'taskCompletions', label: 'Tasks completed', color: '#DD83C9' },
  { key: 'claimActivities', label: 'Claim attempts', color: '#E98E2E' },
];

const nf = new Intl.NumberFormat('en-US');
export const count = (value: number | undefined | null) => (value === null ? 'Not measured' : typeof value === 'number' ? nf.format(value) : '—');

const VISITOR_KEYS = ['visitors', 'newVisitors', 'returningVisitors'] as const;

/** A bucket has visitor coverage when any part of it is on/after the tracking start UTC day. */
export function visitorMeasured(date: string, interval: PlatformAnalytics['interval'], trackingStartedAt: string) {
  const start = trackingStartedAt.slice(0, 10);
  if (interval === 'day') return date >= start;
  if (interval === 'week') return dayTs(date) + 6 * 86400000 >= dayTs(start);
  return date.slice(0, 7) >= start.slice(0, 7);
}

export function pointVisitorsMeasured(point: AnalyticsPoint, data: PlatformAnalytics) {
  return point.trafficMeasured ?? visitorMeasured(point.date, data.interval, data.trackingStartedAt);
}

export function visitorCoverage(data: PlatformAnalytics): 'none' | 'partial' | 'full' {
  if (data.trafficCoverage) return data.trafficCoverage;
  const start = data.trackingStartedAt.slice(0, 10);
  if (data.to.slice(0, 10) < start) return 'none';
  if (data.from.slice(0, 10) < start) return 'partial';
  return 'full';
}

export function formatUtc(value: string | undefined) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return `${new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(date)} UTC`;
}

export function formatDay(value: string | number, withYear = false) {
  const ts = typeof value === 'number' ? value : dayTs(value);
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}) }).format(new Date(ts));
}

export function dayTs(date: string) {
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1);
}

export function currentUtcDay() {
  return new Date().toISOString().slice(0, 10);
}

export function latestPoint(data: PlatformAnalytics | undefined) {
  return data?.points.length ? data.points[data.points.length - 1] : undefined;
}

const bucketWord = (interval: PlatformAnalytics['interval']) => (interval === 'week' ? 'week' : interval === 'month' ? 'month' : 'day');

/* ------------------------------------------------------------------ */
/* Chart                                                               */
/* ------------------------------------------------------------------ */

type Tone = 'dark' | 'light';

function ChartTooltip({ active, payload, label, interval }: { active?: boolean; payload?: { dataKey: string; value: number; color: string; name: string }[]; label?: number; interval: PlatformAnalytics['interval'] }) {
  if (!active || !payload?.length || typeof label !== 'number') return null;
  return <div className="min-w-[11rem] rounded-lg border border-[#2c4b50] bg-[#0f2629]/95 p-3 text-[#eef3e4] shadow-xl backdrop-blur">
    <p className="font-mono text-[10px] uppercase tracking-[.12em] text-[#9fc0bb]">{interval === 'day' ? '' : `${bucketWord(interval)} of `}{formatDay(label, true)} · UTC</p>
    <ul className="mt-2 space-y-1">
      {payload.map((item) => <li key={item.dataKey} className="flex items-center justify-between gap-4 text-xs"><span className="inline-flex items-center gap-2"><span className="h-2 w-2 rounded-full" style={{ background: item.color }} />{item.name}</span><span className="font-mono font-semibold">{count(item.value)}</span></li>)}
    </ul>
  </div>;
}

export function AnalyticsChart({ data, tone = 'dark', height = 260, enabled }: { data: PlatformAnalytics; tone?: Tone; height?: number; enabled: Record<SeriesKey, boolean> }) {
  const rows = useMemo(() => data.points.map((point) => {
    const measured = pointVisitorsMeasured(point, data);
    const row: Record<string, number | null> = { ts: dayTs(point.date), ...point.counts };
    if (!measured) for (const key of VISITOR_KEYS) row[key] = null;
    return row;
  }), [data]);
  const axis = tone === 'dark' ? '#8fb1ad' : '#5c6e70';
  const grid = tone === 'dark' ? 'rgba(206,225,214,.09)' : 'rgba(31,46,49,.08)';
  const sparse = rows.length < 10;
  const visible = SERIES.filter((series) => enabled[series.key]);
  return <div style={{ height }} className="w-full" data-testid="chart-platform-activity">
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
        <defs>
          <linearGradient id={`fill-visitors-${tone}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#61A9BD" stopOpacity={0.38} />
            <stop offset="100%" stopColor="#61A9BD" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke={grid} vertical={false} />
        <XAxis dataKey="ts" type="number" scale="time" domain={['dataMin', 'dataMax']} tickFormatter={(value: number) => formatDay(value)} stroke={axis} tick={{ fontSize: 10, fontFamily: 'JetBrains Mono' }} tickLine={false} axisLine={false} minTickGap={24} padding={rows.length === 1 ? { left: 40, right: 40 } : { left: 4, right: 4 }} />
        <YAxis type="number" domain={[0, (max: number) => Math.max(max, 4)]} allowDecimals={false} stroke={axis} tick={{ fontSize: 10, fontFamily: 'JetBrains Mono' }} tickLine={false} axisLine={false} width={44} tickFormatter={(value: number) => count(value)} />
        <Tooltip content={<ChartTooltip interval={data.interval} />} cursor={{ stroke: tone === 'dark' ? 'rgba(206,209,78,.45)' : 'rgba(54,112,105,.35)', strokeDasharray: '3 3' }} />
        {visible.map((series) => series.key === 'visitors'
          ? <Area key={series.key} type="linear" dataKey={series.key} name={series.label} stroke={series.color} strokeWidth={2.2} fill={`url(#fill-visitors-${tone})`} dot={sparse ? { r: 3, strokeWidth: 0, fill: series.color } : false} activeDot={{ r: 4 }} connectNulls={false} isAnimationActive={false} />
          : <Line key={series.key} type="linear" dataKey={series.key} name={series.label} stroke={series.color} strokeWidth={1.9} dot={sparse ? { r: 3, strokeWidth: 0, fill: series.color } : false} activeDot={{ r: 4 }} isAnimationActive={false} />)}
      </ComposedChart>
    </ResponsiveContainer>
  </div>;
}

export function SeriesToggles({ enabled, onToggle, tone = 'dark' }: { enabled: Record<SeriesKey, boolean>; onToggle: (key: SeriesKey) => void; tone?: Tone }) {
  return <div className="flex flex-wrap gap-1.5" role="group" aria-label="Chart series">
    {SERIES.map((series) => <button key={series.key} type="button" aria-pressed={enabled[series.key]} onClick={() => onToggle(series.key)} className={`chip-press inline-flex min-h-8 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${enabled[series.key]
      ? tone === 'dark' ? 'border-white/20 bg-white/10 text-[#eef3e4]' : 'border-primary/25 bg-primary/10 text-foreground'
      : tone === 'dark' ? 'border-white/10 text-[#8fb1ad] line-through decoration-white/30' : 'border-border text-muted-foreground line-through'}`} data-testid={`toggle-series-${series.key}`}>
      <span className="h-2 w-2 rounded-full" style={{ background: series.color, opacity: enabled[series.key] ? 1 : 0.35 }} />{series.label}
    </button>)}
  </div>;
}

export function useSeriesState() {
  const [enabled, setEnabled] = useState<Record<SeriesKey, boolean>>({ visitors: true, newUsers: true, activeUsers: true, taskCompletions: true, claimActivities: true });
  const toggle = (key: SeriesKey) => setEnabled((current) => {
    const next = { ...current, [key]: !current[key] };
    return Object.values(next).some(Boolean) ? next : current;
  });
  return { enabled, toggle };
}

export function AnalyticsTable({ data, tone = 'light' }: { data: PlatformAnalytics; tone?: Tone }) {
  const head = tone === 'dark' ? 'text-[#9fc0bb]' : 'text-muted-foreground';
  const rows = [...data.points].reverse();
  return <details className={`group rounded-xl border transition-colors ${tone === 'dark' ? 'border-white/10 bg-white/[.03] hover:border-white/20' : 'border-border bg-card hover:border-primary/30'}`} data-testid="details-analytics-table">
    <summary className={`flex min-h-10 cursor-pointer list-none items-center gap-2 rounded-xl px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${tone === 'dark' ? 'text-[#d7e6df]' : ''}`} data-testid="toggle-analytics-table">
      <Table2 className="h-3.5 w-3.5" aria-hidden="true" />Data table · {data.points.length} {bucketWord(data.interval)}{data.points.length === 1 ? '' : 's'} (UTC)
      <span className={`ml-auto font-mono text-[10px] ${head} group-open:hidden`}>Show</span><span className={`ml-auto hidden font-mono text-[10px] ${head} group-open:inline`}>Hide</span><ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" aria-hidden="true" />
    </summary>
    <div className="max-h-72 overflow-auto px-3 pb-3">
      <table className="w-full min-w-[36rem] text-left text-xs" data-testid="table-analytics-points">
        <caption className="sr-only">Platform activity per {bucketWord(data.interval)} in UTC, from {data.from} to {data.to}</caption>
        <thead><tr className={`${head} font-mono text-[10px] uppercase tracking-[.08em]`}><th scope="col" className="py-2 pr-3 font-medium">{bucketWord(data.interval)} starting</th>{SERIES.map((s) => <th key={s.key} scope="col" className="py-2 pr-3 text-right font-medium">{s.label}</th>)}<th scope="col" className="py-2 text-right font-medium">Verified claims</th></tr></thead>
        <tbody className="font-mono">
          {rows.map((point) => <tr key={point.date} className={`border-t ${tone === 'dark' ? 'border-white/5' : 'border-border/60'}`} data-testid={`row-analytics-${point.date}`}>
            <th scope="row" className="py-1.5 pr-3 font-medium">{point.date}{point.trafficPartial && pointVisitorsMeasured(point, data) && <span className="ml-1.5 rounded bg-[#E98E2E]/15 px-1 text-[9px] text-[#b86a1b]" title="Visitor tracking covered only part of this period" data-testid={`badge-partial-${point.date}`}>partial</span>}</th>
            {SERIES.map((s) => <td key={s.key} className="py-1.5 pr-3 text-right">{count(s.key === 'visitors' && !pointVisitorsMeasured(point, data) ? null : point.counts[s.key])}</td>)}
            <td className="py-1.5 text-right">{count(point.counts.verifiedClaims)}</td>
          </tr>)}
        </tbody>
      </table>
    </div>
  </details>;
}

/* ------------------------------------------------------------------ */
/* Metric clusters                                                     */
/* ------------------------------------------------------------------ */

type MetricHistory = { period: string; value: number | null; partial?: boolean };
type Metric = {
  id: string;
  label: string;
  value: number | undefined | null;
  hint: string;
  explanation: string;
  source: string;
  history?: MetricHistory[];
  breakdown?: { label: string; value: number | null }[];
  displayTestId?: string;
  compact?: boolean;
};

function metricHistory(data: PlatformAnalytics, key: keyof AnalyticsCounts): MetricHistory[] {
  return data.points.map((point) => ({
    period: `${data.interval === 'day' ? '' : `${bucketWord(data.interval)} starting `}${formatDay(point.date, true)} UTC`,
    value: key === 'visitors' && !pointVisitorsMeasured(point, data) ? null : point.counts[key],
    partial: key === 'visitors' && Boolean(point.trafficPartial && pointVisitorsMeasured(point, data)),
  }));
}

function MetricDisclosure({ metric, tone }: { metric: Metric; tone: Tone }) {
  const text = tone === 'dark' ? 'text-[#b9d0cb]' : 'text-muted-foreground';
  const subtle = tone === 'dark' ? 'text-[#86a6a1]' : 'text-muted-foreground';
  const panel = tone === 'dark' ? 'border-white/10 bg-black/15' : 'border-border/70 bg-background/70';
  return <details className={`group/metric min-w-0 rounded-lg border transition-colors ${tone === 'dark' ? 'border-white/10 bg-white/[.025] hover:border-white/20' : 'border-border/70 bg-background/45 hover:border-primary/30'}`} data-testid={`details-metric-${metric.id}`}>
    <summary className={`flex ${metric.compact ? 'min-h-[4.75rem]' : 'min-h-[5.25rem]'} cursor-pointer list-none items-start justify-between gap-2 rounded-lg p-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${tone === 'dark' ? 'hover:bg-white/[.04]' : 'hover:bg-secondary/50'}`} data-testid={`toggle-metric-${metric.id}`}>
      <span className="min-w-0">
        <span className={`block text-[11px] font-semibold ${text}`}>{metric.label}</span>
        <span className="font-display mt-0.5 block text-2xl font-bold tabular-nums tracking-tight" data-testid={metric.displayTestId ?? `metric-${metric.id}`}>{count(metric.value)}</span>
        {metric.hint && <span className={`block text-[10px] leading-4 ${subtle}`}>{metric.hint}</span>}
      </span>
      <ChevronDown className={`mt-0.5 h-3.5 w-3.5 shrink-0 transition-transform ${tone === 'dark' ? 'text-[#9fc0bb]' : 'text-muted-foreground'} group-open/metric:rotate-180`} aria-hidden="true" />
    </summary>
    <div className={`space-y-3 border-t p-3 text-[11px] leading-5 ${panel}`} data-testid={`details-content-${metric.id}`}>
      <p className={text}>{metric.explanation}</p>
      <p className={subtle}><span className="font-semibold">Data source:</span> {metric.source}</p>
      {metric.breakdown && <dl className="grid grid-cols-2 gap-2" data-testid={`breakdown-${metric.id}`}>
        {metric.breakdown.map((item) => <div key={item.label} className="rounded-md border border-current/10 px-2 py-1.5">
          <dt className={subtle}>{item.label}</dt><dd className="font-mono font-bold">{count(item.value)}</dd>
        </div>)}
      </dl>}
      {metric.history && <div>
        <p className={`mb-1 font-semibold ${text}`}>Period history (UTC)</p>
        <ul className="max-h-36 space-y-1 overflow-y-auto" data-testid={`history-${metric.id}`}>
          {metric.history.slice().reverse().map((item) => <li key={item.period} className="flex items-center justify-between gap-3">
            <span className={subtle}>{item.period}{item.partial ? ' · partial coverage' : ''}</span>
            <span className="font-mono font-semibold">{count(item.value)}</span>
          </li>)}
        </ul>
      </div>}
    </div>
  </details>;
}

const CLUSTER_EXPLANATIONS: Record<string, string> = {
  Visitors: 'Traffic measures first-party browser identifiers during the collection window. These are not verified people; periods before tracking started or during a pause are unknown, not zero.',
  'User activity': 'Member metrics are calculated from stored account activity and registration records for the selected period. Unique activity is counted once per account within that period.',
  'Airdrop campaigns': 'Campaign counts describe the current public inventory by status. They are not historical snapshots and do not change when the date range changes.',
  'Tasks and claims': 'Task completion and claim activity come from stored platform records. Claim activities are attempts, not payments; verified claims are separately confirmed on-chain.',
};

function Cluster({ icon, title, kicker, metrics, tone, delay }: { icon: ReactNode; title: string; kicker: string; metrics: Metric[]; tone: Tone; delay: number }) {
  const heading = tone === 'dark' ? 'text-[#9fc0bb]' : 'text-primary';
  const iconTone = tone === 'dark' ? 'bg-[#CED14E]/15 text-[#e3e58a]' : 'bg-primary/10 text-primary';
  return <section className={`metric-cluster rise rounded-2xl border p-4 sm:p-5 ${tone === 'dark' ? 'border-white/10 bg-white/[.04] text-[#eef3e4]' : 'border-card-border bg-card'}`} style={{ animationDelay: `${delay}ms` }} data-testid={`cluster-${title.toLowerCase().replace(/[^a-z]+/g, '-')}`}>
    <details className="group/cluster">
      <summary className="flex min-h-11 cursor-pointer list-none items-start justify-between gap-3 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid={`toggle-cluster-${title.toLowerCase().replace(/[^a-z]+/g, '-')}`}>
        <span><span className={`block font-mono text-[9px] uppercase tracking-[.16em] ${heading}`}>{kicker}</span><span className="font-display mt-1 block text-base font-bold">{title}</span></span>
        <span className="flex items-center gap-2"><span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${iconTone}`}>{icon}</span><ChevronDown className={`h-3.5 w-3.5 transition-transform ${tone === 'dark' ? 'text-[#9fc0bb]' : 'text-muted-foreground'} group-open/cluster:rotate-180`} aria-hidden="true" /></span>
      </summary>
      <div className={`mb-3 mt-2 rounded-lg border px-3 py-2 text-[11px] leading-5 ${tone === 'dark' ? 'border-white/10 bg-black/15 text-[#b9d0cb]' : 'border-border/70 bg-background/70 text-muted-foreground'}`} data-testid={`details-cluster-${title.toLowerCase().replace(/[^a-z]+/g, '-')}`}>{CLUSTER_EXPLANATIONS[title]}</div>
    </details>
    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
      {metrics.map((metric) => <MetricDisclosure key={metric.id} metric={metric} tone={tone} />)}
    </div>
  </section>;
}

export function MetricClusters({ data, periodLabel, tone = 'light' }: { data: PlatformAnalytics; periodLabel: string; tone?: Tone }) {
  const last = latestPoint(data);
  const lastCounts: Partial<AnalyticsCounts> = last?.counts ?? {};
  const today = currentUtcDay();
  const word = bucketWord(data.interval);
  const lastHint = last ? (data.interval === 'day' ? (last.date === today ? `Today, ${formatDay(last.date)} UTC` : `Latest day, ${formatDay(last.date)} UTC`) : `Latest ${word}, from ${formatDay(last.date)}`) : 'No data point yet';
  const latestLabel = data.interval === 'day' ? 'Daily' : data.interval === 'week' ? 'Weekly' : 'Monthly';
  const coverage = visitorCoverage(data);
  const lastVisitorsMeasured = last ? pointVisitorsMeasured(last, data) : false;
  const periodVisitor = (value: number) => (coverage === 'none' ? null : value);
  const visitorPeriodHint = coverage === 'partial' ? `${periodLabel} · coverage since ${formatDay(data.trackingStartedAt, true)}` : periodLabel;
  const source = 'Backend-recorded platform analytics; values are calculated from the selected UTC reporting window unless identified as all-time or current inventory.';
  const withHistory = (metric: Omit<Metric, 'history' | 'source'>, key: keyof AnalyticsCounts): Metric => ({
    ...metric,
    source,
    history: metricHistory(data, key),
  });
  const staticMetric = (metric: Omit<Metric, 'source'>): Metric => ({ ...metric, source });
  return <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="metric-clusters">
    <Cluster tone={tone} delay={0} icon={<MousePointerClick className="h-4 w-4" />} kicker="A · Traffic" title="Visitors" metrics={[
      withHistory({ id: 'daily-visitors', label: `${latestLabel} Visitors`, value: lastVisitorsMeasured ? lastCounts.visitors : null, hint: lastHint, explanation: 'Visitors count unique first-party browser IDs in each bucket. Not measured means collection was not available; it does not mean zero.' }, 'visitors'),
      withHistory({ id: 'new-visitors', label: 'New visitors (period)', value: periodVisitor(data.summary.newVisitors), hint: visitorPeriodHint, explanation: 'New visitor count for the selected period, using first-party browser identifiers. Tracking coverage is shown separately.' }, 'newVisitors'),
      withHistory({ id: 'returning-visitors', label: 'Returning visitors (period)', value: periodVisitor(data.summary.returningVisitors), hint: visitorPeriodHint, explanation: 'Returning browser identifiers recorded in the selected period. The count describes browser IDs, not verified individuals.' }, 'returningVisitors'),
      staticMetric({ id: 'total-visitors', label: 'Total visitors', value: data.totals.visitors, hint: `All time since ${formatDay(data.trackingStartedAt, true)}`, explanation: 'Cumulative visitors recorded since tracking began. Older periods and pauses are not reconstructed.', history: metricHistory(data, 'visitors') }),
    ]} />
    <Cluster tone={tone} delay={70} icon={<Users className="h-4 w-4" />} kicker="B · Members" title="User activity" metrics={[
      withHistory({ id: 'new-users', label: 'New Registered Users (period)', value: data.summary.newUsers, hint: periodLabel, explanation: 'New account registrations recorded during the selected period.' }, 'newUsers'),
      withHistory({ id: 'active-users', label: 'Active users (period, unique)', value: data.summary.activeUsers, hint: `Unique, ${periodLabel.toLowerCase()}`, explanation: 'Distinct registered accounts with qualifying recorded activity during the selected period.' }, 'activeUsers'),
      withHistory({ id: 'daily-user-activity', label: `${latestLabel} User Activity`, value: lastCounts.userActivity, hint: lastHint, explanation: 'Recorded user-activity events in the latest bucket shown.' }, 'userActivity'),
      staticMetric({ id: 'registered-users', label: 'Registered users', value: data.totals.registeredUsers, hint: 'All time', explanation: 'Cumulative registered account count. The timeline below shows registrations in the selected range, not a historical snapshot of total accounts.', history: metricHistory(data, 'newUsers') }),
    ]} />
    <Cluster tone={tone} delay={140} icon={<Layers3 className="h-4 w-4" />} kicker="C · Current inventory, not filtered by period" title="Airdrop campaigns" metrics={[
      staticMetric({ id: 'campaigns-total', label: 'Total listed', value: data.campaigns.total, hint: 'Current public listings', explanation: 'Current publicly listed campaigns. This is inventory, not a date-filtered event count.', breakdown: [{ label: 'Upcoming', value: data.campaigns.upcoming }, { label: 'Running', value: data.campaigns.running }, { label: 'Inactive', value: data.campaigns.inactive }, { label: 'Completed', value: data.campaigns.completed }] }),
      staticMetric({ id: 'campaigns-upcoming', label: 'Upcoming', value: data.campaigns.upcoming, hint: 'Current', explanation: 'Current campaign inventory whose configured status is upcoming.', breakdown: [{ label: 'Total listings', value: data.campaigns.total }, { label: 'Running', value: data.campaigns.running }, { label: 'Inactive', value: data.campaigns.inactive }, { label: 'Completed', value: data.campaigns.completed }] }),
      staticMetric({ id: 'campaigns-running', label: 'Running', value: data.campaigns.running, hint: 'Current', explanation: 'Current campaign inventory whose configured status is running.', breakdown: [{ label: 'Total listings', value: data.campaigns.total }, { label: 'Upcoming', value: data.campaigns.upcoming }, { label: 'Inactive', value: data.campaigns.inactive }, { label: 'Completed', value: data.campaigns.completed }] }),
      staticMetric({ id: 'campaigns-completed', label: 'Completed', value: data.campaigns.completed, hint: `Current · ${count(data.campaigns.inactive)} inactive`, explanation: 'Current completed campaign inventory. Inactive campaigns remain a separate status.', breakdown: [{ label: 'Total listings', value: data.campaigns.total }, { label: 'Upcoming', value: data.campaigns.upcoming }, { label: 'Running', value: data.campaigns.running }, { label: 'Inactive', value: data.campaigns.inactive }] }),
    ]} />
    <Cluster tone={tone} delay={210} icon={<CheckCircle2 className="h-4 w-4" />} kicker="D · Participation" title="Tasks and claims" metrics={[
      staticMetric({ id: 'total-tasks', label: 'Total Tasks Completed', value: data.totals.taskCompletions, hint: `All time · ${count(data.summary.taskCompletions)} in ${periodLabel.toLowerCase()}`, explanation: 'Cumulative task completions from stored platform records. This value is independent of the selected period.', history: metricHistory(data, 'taskCompletions') }),
      withHistory({ id: 'daily-tasks', label: `${latestLabel} Tasks Completed`, value: lastCounts.taskCompletions, hint: lastHint, explanation: 'Task completions recorded in each bucket of the selected reporting range.' }, 'taskCompletions'),
      staticMetric({ id: 'total-claims', label: 'Total Claim Activities (attempts)', value: data.totals.claimActivities, hint: `All time · ${count(data.totals.verifiedClaims)} verified on-chain`, explanation: 'Cumulative claim attempts recorded by members. An attempt is not necessarily a completed token payment; only independently verified on-chain claims appear in the separate verified count.', history: metricHistory(data, 'claimActivities'), breakdown: [{ label: 'Claim attempts (period)', value: data.summary.claimActivities }, { label: 'Verified claims (all time)', value: data.totals.verifiedClaims }] }),
      withHistory({ id: 'daily-claims', label: `${latestLabel} Claim Activities`, value: lastCounts.claimActivities, hint: `${lastHint} · attempts, not payments`, explanation: 'Claim attempts recorded in each bucket. These counts do not imply that a transaction succeeded.' }, 'claimActivities'),
      staticMetric({ id: 'claim-live', label: 'Claim Live Campaigns', value: data.campaigns.claimLive, hint: 'Current inventory', explanation: 'Current campaigns with claim availability in the live public inventory. This is not filtered by the selected reporting dates.', breakdown: [{ label: 'Total listings', value: data.campaigns.total }, { label: 'Upcoming', value: data.campaigns.upcoming }, { label: 'Running', value: data.campaigns.running }] }),
      staticMetric({ id: 'verified-claims', label: 'Verified claims', value: data.totals.verifiedClaims, hint: 'All time, confirmed on-chain', explanation: 'Claims confirmed from blockchain evidence. This is separate from claim attempts.', history: metricHistory(data, 'verifiedClaims') }),
    ]} />
  </div>;
}

export function Methodology({ data, tone = 'light' }: { data: PlatformAnalytics; tone?: Tone }) {
  const text = tone === 'dark' ? 'text-[#8fb1ad]' : 'text-muted-foreground';
  const border = tone === 'dark' ? 'border-white/10 bg-white/[.025]' : 'border-border bg-card';
  return <details className={`group/methodology rounded-xl border ${border}`} data-testid="details-analytics-methodology">
    <summary className={`flex min-h-10 cursor-pointer list-none items-center gap-2 rounded-xl px-3 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${tone === 'dark' ? 'text-[#d7e6df]' : 'text-foreground'}`} data-testid="toggle-analytics-methodology">
      <Info className={`h-3.5 w-3.5 ${tone === 'dark' ? 'text-[#9fc0bb]' : 'text-primary'}`} aria-hidden="true" />
      How these numbers are tracked
      <span className={`ml-auto font-mono text-[10px] ${text} group-open/methodology:hidden`}>Details</span>
      <span className={`ml-auto hidden font-mono text-[10px] ${text} group-open/methodology:inline`}>Hide</span>
      <ChevronDown className={`h-3.5 w-3.5 transition-transform ${text} group-open/methodology:rotate-180`} aria-hidden="true" />
    </summary>
    <div className={`space-y-2 border-t px-3 py-3 text-[11px] leading-5 ${tone === 'dark' ? 'border-white/10' : 'border-border/70'}`} data-testid="text-analytics-methodology">
      <p className={text}>
        Visitor tracking began {formatUtc(data.trackingStartedAt)}; there is no traffic history before that date, so earlier visitor values are shown as not measured rather than zero. Any period when tracking was paused is a gap of unknown traffic. Registrations, tasks and claim attempts come from stored records and are measured for the full range. Visitors are first-party browser IDs (a server cookie), not verified humans. Do-Not-Track and Global Privacy Control are respected and no IP addresses or fingerprints are stored. Claim attempts are records created by members, not payments; verified claims are separately confirmed on-chain. Campaign counts describe the current public inventory and do not change with the period filter. All dates are UTC.
        {visitorCoverage(data) === 'partial' && <strong className="ml-1 font-semibold text-foreground" data-testid="text-visitor-partial-coverage">This range starts before tracking: visitor figures cover only the times tracking was running (since {formatDay(data.trackingStartedAt, true)}, excluding pauses).</strong>}
        {data.points.some((point) => point.trafficPartial) && <strong className="ml-1 font-semibold text-foreground" data-testid="text-visitor-partial-points">Periods marked partial had visitor tracking for only part of the {bucketWord(data.interval)}.</strong>}
        {visitorCoverage(data) === 'none' && <strong className="ml-1 font-semibold text-foreground" data-testid="text-visitor-not-measured">Visitors were not measured in this range.</strong>}
        {!data.trackingEnabled && <strong className="ml-1 font-semibold text-foreground">Visitor tracking is currently paused by an Admin.</strong>}
      </p>
      {data.definitions.length > 0 && <ul className={`list-disc space-y-0.5 pl-4 ${text}`}>{data.definitions.map((item) => <li key={item}>{item}</li>)}</ul>}
    </div>
  </details>;
}

function LoadingBlock({ tone, height }: { tone: Tone; height: number }) {
  return <div role="status" aria-label="Loading analytics" className="space-y-3" data-testid="status-analytics-loading">
    <div className={`skeleton rounded-xl ${tone === 'dark' ? 'opacity-20' : ''}`} style={{ height }} />
    <div className="grid grid-cols-3 gap-2"><div className={`skeleton h-12 rounded-lg ${tone === 'dark' ? 'opacity-20' : ''}`} /><div className={`skeleton h-12 rounded-lg ${tone === 'dark' ? 'opacity-20' : ''}`} /><div className={`skeleton h-12 rounded-lg ${tone === 'dark' ? 'opacity-20' : ''}`} /></div>
  </div>;
}

function isAllZero(data: PlatformAnalytics) {
  return data.points.every((point) => SERIES.every((series) => point.counts[series.key] === 0));
}

/* ------------------------------------------------------------------ */
/* Public hero                                                         */
/* ------------------------------------------------------------------ */

export function usePublicPlatformAnalytics(days: RangeDays) {
  const params = { days };
  return useGetPublicPlatformAnalytics(params, {
    query: { queryKey: getGetPublicPlatformAnalyticsQueryKey(params), staleTime: 60_000, refetchInterval: 30_000, meta: { suppressGlobalError: true } },
  });
}

export function RangeTabs({ days, onChange, tone = 'dark' }: { days: RangeDays; onChange: (days: RangeDays) => void; tone?: Tone }) {
  return <div role="group" aria-label="Analytics period" className={`relative inline-flex rounded-xl border p-1 ${tone === 'dark' ? 'border-white/10 bg-black/20' : 'border-border bg-muted/60'}`}>
    {RANGE_OPTIONS.map((option) => <button key={option.days} type="button" aria-pressed={days === option.days} onClick={() => onChange(option.days)} className={`chip-press relative min-h-8 rounded-lg px-2.5 text-[11px] font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-3 ${days === option.days
      ? tone === 'dark' ? 'bg-[#CED14E] text-[#17302f]' : 'bg-primary text-primary-foreground'
      : tone === 'dark' ? 'text-[#b9d0cb] hover:text-white' : 'text-muted-foreground hover:text-foreground'}`} data-testid={`button-range-${option.days}`}>{option.label}</button>)}
  </div>;
}

export function HeroAnalyticsCard({ days, onDaysChange }: { days: RangeDays; onDaysChange: (days: RangeDays) => void }) {
  const query = usePublicPlatformAnalytics(days);
  const { enabled, toggle } = useSeriesState();
  const data = query.data;
  const last = latestPoint(data);
  const label = RANGE_OPTIONS.find((option) => option.days === days)?.label ?? '';
  const periodLabel = days === 1 ? 'Today (UTC)' : `Last ${label.toLowerCase()}`;
  const kpis = data ? [
    { id: 'hero-visitors', label: days === 1 ? 'Daily Visitors (today)' : 'Unique visitors', value: visitorCoverage(data) === 'none' ? null : data.summary.visitors, color: '#61A9BD', key: 'visitors' as const, explanation: 'Unique first-party browser identifiers during this range. They are not verified people; periods without coverage are unknown rather than zero.' },
    { id: 'hero-new-users', label: 'New users', value: data.summary.newUsers, color: '#CED14E', key: 'newUsers' as const, explanation: 'New account registrations recorded in the selected date range.' },
    { id: 'hero-active-users', label: 'Active users (period, unique)', value: data.summary.activeUsers, color: '#44986D', key: 'activeUsers' as const, explanation: 'Distinct registered accounts with qualifying recorded activity in the selected period.' },
    { id: 'hero-tasks', label: 'Tasks completed', value: data.summary.taskCompletions, color: '#DD83C9', key: 'taskCompletions' as const, explanation: 'Task completions recorded by the platform in each UTC bucket.' },
    { id: 'hero-claims', label: 'Claim activities', value: data.summary.claimActivities, color: '#E98E2E', key: 'claimActivities' as const, explanation: 'Claim attempts recorded by the platform. Attempts are not payments or proof of success.' },
  ] : [];

  return <div className="hero-console relative overflow-hidden rounded-[1.4rem] border border-white/10 bg-[#0f2629]/80 p-4 text-[#eef3e4] shadow-[0_40px_90px_-50px_rgba(0,0,0,.8)] backdrop-blur sm:p-5" data-testid="hero-analytics">
      <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <details className="group/hero-period min-w-0 sm:flex-1">
        <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2.5 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid="toggle-hero-period">
          <span className="relative flex h-2.5 w-2.5 shrink-0"><span className="pulse-ring absolute inset-0 rounded-full bg-[#CED14E]" /><span className="relative h-2.5 w-2.5 rounded-full bg-[#CED14E]" /></span>
          <span className="min-w-0"><span className="block font-mono text-[9px] uppercase tracking-[.18em] text-[#9fc0bb]">Live platform activity</span><span className="block text-xs font-semibold">{periodLabel}</span></span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#9fc0bb] transition-transform group-open/hero-period:rotate-180" aria-hidden="true" />
        </summary>
        {data && <div className="mt-2 rounded-lg border border-white/10 bg-black/15 px-3 py-2 text-[10px] leading-5 text-[#9fc0bb]" data-testid="details-hero-period">
          <p>Range: {data.from.slice(0, 10)} through {data.to.slice(0, 10)} · {bucketWord(data.interval)} buckets · UTC.</p>
          <p>Visitor tracking began {formatUtc(data.trackingStartedAt)}. Range coverage: {visitorCoverage(data)}. Metrics refresh automatically every 30 seconds.</p>
        </div>}
      </details>
      <RangeTabs days={days} onChange={onDaysChange} />
    </div>

    {query.isLoading ? <div className="mt-5"><LoadingBlock tone="dark" height={240} /></div>
      : query.isError || !data ? <div className="mt-5 rounded-xl bg-[#f4f6ec] p-1 text-foreground"><QueryErrorNotice title="Platform analytics could not load." error={query.error} onRetry={() => query.refetch()} /></div>
        : <>
          <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-5">
            {kpis.map((kpi, index) => <div key={kpi.id} className={`kpi-tile rise min-w-0 ${index === 0 ? 'col-span-2 sm:col-span-1' : ''}`} style={{ animationDelay: `${index * 50}ms` }}>
              <MetricDisclosure
                tone="dark"
                metric={{
                  id: kpi.id,
                  label: kpi.label,
                  value: kpi.value,
                  hint: '',
                  explanation: kpi.explanation,
                  source: 'Backend-recorded analytics for the selected UTC period.',
                  history: metricHistory(data, kpi.key),
                  compact: true,
                }}
              />
            </div>)}
          </div>
          <div className="mt-4"><SeriesToggles enabled={enabled} onToggle={toggle} /></div>
          <div className="relative mt-2">
            <AnalyticsChart data={data} enabled={enabled} height={232} />
            {isAllZero(data) && <p className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 text-center text-xs text-[#9fc0bb]" data-testid="text-analytics-empty">No activity recorded for this period yet. Counts appear as soon as real events arrive.</p>}
          </div>
          <div className="mt-3 border-t border-white/10 pt-2">
            <details className="group/updated">
              <summary className="flex min-h-8 cursor-pointer list-none flex-wrap items-center justify-between gap-2 rounded-md font-mono text-[10px] text-[#9fc0bb] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid="toggle-analytics-updated">
                <span className="inline-flex items-center gap-1.5" data-testid="text-analytics-updated"><Clock3 className="h-3 w-3" aria-hidden="true" />Last updated {formatUtc(data.generatedAt)}</span>
                <span className="inline-flex items-center gap-2">{last ? `${data.points.length} daily point${data.points.length === 1 ? '' : 's'}` : 'No points yet'} · auto-refresh 30s<ChevronDown className="h-3.5 w-3.5 transition-transform group-open/updated:rotate-180" aria-hidden="true" /></span>
              </summary>
              <div className="rounded-lg border border-white/10 bg-black/15 px-3 py-2 text-[10px] leading-5 text-[#9fc0bb]" data-testid="details-analytics-updated">
                <p>Data generated {formatUtc(data.generatedAt)}.</p>
                <p>Showing {data.points.length} {bucketWord(data.interval)} data points from {data.from.slice(0, 10)} through {data.to.slice(0, 10)}. All timestamps use UTC; the display refreshes every 30 seconds.</p>
              </div>
            </details>
          </div>
          {query.isFetching && !query.isLoading && <span className="sr-only" role="status">Refreshing analytics</span>}
        </>}
  </div>;
}

export function PublicMetricBand({ days }: { days: RangeDays }) {
  const query = usePublicPlatformAnalytics(days);
  const label = RANGE_OPTIONS.find((option) => option.days === days)?.label ?? '';
  const periodLabel = days === 1 ? 'Today (UTC)' : `Last ${label.toLowerCase()}`;
  if (query.isLoading) return <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map((item) => <div key={item} className="skeleton h-44 rounded-2xl opacity-20" />)}</div>;
  if (query.isError || !query.data) return null;
  return <div className="space-y-4">
    <MetricClusters data={query.data} periodLabel={periodLabel} tone="dark" />
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <Methodology data={query.data} tone="dark" />
      <AnalyticsTable data={query.data} tone="dark" />
    </div>
  </div>;
}

/* ------------------------------------------------------------------ */
/* Admin reporting                                                     */
/* ------------------------------------------------------------------ */

const control = 'min-h-10 rounded-lg border border-border bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

function daysBetween(from: string, to: string) {
  return Math.round((dayTs(to) - dayTs(from)) / 86400000) + 1;
}

export function AdminPlatformAnalytics() {
  const client = useQueryClient();
  const [mode, setMode] = useState<'preset' | 'custom'>('preset');
  const [days, setDays] = useState<RangeDays>(30);
  const [interval, setInterval] = useState<'day' | 'week' | 'month'>('day');
  const [fromDraft, setFromDraft] = useState('');
  const [toDraft, setToDraft] = useState('');
  const [applied, setApplied] = useState<{ from: string; to: string } | null>(null);
  const [rangeError, setRangeError] = useState('');
  const [fromError, setFromError] = useState('');
  const [toError, setToError] = useState('');
  const [toggleError, setToggleError] = useState('');
  const [toggleStatus, setToggleStatus] = useState('');
  const settings = useUpdatePlatformAnalyticsSettings({ mutation: { meta: { suppressGlobalError: true } } });
  const { enabled, toggle } = useSeriesState();

  const params: GetAdminPlatformAnalyticsParams = mode === 'custom' && applied
    ? { from: applied.from, to: applied.to, interval }
    : { days, interval };
  const query = useGetAdminPlatformAnalytics(params, {
    query: { queryKey: getGetAdminPlatformAnalyticsQueryKey(params), refetchInterval: 30000, meta: { suppressGlobalError: true } },
  });
  const data = query.data;

  const applyCustom = () => {
    setRangeError('');
    setFromError('');
    setToError('');
    let startError = '';
    let endError = '';
    if (!fromDraft) startError = 'Choose a start date.';
    if (!toDraft) endError = 'Choose an end date.';
    if (fromDraft && toDraft && fromDraft > toDraft) startError = 'Start date must be on or before the end date.';
    if (toDraft && toDraft > currentUtcDay()) endError = 'End date cannot be in the future (UTC).';
    if (fromDraft && toDraft && daysBetween(fromDraft, toDraft) > 366) endError = 'This range can cover at most 366 days.';
    setFromError(startError);
    setToError(endError);
    if (startError || endError) { setRangeError([startError, endError].filter(Boolean).join(' ')); return; }
    setApplied({ from: fromDraft, to: toDraft });
  };

  const toggleTracking = async () => {
    if (!data) return;
    setToggleError('');
    setToggleStatus('');
    const next = !data.trackingEnabled;
    try {
      await settings.mutateAsync({ data: { enabled: next } });
      setToggleStatus(next ? 'Visitor tracking resumed.' : 'Visitor tracking paused. Existing records are kept.');
      await Promise.all([
        client.invalidateQueries({ queryKey: ['/api/admin/platform-analytics'] }),
        client.invalidateQueries({ queryKey: ['/api/analytics/platform'] }),
      ]);
    } catch (error) {
      setToggleError(safeErrorDetails(error));
    }
  };

  const periodLabel = mode === 'custom' && applied ? `${applied.from} to ${applied.to}` : days === 1 ? 'Today (UTC)' : `Last ${days} days`;

  return <section className="space-y-4" data-testid="section-admin-platform-analytics">
    <AdminGuidance
      purpose="Explore recorded platform activity by date range and interval, and manage first-party visitor tracking."
      scope="Range and series selections only change the report view. Tracking on/off changes future visitor collection; existing records are retained."
      confirm="Apply a custom UTC range to load it. Visitor tracking saves immediately through the server; the status message appears after the update succeeds. Data refreshes automatically every 30 seconds."
    />
    <div className="rounded-2xl border border-card-border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div><p className="font-mono text-[10px] uppercase tracking-[.16em] text-primary">Reporting</p><h3 className="font-display mt-1 text-xl font-bold">Platform analytics</h3><p className="mt-1 max-w-xl text-xs leading-5 text-muted-foreground">Calculated from stored platform events. Nothing here can be typed in by hand.</p></div>
        <div className="flex flex-col items-end gap-1.5">
          <button type="button" onClick={() => void toggleTracking()} disabled={!data || settings.isPending} aria-pressed={data?.trackingEnabled ?? false} className={`inline-flex min-h-10 items-center gap-2 rounded-lg border px-3.5 text-xs font-bold transition disabled:opacity-60 ${data?.trackingEnabled ? 'border-primary/30 bg-primary/10 text-primary' : 'border-border bg-muted text-muted-foreground'}`} data-testid="button-toggle-visitor-tracking">
            {settings.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Power className="h-4 w-4" />}
            {data ? (data.trackingEnabled ? 'Visitor tracking on · pause' : 'Visitor tracking paused · resume') : 'Visitor tracking'}
          </button>
          {toggleStatus && <p role="status" className="text-[11px] text-primary" data-testid="status-tracking-toggle">{toggleStatus}</p>}
        </div>
      </div>
      {toggleError && <div className="mt-3"><QueryErrorNotice title="Tracking setting was not saved." error={new Error(toggleError)} /></div>}

      <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-border/70 pt-4">
        <div role="group" aria-label="Range mode" className="inline-flex rounded-lg border border-border p-1">
          {(['preset', 'custom'] as const).map((item) => <button key={item} type="button" aria-pressed={mode === item} onClick={() => setMode(item)} className={`min-h-8 rounded-md px-3 text-xs font-bold ${mode === item ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-secondary'}`} data-testid={`button-range-mode-${item}`}>{item === 'preset' ? 'Preset' : 'Custom dates'}</button>)}
        </div>
        {mode === 'preset' ? <RangeTabs days={days} onChange={setDays} tone="light" />
          : <div className="flex flex-wrap items-end gap-2">
             <label className="text-[11px] font-semibold text-muted-foreground">From (UTC)<input type="date" value={fromDraft} max={currentUtcDay()} onChange={(event) => { setFromDraft(event.target.value); setFromError(''); setRangeError(''); }} aria-invalid={!!fromError} aria-describedby={fromError ? 'analytics-from-error' : undefined} className={`${control} mt-1 block`} data-testid="input-analytics-from" />{fromError && <AdminFieldError id="analytics-from-error">{fromError}</AdminFieldError>}</label>
             <label className="text-[11px] font-semibold text-muted-foreground">To (UTC)<input type="date" value={toDraft} max={currentUtcDay()} onChange={(event) => { setToDraft(event.target.value); setToError(''); setRangeError(''); }} aria-invalid={!!toError} aria-describedby={toError ? 'analytics-to-error' : undefined} className={`${control} mt-1 block`} data-testid="input-analytics-to" />{toError && <AdminFieldError id="analytics-to-error">{toError}</AdminFieldError>}</label>
            <button type="button" onClick={applyCustom} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-3.5 text-xs font-bold text-primary-foreground" data-testid="button-apply-analytics-range"><CalendarRange className="h-4 w-4" />Apply range</button>
          </div>}
        <label className="text-[11px] font-semibold text-muted-foreground">Group by<select value={interval} onChange={(event) => setInterval(event.target.value as typeof interval)} className={`${control} mt-1 block`} data-testid="select-analytics-interval"><option value="day">Day</option><option value="week">Week</option><option value="month">Month</option></select></label>
      </div>
      {rangeError && <p role="alert" className="mt-2 text-xs font-semibold text-destructive" data-testid="text-analytics-range-error">{rangeError}</p>}
      {mode === 'custom' && !applied && !rangeError && <p className="mt-2 text-[11px] text-muted-foreground">Showing preset data until a custom range is applied.</p>}
    </div>

    {query.isLoading ? <LoadingBlock tone="light" height={300} />
      : query.isError || !data ? <QueryErrorNotice title="Admin analytics could not load." error={query.error} onRetry={() => query.refetch()} />
        : <>
          <div className="rounded-2xl border border-card-border bg-card p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <details className="group/admin-period">
                <summary className="flex min-h-9 cursor-pointer list-none items-center gap-2 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid="toggle-admin-analytics-period">
                  <Activity className="h-4 w-4 text-primary" /><span className="text-sm font-bold">{periodLabel} · per {bucketWord(data.interval)}</span>
                  <ChevronDown className="h-3.5 w-3.5 text-muted-foreground transition-transform group-open/admin-period:rotate-180" aria-hidden="true" />
                </summary>
                <div className="mt-2 rounded-lg border border-border/70 bg-background/70 px-3 py-2 text-[11px] leading-5 text-muted-foreground" data-testid="details-admin-analytics-period">
                  <p>Reporting window: {data.from.slice(0, 10)} through {data.to.slice(0, 10)} UTC.</p>
                  <p>Grouped by {bucketWord(data.interval)}. Data is generated {formatUtc(data.generatedAt)}.</p>
                </div>
              </details>
              <details className="group/admin-updated">
                <summary className="flex min-h-9 cursor-pointer list-none items-center gap-1.5 rounded-md font-mono text-[10px] text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid="text-admin-analytics-updated">
                  Last updated {formatUtc(data.generatedAt)}<ChevronDown className="h-3.5 w-3.5 transition-transform group-open/admin-updated:rotate-180" aria-hidden="true" />
                </summary>
                <p className="mt-1 rounded-lg border border-border/70 bg-background/70 px-3 py-2 text-[10px] leading-5 text-muted-foreground" data-testid="details-admin-analytics-updated">
                  The values below use {data.points.length} {bucketWord(data.interval)} buckets from {data.from.slice(0, 10)} to {data.to.slice(0, 10)}. All timestamps are UTC; analytics automatically refresh every 30 seconds.
                </p>
              </details>
            </div>
            <div className="mt-3"><SeriesToggles enabled={enabled} onToggle={toggle} tone="light" /></div>
            <div className="relative mt-2">
              <AnalyticsChart data={data} tone="light" enabled={enabled} height={300} />
              {isAllZero(data) && <p className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 text-center text-xs text-muted-foreground">No activity recorded in this range.</p>}
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2 border-t border-border/70 pt-4 sm:grid-cols-5">
              {[
                { id: 'admin-summary-unique-visitors', displayTestId: 'admin-summary-unique-visitors', label: 'Unique visitors', value: visitorCoverage(data) === 'none' ? null : data.summary.visitors, key: 'visitors' as const, explanation: 'Unique first-party browser IDs observed within the selected range. This is not a count of verified people.' },
                { id: 'admin-summary-new-users', displayTestId: 'admin-summary-new-users', label: 'New users', value: data.summary.newUsers, key: 'newUsers' as const, explanation: 'New account registrations recorded in each bucket of the selected range.' },
                { id: 'admin-summary-active-users', displayTestId: 'admin-summary-active-users', label: 'Active users', value: data.summary.activeUsers, key: 'activeUsers' as const, explanation: 'Unique registered accounts with qualifying activity in the selected period.' },
                { id: 'admin-summary-tasks-completed', displayTestId: 'admin-summary-tasks-completed', label: 'Tasks completed', value: data.summary.taskCompletions, key: 'taskCompletions' as const, explanation: 'Task completion records in each bucket of the selected period.' },
                { id: 'admin-summary-claim-attempts', displayTestId: 'admin-summary-claim-attempts', label: 'Claim attempts', value: data.summary.claimActivities, key: 'claimActivities' as const, explanation: 'Recorded claim attempts, which are not equivalent to successful or verified token payments.' },
              ].map((item) => <MetricDisclosure
                key={item.id}
                tone="light"
                metric={{
                  id: item.id,
                  displayTestId: item.displayTestId,
                  label: item.label,
                  value: item.value,
                  hint: periodLabel,
                  explanation: item.explanation,
                  source: 'Backend-recorded analytics for the selected UTC reporting window.',
                  history: metricHistory(data, item.key),
                  compact: true,
                }}
              />)}
            </div>
          </div>
          <MetricClusters data={data} periodLabel={periodLabel} tone="light" />
          <AnalyticsTable data={data} tone="light" />
          <Methodology data={data} tone="light" />
        </>}
  </section>;
}
