import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'wouter';
import { ArrowRightToLine, CalendarDays, ChevronLeft, ChevronRight, ExternalLink, Flag, Info, Search, X } from 'lucide-react';
import {
  getGetBlockchainNetworksQueryKey, getListCalendarEventsQueryKey, getListCalendarProjectsQueryKey,
  useGetBlockchainNetworks, useListCalendarEvents, useListCalendarProjects,
} from '@workspace/api-client-react';
import type { CalendarEvent, CalendarProject, ListCalendarEventsParams, ListCalendarProjectsParams } from '@workspace/api-client-react';
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import QueryErrorNotice from '@/components/query-error-notice';
import {
  CLAIM_LABEL, CLAIM_TONE, MONTH_NAMES, STATUS_GROUP_TITLE, STATUS_LABEL, STATUS_ORDER, STATUS_TONE, WEEKDAYS,
  addMonths, daySpan, daysInMonth, firstWeekdayMonday, fmtDate, fmtDateTime, isSafeHttps, isYmd, monthsBetween, pad, todayUtc, ymd,
  type CalendarStatusKey, type ClaimStatusKey,
} from '@/lib/calendar-utils';

export const CALENDAR_PAGE_SIZE = 20;
const VISIBLE_PER_CELL = 3;
const MAX_RANGE_DAYS = 366;
const live = { staleTime: 60_000, refetchInterval: 60_000, refetchOnWindowFocus: true } as const;

type Span = 1 | 3 | 4 | 'custom';
type DateField = 'overlap' | 'starting' | 'ending';
type Filters = {
  status: '' | CalendarStatusKey;
  network: string;
  q: string;
  airdropType: '' | 'testnet' | 'mainnet';
  claimStatus: '' | ClaimStatusKey;
  dateField: DateField;
};
const emptyFilters: Filters = { status: '', network: '', q: '', airdropType: '', claimStatus: '', dateField: 'overlap' };
type ApiFilters = Omit<ListCalendarEventsParams, 'from' | 'to'>;

function toApiFilters(filters: Filters): ApiFilters {
  return {
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.network ? { network: filters.network } : {}),
    ...(filters.q.trim() ? { q: filters.q.trim() } : {}),
    ...(filters.airdropType ? { airdropType: filters.airdropType } : {}),
    ...(filters.claimStatus ? { claimStatus: filters.claimStatus } : {}),
    dateField: filters.dateField,
  };
}

const control = 'h-9 w-full rounded-lg border border-input bg-card px-2.5 text-xs outline-none transition focus-visible:ring-2 focus-visible:ring-ring';
const miniLabel = 'mb-1 block font-mono text-[9px] uppercase tracking-[.14em] text-muted-foreground';

function StatusBadge({ status }: { status: CalendarStatusKey }) {
  return <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${STATUS_TONE[status].badge}`}><span className={`h-1.5 w-1.5 rounded-full ${STATUS_TONE[status].dot}`} />{STATUS_LABEL[status]}</span>;
}
function ClaimBadge({ claim }: { claim: ClaimStatusKey }) {
  return <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${CLAIM_TONE[claim]}`}>{CLAIM_LABEL[claim]}</span>;
}

function EventInfo({ event }: { event: CalendarEvent }) {
  return <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[11px]">
    <dt className="text-muted-foreground">Project</dt><dd className="font-semibold">{event.projectName}</dd>
    <dt className="text-muted-foreground">Campaign</dt><dd>{event.campaignName}</dd>
    <dt className="text-muted-foreground">Starts</dt><dd className="font-mono">{fmtDateTime(event.startsAt)}</dd>
    <dt className="text-muted-foreground">Ends</dt><dd className="font-mono">{fmtDateTime(event.endsAt)}</dd>
    <dt className="text-muted-foreground">Status</dt><dd><StatusBadge status={event.status} /></dd>
    <dt className="text-muted-foreground">Claim</dt><dd><ClaimBadge claim={event.claimStatus} /></dd>
  </dl>;
}

const floating = 'z-50 w-64 max-w-[calc(100vw-1.5rem)] rounded-lg border border-popover-border bg-popover p-3 text-popover-foreground shadow-[0_14px_40px_-18px_rgba(20,67,66,.45)]';

function EventChip({ event, openInfo, onToggleInfo }: { event: CalendarEvent; openInfo: boolean; onToggleInfo: () => void }) {
  const tone = STATUS_TONE[event.status];
  const Marker = event.kind === 'starting' ? ArrowRightToLine : Flag;
  const id = `${event.campaignId}-${event.kind}-${event.date}`;
  return <Popover open={openInfo} onOpenChange={(next) => { if (next !== openInfo) onToggleInfo(); }}>
    <TooltipProvider delayDuration={200}>
      <Tooltip open={openInfo ? false : undefined}>
        <PopoverAnchor asChild>
          <div className={`flex items-center gap-1 rounded-md border px-1.5 py-[3px] text-[10.5px] leading-tight transition-colors ${tone.chip}`} data-testid={`chip-event-${id}`}>
            <Marker className="h-3 w-3 shrink-0 opacity-75" aria-label={event.kind === 'starting' ? 'Starts' : 'Ends'} />
            <TooltipTrigger asChild>
              <Link href={`/project/${event.projectId}`} className="min-w-0 flex-1 truncate font-semibold hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring" data-testid={`link-event-project-${id}`}>{event.projectName}</Link>
            </TooltipTrigger>
            <PopoverTrigger asChild>
              <button type="button" aria-label={`Details for ${event.projectName}`} className="grid h-4 w-4 shrink-0 place-items-center rounded opacity-70 hover:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring" data-testid={`button-event-info-${id}`}><Info className="h-3 w-3" /></button>
            </PopoverTrigger>
          </div>
        </PopoverAnchor>
        <TooltipContent side="bottom" align="start" collisionPadding={12} className={floating}><EventInfo event={event} /></TooltipContent>
      </Tooltip>
    </TooltipProvider>
    <PopoverContent side="bottom" align="start" collisionPadding={12} className={floating} data-testid={`panel-event-info-${id}`}>
      <div className="mb-2 flex items-center justify-between"><span className="font-mono text-[9px] uppercase tracking-[.14em] text-primary">{event.kind === 'starting' ? 'Start date' : 'End date'} · {fmtDate(event.date)}</span><button type="button" onClick={onToggleInfo} aria-label="Close details" className="rounded p-0.5 hover:bg-secondary"><X className="h-3.5 w-3.5" /></button></div>
      <EventInfo event={event} />
      <Link href={`/project/${event.projectId}`} className="mt-3 inline-flex text-[11px] font-bold text-primary hover:underline">Open project details</Link>
    </PopoverContent>
  </Popover>;
}

function DayEventsDialog({ date, events, onClose }: { date: string; events: CalendarEvent[]; onClose: () => void }) {
  return <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
    <DialogContent className="max-h-[85dvh] w-[calc(100vw-2rem)] max-w-lg gap-0 overflow-hidden rounded-2xl border-card-border p-0 [&>button:last-child]:hidden" data-testid="dialog-day-events">
      <div className="flex items-center justify-between border-b border-border/70 px-5 py-4"><div><p className="font-mono text-[9px] uppercase tracking-[.16em] text-primary">{events.length} entries · UTC</p><DialogTitle className="font-display text-lg font-bold">{fmtDate(date)}</DialogTitle><DialogDescription className="sr-only">All airdrop start and end entries on this date.</DialogDescription></div><DialogClose className="rounded-lg border border-border p-1.5 hover:bg-secondary" aria-label="Close" data-testid="button-close-day-events"><X className="h-4 w-4" /></DialogClose></div>
      <ul className="max-h-[65dvh] divide-y divide-border/70 overflow-y-auto">{events.map((event) => <li key={`${event.campaignId}-${event.kind}`} className="px-5 py-3">
        <div className="flex items-center justify-between gap-2"><Link href={`/project/${event.projectId}`} className="text-sm font-bold hover:text-primary" data-testid={`link-day-event-${event.campaignId}-${event.kind}`}>{event.projectName}</Link><span className="inline-flex items-center gap-1 font-mono text-[9px] uppercase text-muted-foreground">{event.kind === 'starting' ? <><ArrowRightToLine className="h-3 w-3" />Starts</> : <><Flag className="h-3 w-3" />Ends</>}</span></div>
        <div className="mt-2"><EventInfo event={event} /></div>
      </li>)}</ul>
    </DialogContent>
  </Dialog>;
}

function MonthGrid({ year, month, range, eventsByDate, today, selectedDate, onSelectDate, onShowMore, openInfo, setOpenInfo }: {
  year: number; month: number; range: { from: string; to: string }; eventsByDate: Map<string, CalendarEvent[]>; today: string;
  selectedDate: string | null; onSelectDate: (d: string) => void; onShowMore: (d: string) => void; openInfo: string | null; setOpenInfo: (id: string | null) => void;
}) {
  const lead = firstWeekdayMonday(year, month);
  const total = daysInMonth(year, month);
  const cells: (number | null)[] = [...Array<null>(lead).fill(null), ...Array.from({ length: total }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  return <section className="min-w-[760px]" aria-label={`${MONTH_NAMES[month]} ${year}`} data-testid={`grid-month-${year}-${pad(month + 1)}`}>
    <h3 className="font-display mb-2 flex items-baseline gap-2 text-lg font-bold">{MONTH_NAMES[month]} <span className="font-mono text-xs font-normal text-muted-foreground">{year}</span></h3>
    <div role="grid" className="overflow-visible rounded-xl border border-border bg-border/80">
      <div role="row" className="grid grid-cols-7 gap-px">{WEEKDAYS.map((d) => <div role="columnheader" key={d} className="bg-muted/70 px-2 py-1.5 font-mono text-[9px] uppercase tracking-[.14em] text-muted-foreground first:rounded-tl-xl last:rounded-tr-xl">{d}</div>)}</div>
      <div className="grid grid-cols-7 gap-px">{cells.map((day, i) => {
        if (!day) return <div key={`pad-${i}`} className="min-h-[112px] bg-background/70" aria-hidden="true" />;
        const date = ymd(year, month, day);
        const inRange = date >= range.from && date <= range.to;
        const events = inRange ? eventsByDate.get(date) ?? [] : [];
        const hidden = events.length - VISIBLE_PER_CELL;
        const isSelected = selectedDate === date;
        return <div role="gridcell" key={date} aria-selected={isSelected} className={`relative min-h-[112px] p-1.5 transition-colors ${inRange ? 'bg-card' : 'bg-background/70 opacity-50'} ${isSelected ? 'z-10 outline outline-2 -outline-offset-2 outline-primary' : ''}`} data-testid={`cell-${date}`}>
          <div className="mb-1 flex items-center justify-between">
            <button type="button" disabled={!inRange} onClick={() => onSelectDate(date)} aria-pressed={isSelected} aria-label={`Filter rows to ${fmtDate(date)}`} className={`grid h-6 min-w-6 place-items-center rounded-md px-1 font-mono text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${date === today ? 'bg-primary text-primary-foreground' : isSelected ? 'bg-primary/15 text-primary' : 'text-foreground/80 hover:bg-secondary'}`} data-testid={`button-select-date-${date}`}>{day}</button>
            {events.length > 0 && <span className="font-mono text-[9px] text-muted-foreground">{events.length}</span>}
          </div>
          <div className="space-y-1">
            {events.slice(0, VISIBLE_PER_CELL).map((event) => {
              const id = `${event.campaignId}-${event.kind}-${date}`;
              return <EventChip key={id} event={event} openInfo={openInfo === id} onToggleInfo={() => setOpenInfo(openInfo === id ? null : id)} />;
            })}
            {hidden > 0 && <button type="button" onClick={() => onShowMore(date)} className="w-full rounded-md border border-dashed border-primary/35 px-1.5 py-[3px] text-left text-[10px] font-bold text-primary transition hover:bg-primary/5" data-testid={`button-more-${date}`}>+{hidden} more</button>}
          </div>
        </div>;
      })}</div>
    </div>
  </section>;
}

function GroupPage({ params, status, offset, onTotal, dateField }: { params: ListCalendarProjectsParams; status: CalendarStatusKey; offset: number; onTotal?: (total: number) => void; dateField: DateField }) {
  const pageParams: ListCalendarProjectsParams = { ...params, status, offset, limit: CALENDAR_PAGE_SIZE };
  const query = useListCalendarProjects(pageParams, { query: { queryKey: getListCalendarProjectsQueryKey(pageParams), staleTime: 60_000, refetchOnWindowFocus: true } });
  const totalRef = useRef(onTotal);
  totalRef.current = onTotal;
  useEffect(() => { if (query.data) totalRef.current?.(query.data.total); }, [query.data]);
  if (query.isLoading) return <tbody><tr><td colSpan={11} className="p-3"><div role="status" aria-label="Loading rows" className="space-y-1.5"><div className="skeleton h-8 rounded-md" /><div className="skeleton h-8 rounded-md" /><div className="skeleton h-8 rounded-md" /></div></td></tr></tbody>;
  if (query.isError) return <tbody><tr><td colSpan={11} className="p-3"><QueryErrorNotice title={`${STATUS_GROUP_TITLE[status]} rows could not load.`} error={query.error} onRetry={() => query.refetch()} /></td></tr></tbody>;
  const items = query.data?.items ?? [];
  if (!items.length && offset === 0) return <tbody><tr><td colSpan={11} className="px-3 py-5 text-center text-xs text-muted-foreground" data-testid={`empty-group-${status}`}>No {STATUS_LABEL[status].toLowerCase()} airdrops match the current range and filters.</td></tr></tbody>;
  return <tbody className="divide-y divide-border/60">{items.map((item, index) => <ProjectRow key={item.campaignId} item={item} number={offset + index + 1} dateField={dateField} />)}</tbody>;
}

function ProjectRow({ item, number, dateField }: { item: CalendarProject; number: number; dateField: DateField }) {
  const useStart = dateField === 'starting' || (dateField === 'overlap' && item.status === 'upcoming');
  const claimable = item.claimStatus === 'live' && isSafeHttps(item.claimUrl);
  return <tr className="align-top transition-colors hover:bg-primary/[.035]" data-testid={`row-calendar-${item.campaignId}`}>
    <td className="px-2.5 py-2 font-mono text-[10px] text-muted-foreground">{number}</td>
    <td className="whitespace-nowrap px-2.5 py-2"><span className="font-mono text-[11px]">{fmtDate(useStart ? item.startsAt : item.endsAt)}</span><span className="block text-[9px] uppercase tracking-wide text-muted-foreground">{useStart ? 'Starts' : 'Ends'}</span></td>
    <td className="px-2.5 py-2"><Link href={`/project/${item.projectId}`} className="font-semibold hover:text-primary" data-testid={`link-row-project-${item.campaignId}`}>{item.projectName}</Link><span className="block text-[10px] text-muted-foreground">{item.companyName ?? item.campaignName} · {item.network}</span></td>
    <td className="px-2.5 py-2"><StatusBadge status={item.status} /></td>
    <td className="max-w-[150px] px-2.5 py-2">{isSafeHttps(item.website) ? <a href={item.website} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-full items-center gap-1 truncate text-[11px] font-semibold text-primary hover:underline" data-testid={`link-row-website-${item.campaignId}`}><span className="truncate">{item.website.replace(/^https:\/\//, '').replace(/\/$/, '')}</span><ExternalLink className="h-3 w-3 shrink-0" /></a> : <span className="text-muted-foreground">—</span>}</td>
    <td className="min-w-[200px] max-w-[300px] px-2.5 py-2"><p className="break-words text-[11px] leading-4 text-muted-foreground">{item.shortDescription}</p></td>
    <td className="whitespace-nowrap px-2.5 py-2 font-mono text-[11px]">{fmtDate(item.startsAt)}</td>
    <td className="whitespace-nowrap px-2.5 py-2 font-mono text-[11px]">{fmtDate(item.endsAt)}</td>
    <td className="px-2.5 py-2"><ClaimBadge claim={item.claimStatus} /></td>
    <td className="px-2.5 py-2 text-[11px] capitalize">{item.airdropType ?? <span className="text-muted-foreground">Not set</span>}</td>
    <td className="px-2.5 py-2"><div className="flex flex-col items-start gap-1">
      <Link href={`/project/${item.projectId}`} className="whitespace-nowrap rounded-md border border-border px-2 py-1 text-[10px] font-bold hover:bg-secondary" data-testid={`link-row-details-${item.campaignId}`}>View Details</Link>
      {claimable && <a href={item.claimUrl!} target="_blank" rel="noopener noreferrer" title="Opens the claim page configured by Admin. Claim eligibility and transactions are not verified here." className="inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-primary px-2 py-1 text-[10px] font-bold text-primary-foreground hover:bg-primary/90" data-testid={`link-row-claim-${item.campaignId}`}>Claim Now<ExternalLink className="h-3 w-3" /></a>}
    </div></td>
  </tr>;
}

function StatusGroup({ status, params, dateField }: { status: CalendarStatusKey; params: ListCalendarProjectsParams; dateField: DateField }) {
  const [pages, setPages] = useState(1);
  const [total, setTotal] = useState<number | null>(null);
  const [expanded, setExpanded] = useState(false);
  const paramsKey = JSON.stringify(params);
  useEffect(() => { setPages(1); }, [paramsKey]);
  const shown = Math.min(pages * CALENDAR_PAGE_SIZE, total ?? 0);
  return <section className="overflow-hidden rounded-xl border border-border bg-card" data-testid={`group-${status}`} aria-labelledby={`heading-group-${status}`}>
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-muted/40 px-3 py-2">
      <h3 id={`heading-group-${status}`} data-testid={`heading-group-${status}`} className="text-sm font-bold">
        <button type="button" aria-expanded={expanded} aria-controls={`group-content-${status}`} onClick={() => setExpanded((value) => !value)} className="flex min-h-8 items-center gap-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid={`button-toggle-group-${status}`}>
          <span className={`h-2 w-2 rounded-full ${STATUS_TONE[status].dot}`} />{STATUS_GROUP_TITLE[status]}<ChevronRight className={`h-4 w-4 text-muted-foreground transition-transform ${expanded ? 'rotate-90' : ''}`} aria-hidden="true" />
        </button>
      </h3>
      <span className="font-mono text-[10px] text-muted-foreground" data-testid={`text-group-count-${status}`}>{total === null ? 'Expand to load' : `${shown} of ${total}`}</span>
    </div>
    {expanded && <div id={`group-content-${status}`} data-testid={`group-content-${status}`}>
      <div className="overflow-x-auto" tabIndex={0} aria-label={`${STATUS_GROUP_TITLE[status]} table, scroll horizontally on small screens`}>
        <table className="w-full min-w-[1180px] text-left text-xs">
          <thead className="font-mono text-[9px] uppercase tracking-wide text-muted-foreground"><tr className="border-b border-border/60">{['No.', 'Date', 'Project / company', 'Live status', 'Website', 'Short info', 'Starts', 'Ends', 'Claim status', 'Type', 'Action'].map((h) => <th key={h} scope="col" className="px-2.5 py-2 font-medium">{h}</th>)}</tr></thead>
          {Array.from({ length: pages }, (_, i) => <GroupPage key={i} params={params} status={status} offset={i * CALENDAR_PAGE_SIZE} dateField={dateField} onTotal={i === 0 ? setTotal : undefined} />)}
        </table>
      </div>
    {total !== null && total > CALENDAR_PAGE_SIZE && <div className="flex items-center justify-end gap-2 border-t border-border/70 px-3 py-2">
      {pages > 1 && <button type="button" onClick={() => setPages(1)} className="rounded-md border border-border px-2.5 py-1 text-[11px] font-semibold hover:bg-secondary" data-testid={`button-show-less-${status}`}>Show Less</button>}
      {pages * CALENDAR_PAGE_SIZE < total && <button type="button" onClick={() => setPages((p) => p + 1)} className="rounded-md bg-primary px-2.5 py-1 text-[11px] font-bold text-primary-foreground hover:bg-primary/90" data-testid={`button-show-more-${status}`}>Show More</button>}
    </div>}</div>}
  </section>;
}

export default function AirdropCalendar({ now, heading = true, id = 'airdrop-calendar', active = true }: { now?: Date; heading?: boolean; id?: string; active?: boolean }) {
  const today = todayUtc(now ?? new Date());
  const [ty, tm] = today.split('-').map(Number);
  const [anchor, setAnchor] = useState({ year: ty, month: tm - 1 });
  const [span, setSpan] = useState<Span>(1);
  const [customDraft, setCustomDraft] = useState({ from: today, to: today });
  const [custom, setCustom] = useState<{ from: string; to: string } | null>(null);
  const [customError, setCustomError] = useState('');
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const [searchDraft, setSearchDraft] = useState('');
  const searchTimer = useRef<number | undefined>(undefined);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [moreDate, setMoreDate] = useState<string | null>(null);
  const [openInfo, setOpenInfo] = useState<string | null>(null);

  useEffect(() => () => window.clearTimeout(searchTimer.current), []);

  const range = useMemo(() => {
    if (span === 'custom' && custom) return custom;
    const months = span === 'custom' ? 1 : span;
    const end = addMonths(anchor.year, anchor.month, months - 1);
    return { from: ymd(anchor.year, anchor.month, 1), to: ymd(end.year, end.month, daysInMonth(end.year, end.month)) };
  }, [anchor, span, custom]);
  const months = useMemo(() => monthsBetween(range.from, range.to), [range]);

  const apiFilters = toApiFilters(filters);
  const eventParams: ListCalendarEventsParams = { from: range.from, to: range.to, ...apiFilters };
  const events = useListCalendarEvents(eventParams, { query: { queryKey: getListCalendarEventsQueryKey(eventParams), enabled: active, ...live } });
  const networks = useGetBlockchainNetworks({ query: { queryKey: getGetBlockchainNetworksQueryKey(), enabled: active, staleTime: 300_000 } });
  const rowRange = selectedDate && selectedDate >= range.from && selectedDate <= range.to ? { from: selectedDate, to: selectedDate } : range;
  const rowParams: ListCalendarProjectsParams = { from: rowRange.from, to: rowRange.to, ...apiFilters };

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const event of events.data?.items ?? []) {
      const list = map.get(event.date) ?? [];
      list.push(event);
      map.set(event.date, list);
    }
    for (const list of map.values()) list.sort((a, b) => (a.kind === b.kind ? a.projectName.localeCompare(b.projectName) : a.kind === 'starting' ? -1 : 1));
    return map;
  }, [events.data]);

  const shift = (dir: -1 | 1) => {
    if (span === 'custom') setSpan(1);
    setCustom(null);
    setAnchor((a) => addMonths(a.year, a.month, dir));
    setSelectedDate(null);
  };
  const jump = (value: string) => {
    const match = /^(\d{4})-(\d{2})$/.exec(value);
    if (!match) return;
    setAnchor({ year: Number(match[1]), month: Number(match[2]) - 1 });
    if (span === 'custom') { setSpan(1); setCustom(null); }
    setSelectedDate(null);
  };
  const applyCustom = () => {
    const { from, to } = customDraft;
    if (!isYmd(from) || !isYmd(to)) return setCustomError('Choose both a start and an end date.');
    if (from > to) return setCustomError('The start date must be on or before the end date.');
    if (daySpan(from, to) > MAX_RANGE_DAYS) return setCustomError(`Custom ranges can cover at most ${MAX_RANGE_DAYS} days.`);
    setCustomError('');
    setCustom({ from, to });
    setSelectedDate(null);
  };
  const setFilter = <K extends keyof Filters>(key: K, value: Filters[K]) => { setFilters((f) => ({ ...f, [key]: value })); setSelectedDate(null); };
  const onSearch = (value: string) => {
    setSearchDraft(value);
    window.clearTimeout(searchTimer.current);
    searchTimer.current = window.setTimeout(() => setFilter('q', value), 350);
  };
  const activeFilterCount = [filters.status, filters.network, filters.q.trim(), filters.airdropType, filters.claimStatus, filters.dateField !== 'overlap' ? '1' : ''].filter(Boolean).length;
  const groups = filters.status ? [filters.status] : STATUS_ORDER;
  const networkNames = networks.data?.items.map((n) => n.name) ?? [];
  const rangeLabel = `${fmtDate(range.from)} – ${fmtDate(range.to)} UTC`;

  return <section id={id} className="mt-10 scroll-mt-6" aria-labelledby={`${id}-title`} data-testid="section-airdrop-calendar">
    {heading && <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div><p className="inline-flex items-center gap-2 font-mono text-[9px] uppercase tracking-[.16em] text-primary"><CalendarDays className="h-3.5 w-3.5" />Approved campaign windows · UTC</p><h2 id={`${id}-title`} className="font-display mt-1 text-2xl font-bold">Airdrop Calendar</h2><p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">Start and end dates of approved campaigns. Live status follows campaign dates and Admin state; claim status is a separate schedule set by Admin and is not verified on-chain.</p></div>
      <Link href="/calendar" className="text-xs font-bold text-primary hover:underline" data-testid="link-open-calendar-page">Open full calendar</Link>
    </div>}

    <div className="rounded-2xl border border-card-border bg-card shadow-sm">
      <div className="flex flex-wrap items-center gap-2 border-b border-border/70 p-3 sm:px-4">
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => shift(-1)} aria-label="Previous month" className="grid h-9 w-9 place-items-center rounded-lg border border-border hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid="button-calendar-prev"><ChevronLeft className="h-4 w-4" /></button>
          <button type="button" onClick={() => { setAnchor({ year: ty, month: tm - 1 }); if (span === 'custom') { setSpan(1); setCustom(null); } setSelectedDate(null); }} className="h-9 rounded-lg border border-border px-3 text-xs font-semibold hover:bg-secondary" data-testid="button-calendar-today">Today</button>
          <button type="button" onClick={() => shift(1)} aria-label="Next month" className="grid h-9 w-9 place-items-center rounded-lg border border-border hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid="button-calendar-next"><ChevronRight className="h-4 w-4" /></button>
        </div>
        <label className="flex items-center gap-2"><span className="sr-only">Jump to month</span><input type="month" aria-label="Jump to month and year" value={`${anchor.year}-${pad(anchor.month + 1)}`} onChange={(e) => jump(e.target.value)} className={`${control} w-40`} data-testid="input-calendar-month" /></label>
        <div role="group" aria-label="Range length" className="flex rounded-lg border border-border p-0.5">
          {([1, 3, 4, 'custom'] as Span[]).map((s) => <button key={String(s)} type="button" aria-pressed={span === s} onClick={() => { setSpan(s); if (s !== 'custom') setCustom(null); setSelectedDate(null); }} className={`h-8 rounded-md px-3 text-[11px] font-bold transition-colors ${span === s ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`} data-testid={`button-span-${s}`}>{s === 'custom' ? 'Custom' : `${s} month${s > 1 ? 's' : ''}`}</button>)}
        </div>
        <p className="ml-auto font-mono text-[10px] text-muted-foreground" data-testid="text-calendar-range">{rangeLabel}{events.isFetching && !events.isLoading ? ' · refreshing' : ''}</p>
      </div>

      {span === 'custom' && <div className="flex flex-wrap items-end gap-2 border-b border-border/70 bg-muted/30 p-3 sm:px-4" data-testid="panel-custom-range">
        <label><span className={miniLabel}>From (UTC)</span><input type="date" value={customDraft.from} onChange={(e) => setCustomDraft((d) => ({ ...d, from: e.target.value }))} className={`${control} w-40`} data-testid="input-custom-from" /></label>
        <label><span className={miniLabel}>To (UTC)</span><input type="date" value={customDraft.to} onChange={(e) => setCustomDraft((d) => ({ ...d, to: e.target.value }))} className={`${control} w-40`} data-testid="input-custom-to" /></label>
        <button type="button" onClick={applyCustom} className="h-9 rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground" data-testid="button-apply-custom">Apply range</button>
        <span className="text-[10px] text-muted-foreground">Up to {MAX_RANGE_DAYS} days.</span>
        {customError && <p role="alert" className="w-full text-[11px] font-semibold text-destructive" data-testid="text-custom-error">{customError}</p>}
      </div>}

      <div className="grid gap-2 border-b border-border/70 p-3 sm:grid-cols-3 sm:px-4 lg:grid-cols-6" data-testid="panel-calendar-filters">
        <label className="sm:col-span-3 lg:col-span-1"><span className={miniLabel}>Project / company</span><span className="relative block"><Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" /><input type="search" value={searchDraft} onChange={(e) => onSearch(e.target.value)} placeholder="Search" className={`${control} pl-8`} data-testid="input-calendar-search" /></span></label>
        <label><span className={miniLabel}>Status</span><select value={filters.status} onChange={(e) => setFilter('status', e.target.value as Filters['status'])} className={control} data-testid="select-calendar-status"><option value="">All statuses</option>{STATUS_ORDER.map((s) => <option key={s} value={s}>{STATUS_GROUP_TITLE[s]}</option>)}</select></label>
        <label><span className={miniLabel}>Network</span><select value={filters.network} onChange={(e) => setFilter('network', e.target.value)} disabled={networks.isLoading} className={control} data-testid="select-calendar-network"><option value="">{networks.isError ? 'Networks unavailable' : 'All networks'}</option>{networkNames.map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
        <label><span className={miniLabel}>Type</span><select value={filters.airdropType} onChange={(e) => setFilter('airdropType', e.target.value as Filters['airdropType'])} className={control} data-testid="select-calendar-type"><option value="">Testnet and mainnet</option><option value="testnet">Testnet</option><option value="mainnet">Mainnet</option></select></label>
        <label><span className={miniLabel}>Claim status</span><select value={filters.claimStatus} onChange={(e) => setFilter('claimStatus', e.target.value as Filters['claimStatus'])} className={control} data-testid="select-calendar-claim"><option value="">Any claim status</option>{(['live', 'not_started', 'closed'] as ClaimStatusKey[]).map((c) => <option key={c} value={c}>{CLAIM_LABEL[c]}</option>)}</select></label>
        <label><span className={miniLabel}>Date match</span><select value={filters.dateField} onChange={(e) => setFilter('dateField', e.target.value as DateField)} className={control} data-testid="select-calendar-datefield"><option value="overlap">Active in range</option><option value="starting">Starting in range</option><option value="ending">Ending in range</option></select></label>
          {activeFilterCount > 0 && <div className="flex items-center gap-2 sm:col-span-3 lg:col-span-6"><span className="font-mono text-[10px] text-muted-foreground">{activeFilterCount} filter{activeFilterCount > 1 ? 's' : ''} applied to calendar and rows</span><button type="button" onClick={() => { window.clearTimeout(searchTimer.current); setFilters(emptyFilters); setSearchDraft(''); setSelectedDate(null); }} className="text-[11px] font-bold text-primary hover:underline" data-testid="button-clear-filters">Clear filters</button></div>}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-3 pt-3 text-[10px] text-muted-foreground sm:px-4" aria-label="Legend" data-testid="calendar-legend">
        {STATUS_ORDER.map((s) => <span key={s} className="inline-flex items-center gap-1.5"><span className={`h-2 w-2 rounded-full ${STATUS_TONE[s].dot}`} />{STATUS_LABEL[s]}</span>)}
        <span className="inline-flex items-center gap-1"><ArrowRightToLine className="h-3 w-3" />Start date</span>
        <span className="inline-flex items-center gap-1"><Flag className="h-3 w-3" />End date</span>
        <span>Hover a name or tap the info button for details. Select a day number to filter the rows below.</span>
      </div>

      <div className="p-3 sm:p-4">
        {networks.isError && <QueryErrorNotice title="Blockchain filters could not load." error={networks.error} onRetry={() => networks.refetch()} />}
        {events.isError ? <QueryErrorNotice title="Calendar events could not load." error={events.error} onRetry={() => events.refetch()} />
          : <div className="overflow-x-auto" tabIndex={0} aria-label="Calendar grid, scroll horizontally on small screens" data-testid="calendar-scroll">
            {events.isLoading ? <div role="status" aria-label="Loading calendar" className="min-w-[760px] space-y-2"><div className="skeleton h-6 w-40 rounded-md" /><div className="grid grid-cols-7 gap-1">{Array.from({ length: 35 }, (_, i) => <div key={i} className="skeleton h-24 rounded-md" />)}</div></div>
              : <div className="space-y-6">
                {!events.data?.items.length && <p className="rounded-lg border border-dashed border-border bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground" data-testid="text-calendar-empty">No approved campaign starts or ends in this range with the current filters.</p>}
                {months.map((m) => <MonthGrid key={`${m.year}-${m.month}`} year={m.year} month={m.month} range={range} eventsByDate={eventsByDate} today={today} selectedDate={selectedDate} onSelectDate={(d) => setSelectedDate((cur) => cur === d ? null : d)} onShowMore={setMoreDate} openInfo={openInfo} setOpenInfo={setOpenInfo} />)}
              </div>}
          </div>}
      </div>
    </div>

    <div className="mt-5 space-y-3" data-testid="section-calendar-rows">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-display text-lg font-bold">Campaigns in view</h3>
        {selectedDate ? <span className="inline-flex items-center gap-2 rounded-full bg-primary/10 px-3 py-1 text-[11px] font-semibold text-primary" data-testid="text-selected-date">Showing {fmtDate(selectedDate)} only<button type="button" onClick={() => setSelectedDate(null)} aria-label="Clear selected date" className="rounded-full hover:bg-primary/15" data-testid="button-clear-date"><X className="h-3.5 w-3.5" /></button></span> : <span className="font-mono text-[10px] text-muted-foreground">{rangeLabel}</span>}
      </div>
      {groups.map((status) => <StatusGroup key={status} status={status} params={rowParams} dateField={filters.dateField} />)}
    </div>

    {moreDate && <DayEventsDialog date={moreDate} events={eventsByDate.get(moreDate) ?? []} onClose={() => setMoreDate(null)} />}
  </section>;
}
