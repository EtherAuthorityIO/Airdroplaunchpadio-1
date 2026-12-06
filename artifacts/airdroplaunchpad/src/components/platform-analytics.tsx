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
import { Activity, CalendarRange, CheckCircle2, Clock3, Layers3, LoaderCircle, MousePointerClick, Power, Table2, Users } from 'lucide-react';
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import QueryErrorNotice from '@/components/query-error-notice';
import { safeErrorDetails } from '@/lib/error-feedback';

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
  return <details className={`group rounded-xl border ${tone === 'dark' ? 'border-white/10 bg-white/[.03]' : 'border-border bg-card'}`} data-testid="details-analytics-table">
    <summary className={`flex min-h-10 cursor-pointer list-none items-center gap-2 px-3 text-xs font-semibold ${tone === 'dark' ? 'text-[#d7e6df]' : ''}`}>
      <Table2 className="h-3.5 w-3.5" aria-hidden="true" />Data table · {data.points.length} {bucketWord(data.interval)}{data.points.length === 1 ? '' : 's'} (UTC)
      <span className={`ml-auto font-mono text-[10px] ${head} group-open:hidden`}>Show</span><span className={`ml-auto hidden font-mono text-[10px] ${head} group-open:inline`}>Hide</span>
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

type Metric = { id: string; label: string; value: number | undefined | null; hint: string };

function Cluster({ icon, title, kicker, metrics, tone, delay }: { icon: ReactNode; title: string; kicker: string; metrics: Metric[]; tone: Tone; delay: number }) {
  return <section className={`metric-cluster rise rounded-2xl border p-4 sm:p-5 ${tone === 'dark' ? 'border-white/10 bg-white/[.04] text-[#eef3e4]' : 'border-card-border bg-card'}`} style={{ animationDelay: `${delay}ms` }} data-testid={`cluster-${title.toLowerCase().replace(/[^a-z]+/g, '-')}`}>
    <header className="flex items-start justify-between gap-3">
      <div><p className={`font-mono text-[9px] uppercase tracking-[.16em] ${tone === 'dark' ? 'text-[#9fc0bb]' : 'text-primary'}`}>{kicker}</p><h3 className="font-display mt-1 text-base font-bold">{title}</h3></div>
      <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${tone === 'dark' ? 'bg-[#CED14E]/15 text-[#e3e58a]' : 'bg-primary/10 text-primary'}`}>{icon}</span>
    </header>
    <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3.5">
      {metrics.map((metric) => <div key={metric.id} className="min-w-0">
        <dt className={`text-[11px] font-semibold ${tone === 'dark' ? 'text-[#b9d0cb]' : 'text-muted-foreground'}`}>{metric.label}</dt>
        <dd className="font-display mt-0.5 text-2xl font-bold tabular-nums tracking-tight" data-testid={`metric-${metric.id}`}>{count(metric.value)}</dd>
        <dd className={`text-[10px] leading-4 ${tone === 'dark' ? 'text-[#86a6a1]' : 'text-muted-foreground'}`}>{metric.hint}</dd>
      </div>)}
    </dl>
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
  return <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="metric-clusters">
    <Cluster tone={tone} delay={0} icon={<MousePointerClick className="h-4 w-4" />} kicker="A · Traffic" title="Visitors" metrics={[
      { id: 'daily-visitors', label: `${latestLabel} Visitors`, value: lastVisitorsMeasured ? lastCounts.visitors : null, hint: lastHint },
      { id: 'new-visitors', label: 'New visitors (period)', value: periodVisitor(data.summary.newVisitors), hint: visitorPeriodHint },
      { id: 'returning-visitors', label: 'Returning visitors (period)', value: periodVisitor(data.summary.returningVisitors), hint: visitorPeriodHint },
      { id: 'total-visitors', label: 'Total visitors', value: data.totals.visitors, hint: `All time since ${formatDay(data.trackingStartedAt, true)}` },
    ]} />
    <Cluster tone={tone} delay={70} icon={<Users className="h-4 w-4" />} kicker="B · Members" title="User activity" metrics={[
      { id: 'new-users', label: 'New Registered Users (period)', value: data.summary.newUsers, hint: periodLabel },
      { id: 'active-users', label: 'Active users (period, unique)', value: data.summary.activeUsers, hint: `Unique, ${periodLabel.toLowerCase()}` },
      { id: 'daily-user-activity', label: `${latestLabel} User Activity`, value: lastCounts.userActivity, hint: lastHint },
      { id: 'registered-users', label: 'Registered users', value: data.totals.registeredUsers, hint: 'All time' },
    ]} />
    <Cluster tone={tone} delay={140} icon={<Layers3 className="h-4 w-4" />} kicker="C · Current inventory, not filtered by period" title="Airdrop campaigns" metrics={[
      { id: 'campaigns-total', label: 'Total listed', value: data.campaigns.total, hint: 'Current public listings' },
      { id: 'campaigns-upcoming', label: 'Upcoming', value: data.campaigns.upcoming, hint: 'Current' },
      { id: 'campaigns-running', label: 'Running', value: data.campaigns.running, hint: 'Current' },
      { id: 'campaigns-completed', label: 'Completed', value: data.campaigns.completed, hint: `Current · ${count(data.campaigns.inactive)} inactive` },
    ]} />
    <Cluster tone={tone} delay={210} icon={<CheckCircle2 className="h-4 w-4" />} kicker="D · Participation" title="Tasks and claims" metrics={[
      { id: 'total-tasks', label: 'Total Tasks Completed', value: data.totals.taskCompletions, hint: `All time · ${count(data.summary.taskCompletions)} in ${periodLabel.toLowerCase()}` },
      { id: 'daily-tasks', label: `${latestLabel} Tasks Completed`, value: lastCounts.taskCompletions, hint: lastHint },
      { id: 'total-claims', label: 'Total Claim Activities (attempts)', value: data.totals.claimActivities, hint: `All time · ${count(data.totals.verifiedClaims)} verified on-chain` },
      { id: 'daily-claims', label: `${latestLabel} Claim Activities`, value: lastCounts.claimActivities, hint: `${lastHint} · attempts, not payments` },
      { id: 'claim-live', label: 'Claim Live Campaigns', value: data.campaigns.claimLive, hint: 'Current inventory' },
      { id: 'verified-claims', label: 'Verified claims', value: data.totals.verifiedClaims, hint: 'All time, confirmed on-chain' },
    ]} />
  </div>;
}

export function Methodology({ data, tone = 'light' }: { data: PlatformAnalytics; tone?: Tone }) {
  return <div className={`text-[11px] leading-5 ${tone === 'dark' ? 'text-[#8fb1ad]' : 'text-muted-foreground'}`} data-testid="text-analytics-methodology">
    <p>
      Visitor tracking began {formatUtc(data.trackingStartedAt)}; there is no traffic history before that date, so earlier visitor values are shown as not measured rather than zero. Any period when tracking was paused is a gap of unknown traffic. Registrations, tasks and claim attempts come from stored records and are measured for the full range. Visitors are first-party browser IDs (a server cookie), not verified humans. Do-Not-Track and Global Privacy Control are respected and no IP addresses or fingerprints are stored. Claim attempts are records created by members, not payments; verified claims are separately confirmed on-chain. Campaign counts describe the current public inventory and do not change with the period filter. All dates are UTC.
      {visitorCoverage(data) === 'partial' && <strong className="ml-1 font-semibold" data-testid="text-visitor-partial-coverage">This range starts before tracking: visitor figures cover only the times tracking was running (since {formatDay(data.trackingStartedAt, true)}, excluding pauses).</strong>}
      {data.points.some((point) => point.trafficPartial) && <strong className="ml-1 font-semibold" data-testid="text-visitor-partial-points">Periods marked partial had visitor tracking for only part of the {bucketWord(data.interval)}.</strong>}
      {visitorCoverage(data) === 'none' && <strong className="ml-1 font-semibold" data-testid="text-visitor-not-measured">Visitors were not measured in this range.</strong>}
      {!data.trackingEnabled && <strong className="ml-1 font-semibold">Visitor tracking is currently paused by an Admin.</strong>}
    </p>
    {data.definitions.length > 0 && <ul className="mt-2 list-disc space-y-0.5 pl-4">{data.definitions.map((item) => <li key={item}>{item}</li>)}</ul>}
  </div>;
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
    query: { queryKey: getGetPublicPlatformAnalyticsQueryKey(params), refetchInterval: 30000, meta: { suppressGlobalError: true } },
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
    { id: 'hero-visitors', label: days === 1 ? 'Daily Visitors (today)' : 'Unique visitors', value: visitorCoverage(data) === 'none' ? null : data.summary.visitors, color: '#61A9BD' },
    { id: 'hero-new-users', label: 'New users', value: data.summary.newUsers, color: '#CED14E' },
    { id: 'hero-active-users', label: 'Active users (period, unique)', value: data.summary.activeUsers, color: '#44986D' },
    { id: 'hero-tasks', label: 'Tasks completed', value: data.summary.taskCompletions, color: '#DD83C9' },
    { id: 'hero-claims', label: 'Claim activities', value: data.summary.claimActivities, color: '#E98E2E' },
  ] : [];

  return <div className="hero-console relative overflow-hidden rounded-[1.4rem] border border-white/10 bg-[#0f2629]/80 p-4 text-[#eef3e4] shadow-[0_40px_90px_-50px_rgba(0,0,0,.8)] backdrop-blur sm:p-5" data-testid="hero-analytics">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2.5">
        <span className="relative flex h-2.5 w-2.5"><span className="pulse-ring absolute inset-0 rounded-full bg-[#CED14E]" /><span className="relative h-2.5 w-2.5 rounded-full bg-[#CED14E]" /></span>
        <div><p className="font-mono text-[9px] uppercase tracking-[.18em] text-[#9fc0bb]">Live platform activity</p><p className="text-xs font-semibold">{periodLabel}</p></div>
      </div>
      <RangeTabs days={days} onChange={onDaysChange} />
    </div>

    {query.isLoading ? <div className="mt-5"><LoadingBlock tone="dark" height={240} /></div>
      : query.isError || !data ? <div className="mt-5 rounded-xl bg-[#f4f6ec] p-1 text-foreground"><QueryErrorNotice title="Platform analytics could not load." error={query.error} onRetry={() => query.refetch()} /></div>
        : <>
          <dl className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-5">
            {kpis.map((kpi, index) => <div key={kpi.id} className={`kpi-tile rise rounded-xl border border-white/[.07] bg-white/[.035] px-3 py-2.5 ${index === 0 ? 'col-span-2 sm:col-span-1' : ''}`} style={{ animationDelay: `${index * 50}ms` }}>
              <dt className="flex items-center gap-1.5 text-[10px] font-semibold text-[#b9d0cb]"><span className="h-1.5 w-1.5 rounded-full" style={{ background: kpi.color }} />{kpi.label}</dt>
              <dd className="font-display mt-1 text-xl font-bold tabular-nums sm:text-2xl" data-testid={`metric-${kpi.id}`}>{count(kpi.value)}</dd>
            </div>)}
          </dl>
          <div className="mt-4"><SeriesToggles enabled={enabled} onToggle={toggle} /></div>
          <div className="relative mt-2">
            <AnalyticsChart data={data} enabled={enabled} height={232} />
            {isAllZero(data) && <p className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 text-center text-xs text-[#9fc0bb]" data-testid="text-analytics-empty">No activity recorded for this period yet. Counts appear as soon as real events arrive.</p>}
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3 font-mono text-[10px] text-[#9fc0bb]">
            <span className="inline-flex items-center gap-1.5" data-testid="text-analytics-updated"><Clock3 className="h-3 w-3" aria-hidden="true" />Last updated {formatUtc(data.generatedAt)}</span>
            <span>{last ? `${data.points.length} daily point${data.points.length === 1 ? '' : 's'} · auto-refresh 30s` : 'No points yet'}</span>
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
    if (!fromDraft || !toDraft) { setRangeError('Choose both a start and an end date.'); return; }
    if (fromDraft > toDraft) { setRangeError('The start date must be on or before the end date.'); return; }
    if (toDraft > currentUtcDay()) { setRangeError('The end date cannot be in the future (UTC).'); return; }
    if (daysBetween(fromDraft, toDraft) > 366) { setRangeError('Custom ranges can cover at most 366 days.'); return; }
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
            <label className="text-[11px] font-semibold text-muted-foreground">From (UTC)<input type="date" value={fromDraft} max={currentUtcDay()} onChange={(event) => setFromDraft(event.target.value)} className={`${control} mt-1 block`} data-testid="input-analytics-from" /></label>
            <label className="text-[11px] font-semibold text-muted-foreground">To (UTC)<input type="date" value={toDraft} max={currentUtcDay()} onChange={(event) => setToDraft(event.target.value)} className={`${control} mt-1 block`} data-testid="input-analytics-to" /></label>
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
              <div className="flex items-center gap-2"><Activity className="h-4 w-4 text-primary" /><p className="text-sm font-bold">{periodLabel} · per {bucketWord(data.interval)}</p></div>
              <span className="font-mono text-[10px] text-muted-foreground" data-testid="text-admin-analytics-updated">Last updated {formatUtc(data.generatedAt)} · {data.from.slice(0, 10)} to {data.to.slice(0, 10)}</span>
            </div>
            <div className="mt-3"><SeriesToggles enabled={enabled} onToggle={toggle} tone="light" /></div>
            <div className="relative mt-2">
              <AnalyticsChart data={data} tone="light" enabled={enabled} height={300} />
              {isAllZero(data) && <p className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 text-center text-xs text-muted-foreground">No activity recorded in this range.</p>}
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-2 border-t border-border/70 pt-4 sm:grid-cols-5">
              {[['Unique visitors', visitorCoverage(data) === 'none' ? null : data.summary.visitors], ['New users', data.summary.newUsers], ['Active users', data.summary.activeUsers], ['Tasks completed', data.summary.taskCompletions], ['Claim attempts', data.summary.claimActivities]].map(([name, value]) => <div key={name as string}><dt className="text-[11px] text-muted-foreground">{name}</dt><dd className="font-display text-xl font-bold tabular-nums" data-testid={`admin-summary-${(name as string).toLowerCase().replace(/\s+/g, '-')}`}>{count(value as number | null)}</dd></div>)}
            </dl>
          </div>
          <MetricClusters data={data} periodLabel={periodLabel} tone="light" />
          <AnalyticsTable data={data} tone="light" />
          <Methodology data={data} tone="light" />
        </>}
  </section>;
}
