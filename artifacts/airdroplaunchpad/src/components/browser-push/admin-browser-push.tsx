import { useCallback, useEffect, useRef, useState } from 'react';
import { BarChart3, BellRing, FolderKanban, ImageIcon, Plus, Search, Settings2 } from 'lucide-react';
import {
  getGetAdminBrowserPushAnalyticsQueryKey,
  getGetAdminBrowserPushSettingsQueryKey,
  getListAdminBrowserPushCategoriesQueryKey,
  getListAdminBrowserPushNotificationsQueryKey,
  useGetAdminBrowserPushAnalytics,
  useGetAdminBrowserPushSettings,
  useListAdminBrowserPushCategories,
  useListAdminBrowserPushNotifications,
} from '@workspace/api-client-react';
import type {
  ListAdminBrowserPushNotificationsParams,
  ListAdminBrowserPushNotificationsSort,
  ListAdminBrowserPushNotificationsStatus,
} from '@workspace/api-client-react';
import { safeErrorDetails } from '@/lib/error-feedback';
import { AdminGuidance } from '@/components/admin-guidance';
import PushCategories from './push-categories';
import PushEditor from './push-editor';
import PushSettings from './push-settings';
import { audienceLabel, CountGrid, nf, pushDate, PushErrorPanel, StatusPill } from './push-shared';

type View = 'notifications' | 'categories' | 'stats' | 'settings';
interface Session { key: number; id: string | null }
const STATUS_FILTERS: { value: '' | ListAdminBrowserPushNotificationsStatus; label: string }[] = [
  { value: '', label: 'All active' },
  { value: 'draft', label: 'Draft' },
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'sending', label: 'Sending' },
  { value: 'sent', label: 'Sent' },
  { value: 'partial', label: 'Partially Delivered' },
  { value: 'failed', label: 'Failed' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'history', label: 'Past / History' },
  { value: 'archived', label: 'Archived' },
];

/** Admin > Browser Push Notifications. Lazy-loaded and kept mounted by the operations panel. */
export default function AdminBrowserPush() {
  const [view, setView] = useState<View>('notifications');
  const [statusFilter, setStatusFilter] = useState<'' | ListAdminBrowserPushNotificationsStatus>('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<ListAdminBrowserPushNotificationsSort>('newest');
  const [page, setPage] = useState(1);
  const [session, setSession] = useState<Session | null>(null);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;
  const nextKey = useRef(1);

  const settings = useGetAdminBrowserPushSettings({ query: { queryKey: getGetAdminBrowserPushSettingsQueryKey() } });
  const categories = useListAdminBrowserPushCategories({ query: { queryKey: getListAdminBrowserPushCategoriesQueryKey() } });
  const params: ListAdminBrowserPushNotificationsParams = {
    status: statusFilter || undefined,
    categoryId: categoryFilter || undefined,
    search: search.trim() || undefined,
    sort,
    page,
  };
  const list = useListAdminBrowserPushNotifications(params, { query: {
    queryKey: getListAdminBrowserPushNotificationsQueryKey(params),
    refetchInterval: (query) => query.state.data?.items.some((item) => item.status === 'sending') ? 8000 : false,
  } });
  const anySending = !!list.data?.items.some((item) => item.status === 'sending');
  const analytics = useGetAdminBrowserPushAnalytics({ query: {
    queryKey: getGetAdminBrowserPushAnalyticsQueryKey(),
    enabled: view === 'stats',
    refetchInterval: view === 'stats' && anySending ? 10_000 : false,
  } });

  useEffect(() => {
    const handler = (event: BeforeUnloadEvent) => { if (dirtyRef.current) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, []);

  const guard = useCallback((message: string) => !dirtyRef.current || window.confirm(message), []);
  const open = (id: string | null) => {
    if (session && id !== null && session.id === id) { setView('notifications'); return; }
    if (!guard('You have unsaved changes in the open notification. Leave without saving?')) return;
    setDirty(false); setSession({ key: nextKey.current++, id }); setCurrentId(id); setView('notifications');
  };
  const close = () => { if (!guard('Close and discard unsaved changes?')) return; setDirty(false); setSession(null); setCurrentId(null); };

  const s = settings.data;
  const sendBlockedReason = settings.isLoading ? 'Checking push settings…'
    : !s ? 'Push settings could not be confirmed, so sending is blocked. Retry from the Settings tab.'
      : !s.configured ? 'Browser push is not configured. Initialize keys in Settings before sending. Drafts can still be saved.'
        : !s.enabled ? 'Sending is disabled in Settings. Drafts and schedules can still be saved; enable sending to send.' : null;
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / Math.max(1, list.data.pageSize))) : 1;

  return <section className="overflow-hidden rounded-2xl border border-card-border bg-card shadow-sm" data-testid="section-admin-browser-push">
    <header className="relative overflow-hidden bg-[#17302f] text-[#eef3e4]">
      <div className="hero-grid pointer-events-none absolute inset-0" aria-hidden="true" />
      <div className="relative flex flex-wrap items-end justify-between gap-4 p-5 sm:px-6">
        <div>
          <p className="font-mono text-[9px] uppercase tracking-[.18em] text-[#d9dc7a]">Signal desk · browser push</p>
          <h3 className="font-display mt-1.5 text-2xl font-bold">Browser Push Notifications</h3>
          <p className="mt-1 max-w-xl text-xs leading-5 text-[#c9dbd5]">Draft, categorize, schedule, and dispatch announcements to opted-in browsers. Provider acceptance is not OS display confirmation.</p>
        </div>
        <span className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 font-mono text-[10px] ${sendBlockedReason ? 'border-white/15 bg-white/5 text-[#c9dbd5]' : 'border-[#ced14e]/40 bg-[#ced14e]/10 text-[#e6e89a]'}`} data-testid="status-push-config">
          <span className={`h-1.5 w-1.5 rounded-full ${sendBlockedReason ? 'bg-[#c9dbd5]/60' : 'bg-[#ced14e]'}`} />{!s ? 'Status unknown' : !s.configured ? 'Not configured' : s.enabled ? 'Sending enabled' : 'Sending disabled'}
        </span>
      </div>
      <nav aria-label="Browser push sections" className="relative flex gap-1 overflow-x-auto px-3 sm:px-5">
        {([
          ['notifications', 'Notifications', BellRing],
          ['stats', 'Dashboard', BarChart3],
          ['categories', 'Categories', FolderKanban],
          ['settings', 'Settings', Settings2],
        ] as const).map(([key, name, Icon]) => (
          <button key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)} className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-t-xl px-4 text-xs font-bold transition-colors ${view === key ? 'bg-card text-foreground' : 'text-[#c9dbd5] hover:text-white'}`} data-testid={`tab-push-${key}`}>
            <Icon className="h-3.5 w-3.5" />{name}{key === 'notifications' && dirty && <span className="blog-dirty-dot ml-1" aria-label="unsaved changes" />}
          </button>
        ))}
      </nav>
    </header>
    <div className="px-4 pt-4 sm:px-6">
      <AdminGuidance
        purpose="Compose, categorize, preview, schedule, and manage browser push notifications, delivery reports, and VAPID readiness."
        scope="Dispatches target eligible active subscriptions via Web Push; provider acceptance is tracked separately from browser display requests."
        confirm="Save drafts or schedules before sending. Global activation and sending require verified VAPID keys and explicit confirmation."
      />
    </div>

    <div className={view === 'notifications' ? 'grid min-h-[70vh] lg:grid-cols-[350px_minmax(0,1fr)]' : 'hidden'}>
      <div className="border-b border-border/70 lg:border-b-0 lg:border-r">
        <div className="space-y-2 border-b border-border/70 p-3">
          <div className="flex items-center gap-2">
            <label className="relative flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
              <input aria-label="Search notifications" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search title or message…" className="blog-input !min-h-9 w-full !py-1.5 !pl-8 text-xs" data-testid="input-push-search" />
            </label>
            <button type="button" onClick={() => open(null)} className="blog-btn-primary !min-h-9 shrink-0" data-testid="button-push-new"><Plus className="h-4 w-4" />New</button>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            <select aria-label="Filter by status" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value as typeof statusFilter); setPage(1); }} className="blog-input !min-h-8 !py-1 text-[11px]" data-testid="select-push-status">
              {STATUS_FILTERS.map((st) => <option key={st.value || 'all'} value={st.value}>{st.label}</option>)}
            </select>
            <select aria-label="Filter by category" value={categoryFilter} onChange={(e) => { setCategoryFilter(e.target.value); setPage(1); }} className="blog-input !min-h-8 !py-1 text-[11px]" data-testid="select-push-category-filter">
              <option value="">All categories</option>
              {categories.data?.items.map((cat) => <option key={cat.id} value={cat.id}>{cat.name}</option>)}
            </select>
            <select aria-label="Sort notifications" value={sort} onChange={(e) => { setSort(e.target.value as ListAdminBrowserPushNotificationsSort); setPage(1); }} className="blog-input !min-h-8 !py-1 text-[11px]" data-testid="select-push-sort">
              <option value="newest">Newest</option>
              <option value="oldest">Oldest</option>
              <option value="scheduled">Scheduled</option>
              <option value="title">Title A–Z</option>
            </select>
          </div>
        </div>
        {list.isLoading ? <div role="status" aria-label="Loading notifications" className="space-y-2 p-3">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-16 rounded-lg" />)}</div>
          : list.isError ? <div className="p-3"><PushErrorPanel title="Notification history could not load." detail={safeErrorDetails(list.error)} onRetry={() => list.refetch()} testId="error-push-list" /></div>
            : !list.data?.items.length ? <div className="px-5 py-12 text-center"><BellRing className="mx-auto h-6 w-6 text-primary/50" /><p className="mt-3 text-sm font-semibold">{statusFilter || categoryFilter || search ? 'No matching notifications' : 'No notifications yet'}</p><p className="mt-1 text-[11px] text-muted-foreground">Create a draft. Saving never sends.</p></div>
              : <ul className="divide-y divide-border/70">{list.data.items.map((item) => <li key={item.id}>
                <button type="button" onClick={() => open(item.id)} data-selected={currentId === item.id} className="blog-row w-full px-4 py-3 text-left hover:bg-secondary/40" data-testid={`row-push-${item.id}`}>
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5">
                      <StatusPill status={item.archivedAt ? 'archived' : item.status} />
                      {item.categoryName && <span className="truncate rounded bg-muted px-1.5 py-0.5 font-mono text-[8px] text-muted-foreground">{item.categoryName}</span>}
                    </div>
                    {item.mediaId && <ImageIcon className="h-3 w-3 text-muted-foreground" aria-label="Has media" />}
                  </div>
                  <p className="mt-1.5 line-clamp-1 text-sm font-semibold">{item.title}</p>
                  <p className="mt-0.5 font-mono text-[9px] text-muted-foreground">
                    {audienceLabel(item.audienceType)} · {item.status === 'scheduled' ? `Scheduled ${pushDate(item.scheduledAt)}` : item.queuedAt ? `Queued ${pushDate(item.queuedAt)} · ${nf(item.counts.accepted)}/${nf(item.counts.recipients)} accepted` : `Updated ${pushDate(item.updatedAt)}`}
                  </p>
                </button>
              </li>)}</ul>}
        {list.data && pages > 1 && <div className="flex items-center justify-between border-t border-border/70 px-3 py-2"><span className="text-[10px] text-muted-foreground">Page {page}/{pages} · {nf(list.data.total)}</span><div className="flex gap-1.5"><button type="button" className="blog-btn !min-h-8" disabled={page <= 1 || list.isFetching} onClick={() => setPage((p) => p - 1)} data-testid="button-push-prev">Prev</button><button type="button" className="blog-btn !min-h-8" disabled={page >= pages || list.isFetching} onClick={() => setPage((p) => p + 1)} data-testid="button-push-next">Next</button></div></div>}
      </div>
      <div className="min-w-0">
        {session ? <PushEditor key={session.key} initialId={session.id} sendBlockedReason={sendBlockedReason}
          onIdAssigned={setCurrentId} onDirtyChange={setDirty} onClose={close}
          onDeleted={() => { setDirty(false); setSession(null); setCurrentId(null); }} />
          : <div className="grid h-full min-h-[50vh] place-items-center p-8 text-center"><div className="max-w-sm">
            <span className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-[#ced14e]/25 text-[#17302f]"><BellRing className="h-7 w-7" /></span>
            <p className="font-display mt-5 text-xl font-bold">Pick a notification or draft a new one</p>
            <p className="mt-2 text-xs leading-5 text-muted-foreground">Choose a category and audience, preview desktop and mobile layouts, and save before sending or scheduling.</p>
            {sendBlockedReason && <p className="mt-3 rounded-lg bg-muted p-2 text-[11px] text-muted-foreground">{sendBlockedReason}</p>}
            <button type="button" onClick={() => open(null)} className="blog-btn-primary mt-5"><Plus className="h-4 w-4" />New notification</button>
          </div></div>}
      </div>
    </div>

    {view === 'categories' && <PushCategories onSelectCategory={(catId) => { setCategoryFilter(catId); setPage(1); setView('notifications'); }} />}

    {view === 'stats' && <div className="blog-panel-in space-y-5 p-5 sm:p-6" data-testid="section-push-stats">
      {analytics.isLoading ? <div role="status" aria-label="Loading push dashboard" className="grid gap-3 sm:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-20 rounded-xl" />)}</div>
        : analytics.isError || !analytics.data ? <PushErrorPanel title="Browser push dashboard could not load." detail={safeErrorDetails(analytics.error)} onRetry={() => analytics.refetch()} testId="error-push-stats" />
        : <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ['Active Subscriptions', analytics.data.activeSubscriptions, `${nf(analytics.data.totalSubscriptions)} total · ${nf(analytics.data.invalidSubscriptionsRemoved)} expired removed`],
              ['Linked Subscribed Users', analytics.data.totalSubscribedUsers, 'Signed-in accounts with an active browser subscription'],
              ['Notifications Created', analytics.data.notificationsCreated, `${nf(analytics.data.draftCount)} drafts · ${nf(analytics.data.scheduledCount)} scheduled`],
              ['Delivered / Active Sends', analytics.data.sentNotifications, `${nf(analytics.data.sendingCount)} sending · ${nf(analytics.data.failedCount)} failed · ${nf(analytics.data.archivedCount)} archived`],
            ].map(([label, value, sub]) => (
              <div key={String(label)} className="rounded-xl border border-border p-4">
                <p className="font-mono text-[9px] uppercase tracking-wide text-muted-foreground">{label}</p>
                <p className="mt-1 font-display text-2xl font-bold tabular-nums">{nf(Number(value))}</p>
                <p className="mt-1 text-[10px] text-muted-foreground">{sub}</p>
              </div>
            ))}
          </div>
          <CountGrid counts={analytics.data.counts} />
          <section className="rounded-xl border border-border p-4">
            <p className="text-xs font-bold">Recent notification activity</p>
            {!analytics.data.recentActivity.length ? <p className="mt-2 text-xs text-muted-foreground">No browser push activity recorded yet.</p> : (
              <ul className="mt-3 divide-y divide-border/70 text-xs">
                {analytics.data.recentActivity.map((item) => <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="font-mono text-[11px]">{item.action.replace(/^browser_push_/, '').replaceAll('_', ' ')}</span>
                  <span className="font-mono text-[10px] text-muted-foreground">{pushDate(item.createdAt)}</span>
                </li>)}
              </ul>
            )}
          </section>
          <p className="text-[10px] text-muted-foreground">Updated {pushDate(analytics.data.generatedAt)}. All counts come from PostgreSQL records; provider acceptance is not OS display confirmation.</p>
        </>}
    </div>}

    {view === 'settings' && <PushSettings settings={s} loading={settings.isLoading} error={settings.error} onRetry={() => settings.refetch()} />}
  </section>;
}
