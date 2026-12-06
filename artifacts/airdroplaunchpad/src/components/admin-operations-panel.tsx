import { lazy, Suspense, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, ArrowDown, ArrowUp, Check, Copy, Download, LifeBuoy, ListOrdered, LoaderCircle, Search, Settings2, Shield, Users } from 'lucide-react';
import {
  getGetAdminOverviewQueryKey, getGetAdminCampaignReportQueryKey, getGetAdminCampaignOrderQueryKey,
  getListAdminUsersQueryKey, getGetAdminFooterSettingsQueryKey, getGetPublicFooterSettingsQueryKey, getListPublicProjectsQueryKey,
  useGetAdminOverview, useGetAdminCampaignReport, useListAdminUsers, useUpdateAdminUserStatus,
  useUpdateAdminUserRole, useGetAdminCampaignOrder, useUpdateAdminCampaignOrder,
  useGetAdminFooterSettings, useUpdateAdminFooterSettings,
} from '@workspace/api-client-react';
import type { AdminCampaignOrderItem, AdminUser, FooterSettingsInput, FooterSocialLinkPlatform, ListAdminUsersParams } from '@workspace/api-client-react';
import SupportInbox from '@/components/support-inbox';
import AdminAnnouncementsPanel from '@/components/admin-announcements-panel';
import AdminCalendarPanel from '@/components/admin-calendar-panel';
import AdminRunningNewsPanel from '@/components/admin-running-news-panel';
import { AdminPlatformAnalytics } from '@/components/platform-analytics';
import QueryErrorNotice from '@/components/query-error-notice';
import { safeErrorDetails } from '@/lib/error-feedback';

const BlogManagement = lazy(() => import('@/components/blog/blog-management'));
const AdminBrowserPush = lazy(() => import('@/components/browser-push/admin-browser-push'));
const box = 'rounded-2xl border border-card-border bg-card shadow-sm';
const control = 'w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring';
const fmt = (value: number) => new Intl.NumberFormat().format(value);
const date = (value?: string | null) => value ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : '—';
const USER_PAGE_SIZE = 25;
const label = (value: string) => value.replaceAll('_', ' ');
const errorText = (error: unknown) => safeErrorDetails(error);
const socialPlatforms: FooterSocialLinkPlatform[] = ['telegram', 'x', 'discord', 'instagram', 'facebook', 'youtube', 'medium', 'linkedin'];
type AdminTab = 'overview' | 'users' | 'campaigns' | 'support' | 'announcements' | 'footer' | 'running-news' | 'calendar' | 'reporting' | 'blog' | 'browser-push';

function downloadCsv(name: string, headers: string[], rows: (string | number | null)[][]) {
  const escape = (value: string | number | null) => {
    const raw = String(value ?? '');
    const safe = typeof value === 'string' && /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  const content = [headers, ...rows].map((row) => row.map(escape).join(',')).join('\r\n');
  const blob = new Blob([`\uFEFF${content}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function AdminOperationsPanel() {
  const client = useQueryClient();
  const [tab, setTab] = useState<AdminTab>('overview');
  const [blogMounted, setBlogMounted] = useState(false);
  const [pushMounted, setPushMounted] = useState(false);
  const overview = useGetAdminOverview({ query: { queryKey: getGetAdminOverviewQueryKey(), refetchInterval: 30_000 } });
  const report = useGetAdminCampaignReport({ query: { queryKey: getGetAdminCampaignReportQueryKey() } });
  const orderQuery = useGetAdminCampaignOrder({ query: { queryKey: getGetAdminCampaignOrderQueryKey() } });
  const [feedback, setFeedback] = useState('');
  const [feedbackError, setFeedbackError] = useState('');
  const [search, setSearch] = useState('');
  const [role, setRole] = useState<ListAdminUsersParams['role'] | ''>('');
  const [status, setStatus] = useState<ListAdminUsersParams['status'] | ''>('');
  const [page, setPage] = useState(1);
  const params = useMemo<ListAdminUsersParams>(() => ({ search: search.trim() || undefined, role: role || undefined, status: status || undefined, page, pageSize: USER_PAGE_SIZE }), [search, role, status, page]);
  const users = useListAdminUsers(params, { query: { queryKey: getListAdminUsersQueryKey(params) } });
  const [orderMode, setOrderMode] = useState<'automatic' | 'manual' | null>(null);
  const [orderItems, setOrderItems] = useState<AdminCampaignOrderItem[] | null>(null);
  const [footerDraft, setFooterDraft] = useState<FooterSettingsInput | null>(null);
  const [footerStatus, setFooterStatus] = useState('');
  const [footerError, setFooterError] = useState('');
  const [copiedError, setCopiedError] = useState(false);
  const updateStatus = useUpdateAdminUserStatus({ mutation: {
    onSuccess: async (_result, variables) => {
      await Promise.all([
        client.invalidateQueries({ queryKey: getListAdminUsersQueryKey() }),
        client.invalidateQueries({ queryKey: getGetAdminOverviewQueryKey() }),
      ]);
      setFeedback(`Account ${variables.data.status === 'active' ? 'reactivated' : 'suspended'}.`);
    },
    onError: (error) => { setFeedback('Account status could not be changed.'); setFeedbackError(errorText(error)); },
  } });
  const updateRole = useUpdateAdminUserRole({ mutation: {
    onSuccess: async (_result, variables) => {
      await Promise.all([
        client.invalidateQueries({ queryKey: getListAdminUsersQueryKey() }),
        client.invalidateQueries({ queryKey: getGetAdminOverviewQueryKey() }),
      ]);
      setFeedback(`Role updated to ${label(variables.data.role)}.`);
    },
    onError: (error) => { setFeedback('Role could not be updated.'); setFeedbackError(errorText(error)); },
  } });
  const orderSave = useUpdateAdminCampaignOrder({ mutation: {
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: getGetAdminCampaignOrderQueryKey() });
      await client.invalidateQueries({ queryKey: getListPublicProjectsQueryKey() });
      setOrderItems(null);
      setOrderMode(null);
      setFeedback('Campaign order saved with the complete campaign list.');
    },
    onError: (error) => { setFeedback('Campaign order could not be saved. The last confirmed order remains active.'); setFeedbackError(errorText(error)); },
  } });
  const footer = useGetAdminFooterSettings({ query: { queryKey: getGetAdminFooterSettingsQueryKey() } });
  const footerSave = useUpdateAdminFooterSettings({ mutation: {
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: getGetAdminFooterSettingsQueryKey() }),
        client.invalidateQueries({ queryKey: getGetPublicFooterSettingsQueryKey() }),
      ]);
      setFooterDraft(null);
      setFooterError('');
      setFooterStatus('Footer settings saved and published.');
    },
    onError: (error) => { setFooterStatus('Footer settings could not be saved. Your edits remain available.'); setFooterError(errorText(error)); },
  } });

  const toggleUser = async (user: AdminUser) => {
    if (!window.confirm(`${user.status === 'active' ? 'Suspend' : 'Reactivate'} ${user.email ?? 'this account'}?`)) return;
    setFeedbackError('');
    const next = user.status === 'active' ? 'suspended' : 'active';
    updateStatus.mutate({ userId: user.clerkUserId, data: { status: next } });
  };
  const changeRole = (user: AdminUser, next: 'user' | 'admin') => {
    if (next === 'admin' && (user.status !== 'active' || !user.emailVerified)) {
      setFeedback('Only active, email-verified accounts can be promoted to Admin.');
      return;
    }
    if (!window.confirm(`Change ${user.email ?? 'this account'} to ${label(next)}?`)) return;
    setFeedbackError('');
    updateRole.mutate({ userId: user.clerkUserId, data: { role: next } });
  };

  const currentOrder = orderQuery.data;
  const visibleItems = orderItems ?? currentOrder?.items ?? [];
  const currentMode = orderMode ?? currentOrder?.mode ?? 'automatic';
  const moveItem = (index: number, direction: -1 | 1) => {
    const next = [...visibleItems];
    const destination = index + direction;
    if (destination < 0 || destination >= next.length) return;
    [next[index], next[destination]] = [next[destination], next[index]];
    setOrderItems(next);
    setOrderMode('manual');
  };
  const saveOrder = () => {
    setFeedbackError('');
    orderSave.mutate({ data: { mode: currentMode, orderedCampaignIds: visibleItems.map((item) => item.campaignId) } });
  };
  const beginFooterEdit = () => {
    if (footer.data) {
      setFooterDraft({
        socialLinks: footer.data.socialLinks.map((item) => ({ ...item })),
        telegramSupportUrl: footer.data.telegramSupportUrl,
        telegramChannelUrl: footer.data.telegramChannelUrl,
        telegramGroupUrl: footer.data.telegramGroupUrl,
        supportEmail: footer.data.supportEmail,
        footerText: footer.data.footerText,
      });
      setFooterStatus('');
      setFooterError('');
    }
  };
  const saveFooter = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!footerDraft) return;
    footerSave.mutate({ data: footerDraft });
  };
  const setFooterSocial = (index: number, key: 'platform' | 'url', value: string) => setFooterDraft((draft) => draft ? {
    ...draft,
    socialLinks: draft.socialLinks.map((item, itemIndex) => itemIndex === index ? { ...item, [key]: value } as typeof item : item),
  } : null);
  const copyError = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedError(true);
      window.setTimeout(() => setCopiedError(false), 1500);
    } catch {
      setFeedbackError(`${value}\nClipboard access failed. Select and copy this message manually.`);
    }
  };

  const metrics = overview.data ? [
    ['Registered users', overview.data.registeredUsers], ['Active accounts', overview.data.activeUsers], ['Suspended', overview.data.suspendedUsers],
    ['Project owners', overview.data.projectOwners], ['Pending owner requests', overview.data.pendingOwnerRequests],
    ['Projects in review', overview.data.projectsPendingReview], ['Approved projects', overview.data.approvedProjects],
    ['Campaigns in review', overview.data.campaignsPendingReview], ['Active campaigns', overview.data.activeCampaigns],
    ['Upcoming campaigns', overview.data.upcomingCampaigns], ['Completed campaigns', overview.data.completedCampaigns],
    ['Claim attempts', overview.data.claimAttempts], ['Verified claims', overview.data.verifiedClaims],
    ['Referral rewards accrued', overview.data.referralRewardsAccrued], ['Open support', overview.data.openSupportConversations],
  ] : [];
  const activeErrors = tab === 'overview'
    ? [
      ...(overview.isError ? [{ title: 'Platform analytics could not load.', error: overview.error, retry: () => overview.refetch() }] : []),
      ...(report.isError ? [{ title: 'Campaign report could not load.', error: report.error, retry: () => report.refetch() }] : []),
    ]
    : tab === 'users' && users.isError
      ? [{ title: 'User accounts could not load.', error: users.error, retry: () => users.refetch() }]
      : tab === 'campaigns' && orderQuery.isError
        ? [{ title: 'Campaign ordering could not load.', error: orderQuery.error, retry: () => orderQuery.refetch() }]
        : tab === 'footer' && footer.isError
          ? [{ title: 'Footer settings could not load.', error: footer.error, retry: () => footer.refetch() }]
          : [];

  return <div className="mt-8 space-y-5" data-testid="section-admin-operations">
    <header className="overflow-hidden rounded-2xl bg-[#173f45] text-[#f3f4e8]">
      <div className="grid-field relative flex flex-wrap items-end justify-between gap-5 p-6 sm:p-8">
        <div><p className="font-mono text-[10px] uppercase tracking-[.18em] text-[#b2d3c9]">Airdrop Launchpad / platform operations</p><h2 className="font-display mt-2 text-3xl font-bold">Control room</h2><p className="mt-2 max-w-2xl text-sm leading-6 text-[#d1e1d9]">Operational data, account permissions, campaign ordering and member support — sourced from the platform, not estimates.</p></div>
        <span className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 font-mono text-[10px] text-[#d1e1d9]"><Shield className="h-4 w-4" />Admin permissions apply</span>
      </div>
    </header>
    <nav aria-label="Admin operations" className="flex gap-2 overflow-x-auto border-b border-border/80 pb-3">
      {([['overview', 'Analytics'], ['reporting', 'Platform reporting'], ['users', 'Accounts'], ['campaigns', 'Campaign order'], ['support', 'Support queue'], ['announcements', 'Dashboard notices'], ['footer', 'Footer settings'], ['running-news', 'Running News Bar'], ['calendar', 'Airdrop Calendar'], ['blog', 'Blog Management'], ['browser-push', 'Browser Push Notifications']] as [AdminTab, string][]).map(([key, name]) => <button key={key} type="button" aria-pressed={tab === key} onClick={() => { if (key === 'blog') setBlogMounted(true); if (key === 'browser-push') setPushMounted(true); setTab(key); setFeedback(''); }} className={`min-h-10 shrink-0 rounded-lg px-3.5 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${tab === key ? 'bg-primary text-primary-foreground' : 'border border-border bg-card text-muted-foreground hover:bg-secondary'}`} data-testid={`button-admin-tab-${key}`}>{name}</button>)}
    </nav>
    {activeErrors.map((item) => <QueryErrorNotice key={item.title} title={item.title} error={item.error} onRetry={item.retry} />)}

    {tab === 'reporting' && <AdminPlatformAnalytics />}
    {blogMounted && <div hidden={tab !== 'blog'}><Suspense fallback={<div role="status" aria-label="Loading blog management" className="skeleton h-[60vh] rounded-2xl" />}><BlogManagement /></Suspense></div>}
    {pushMounted && <div hidden={tab !== 'browser-push'}><Suspense fallback={<div role="status" aria-label="Loading browser push notifications" className="skeleton h-[60vh] rounded-2xl" />}><AdminBrowserPush /></Suspense></div>}
    {tab === 'overview' && <section className={box}>
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border/70 p-5 sm:px-6"><div><p className="font-mono text-[9px] uppercase tracking-[.15em] text-primary">Platform telemetry</p><h3 className="font-display mt-1 text-xl font-bold">Operational overview</h3></div><div className="flex flex-wrap items-center gap-3"><button type="button" onClick={() => report.data && downloadCsv('airdrop-launchpad-campaign-report.csv', ['Campaign ID','Project','Campaign','Approval','Status','Network','Token','Participants','Task completions','Claim attempts','Verified claims','Task rewards allocated','Referral accrued','Referral undistributed','Deposited tokens','Allocated tokens','Distributed tokens','Reserved tokens','Remaining tokens','Balance status','Gas funding status','Last checked'], report.data.items.map((row) => [row.campaignId,row.projectName,row.campaignName,row.approvalStatus,row.campaignStatus,row.network,row.tokenSymbol,row.participants,row.taskCompletions,row.claimAttempts,row.verifiedClaims,row.taskRewardsAllocated,row.referralRewardsAccrued,row.referralRewardsUndistributed,row.totalDepositedTokens,row.totalAllocatedTokens,row.totalDistributedTokens,row.reservedTokens,row.remainingTokens,row.balanceStatus,row.gasFundingStatus,row.lastCheckedAt]))} disabled={!report.data || report.isLoading} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-border px-3 text-xs font-semibold hover:bg-secondary disabled:opacity-50" data-testid="button-export-campaign-report"><Download className="h-3.5 w-3.5" />Export campaign rows</button><span className="font-mono text-[9px] text-muted-foreground">As of {date(overview.data?.generatedAt)}</span></div></div>
      {overview.isLoading ? <div role="status" className="grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-3"><div className="skeleton h-20 rounded-xl" /><div className="skeleton h-20 rounded-xl" /><div className="skeleton h-20 rounded-xl" /></div>
        : overview.isError ? <div role="alert" className="p-6 text-sm text-destructive">Platform analytics could not load. <button onClick={() => overview.refetch()} className="font-semibold underline">Retry</button></div>
          : <><div className="grid gap-px bg-border/70 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">{metrics.map(([name, value]) => <div key={String(name)} className="bg-card px-5 py-4"><p className="text-[10px] text-muted-foreground">{name}</p><p className="mt-1 font-mono text-2xl font-semibold tracking-tight">{fmt(Number(value))}</p></div>)}</div>
            <div className="border-t border-border/70 p-5 sm:px-6"><div className="flex flex-wrap items-end justify-between gap-3"><div><p className="font-mono text-[9px] uppercase tracking-[.14em] text-primary">Campaign performance</p><h4 className="font-display mt-1 text-lg font-bold">Actual campaign rows</h4><p className="mt-1 text-[11px] leading-5 text-muted-foreground">Null chain values mean not configured or unknown. Status fields are reported as supplied; they are not independently verified on-chain.</p></div><span className="font-mono text-[10px] text-muted-foreground">{report.data?.items.length ?? 0} rows · generated {date(report.data?.generatedAt)}</span></div>
              {report.isLoading ? <div role="status" className="mt-4 space-y-2"><div className="skeleton h-12 rounded-lg" /><div className="skeleton h-12 rounded-lg" /></div> : report.isError ? <div role="alert" className="mt-4 text-sm text-destructive">Campaign report could not load. <button onClick={() => report.refetch()} className="underline">Retry</button></div> : !report.data?.items.length ? <p className="mt-4 rounded-lg bg-muted/50 p-4 text-sm text-muted-foreground">No campaign report rows are available.</p> : <div className="mt-4 overflow-x-auto rounded-xl border border-border"><table className="w-full min-w-[920px] text-left text-xs"><thead className="bg-muted/60 font-mono text-[9px] uppercase text-muted-foreground"><tr>{['Project / campaign','Approval · status','Network','People','Completions','Claims','Rewards allocated','Referral accrued','Balance status','Gas','Last checked'].map((cell) => <th key={cell} className="px-3 py-3 font-medium">{cell}</th>)}</tr></thead><tbody className="divide-y divide-border/70">{report.data.items.map((item) => <tr key={item.campaignId} className="align-top"><td className="px-3 py-3"><p className="font-semibold">{item.projectName}</p><p className="mt-1 text-muted-foreground">{item.campaignName} · {item.tokenSymbol}</p></td><td className="px-3 py-3">{label(item.approvalStatus)}<p className="mt-1 text-muted-foreground">{label(item.campaignStatus)}</p></td><td className="px-3 py-3">{item.network}</td><td className="px-3 py-3 font-mono">{fmt(item.participants)}</td><td className="px-3 py-3 font-mono">{fmt(item.taskCompletions)}</td><td className="px-3 py-3 font-mono">{fmt(item.claimAttempts)} / {fmt(item.verifiedClaims)} verified</td><td className="px-3 py-3 font-mono">{item.taskRewardsAllocated}</td><td className="px-3 py-3 font-mono">{item.referralRewardsAccrued}<p className="mt-1 text-muted-foreground">Undistributed {item.referralRewardsUndistributed}</p></td><td className="px-3 py-3">{label(item.balanceStatus)}{item.totalDepositedTokens === null && <p className="mt-1 text-[9px] text-muted-foreground">Deposit unknown</p>}</td><td className="px-3 py-3">{label(item.gasFundingStatus)}</td><td className="px-3 py-3 text-muted-foreground">{date(item.lastCheckedAt)}</td></tr>)}</tbody></table></div>}
             </div></>}
      {report.data?.items.length ? <details className="border-t border-border/70 p-5 sm:px-6"><summary className="cursor-pointer text-xs font-semibold">Campaign funding and balance details</summary><div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{report.data.items.map((item) => <article key={item.campaignId} className="rounded-xl border border-border/70 bg-background/60 p-3"><p className="truncate text-xs font-semibold">{item.projectName} / {item.campaignName}</p><p className="mt-1 font-mono text-[9px] text-muted-foreground">{item.tokenSymbol} · {label(item.balanceStatus)} · gas {label(item.gasFundingStatus)}</p><dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-[10px]"><dt className="text-muted-foreground">Deposited</dt><dd className="text-right font-mono">{item.totalDepositedTokens ?? '—'}</dd><dt className="text-muted-foreground">Allocated</dt><dd className="text-right font-mono">{item.totalAllocatedTokens ?? '—'}</dd><dt className="text-muted-foreground">Distributed</dt><dd className="text-right font-mono">{item.totalDistributedTokens ?? '—'}</dd><dt className="text-muted-foreground">Reserved</dt><dd className="text-right font-mono">{item.reservedTokens ?? '—'}</dd><dt className="text-muted-foreground">Remaining</dt><dd className="text-right font-mono">{item.remainingTokens ?? '—'}</dd></dl></article>)}</div></details> : null}
    </section>}

    {tab === 'users' && <section className={box}>
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border/70 p-5 sm:px-6"><div><p className="font-mono text-[9px] uppercase tracking-[.15em] text-primary">Account registry</p><h3 className="font-display mt-1 text-xl font-bold">User controls</h3><p className="mt-1 text-xs text-muted-foreground">Role grants are constrained by the existing review and verification rules.</p></div><p className="font-mono text-[10px] text-muted-foreground">{users.data ? `${fmt(users.data.total)} accounts · page ${users.data.page}` : '—'}</p></div>
       <div className="grid gap-2 border-b border-border/70 p-4 sm:grid-cols-[1fr_auto_auto] sm:p-5"><label className="relative"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><input aria-label="Search accounts" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Search by email or account ID" className={`${control} pl-9`} data-testid="input-admin-user-search" /></label><select aria-label="Filter by role" value={role} onChange={(event) => { setRole(event.target.value as typeof role); setPage(1); }} className={`${control} sm:w-48`}><option value="">All roles</option>{['user','project_owner','admin','super_admin'].map((item) => <option key={item} value={item}>{label(item)}</option>)}</select><select aria-label="Filter by account status" value={status} onChange={(event) => { setStatus(event.target.value as typeof status); setPage(1); }} className={`${control} sm:w-40`}><option value="">All statuses</option><option value="active">Active</option><option value="suspended">Suspended</option></select></div>
      {users.isLoading ? <div role="status" className="space-y-2 p-5"><div className="skeleton h-16 rounded-lg" /><div className="skeleton h-16 rounded-lg" /></div> : users.isError ? <div role="alert" className="p-6 text-sm text-destructive">User accounts could not load. <button onClick={() => users.refetch()} className="font-semibold underline">Retry</button></div> : !users.data?.items.length ? <div className="grid justify-items-center px-6 py-12 text-center"><Users className="h-7 w-7 text-primary/60" /><p className="mt-3 text-sm font-semibold">No matching accounts</p><p className="mt-1 text-xs text-muted-foreground">Adjust the filters to search the registered user list.</p></div> : <div className="divide-y divide-border/70">{users.data.items.map((user) => <article key={user.clerkUserId} className="grid gap-3 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:p-5" data-testid={`admin-user-${user.clerkUserId}`}><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h4 className="break-all text-sm font-bold">{user.email ?? 'Email unavailable'}</h4><span className={`rounded-full px-2 py-1 font-mono text-[9px] uppercase ${user.status === 'active' ? 'bg-emerald-50 text-emerald-900' : 'bg-rose-50 text-rose-900'}`}>{user.status}</span><span className="rounded-full bg-muted px-2 py-1 font-mono text-[9px] uppercase">{label(user.role)}</span></div><p className="mt-1 text-[10px] text-muted-foreground">{user.countryName ?? 'Country unavailable'} · Joined {date(user.createdAt)} · Email {user.emailVerified ? 'verified' : 'not verified'} · Marketing {user.marketingSubscribed ? 'subscribed' : 'not subscribed'}</p><p className="mt-1 break-all font-mono text-[9px] text-muted-foreground">{user.clerkUserId}</p></div><div className="flex flex-wrap gap-2">
         {user.canManageRole && <div className="flex flex-wrap items-center gap-2"><select aria-label={`Change role for ${user.email ?? user.clerkUserId}`} value={user.role} disabled={updateRole.isPending} onChange={(event) => changeRole(user, event.target.value as 'user' | 'admin')} className="min-h-9 rounded-lg border border-border bg-background px-2 text-xs disabled:opacity-60" data-testid={`select-user-role-${user.clerkUserId}`}><option value="user">User</option><option value="project_owner" disabled>Project Owner · use approval review</option><option value="admin" disabled={user.status !== 'active' || !user.emailVerified}>Admin</option></select>{updateRole.isPending && <span role="status" className="inline-flex items-center gap-1 text-[10px] text-muted-foreground"><LoaderCircle className="h-3 w-3 animate-spin" />Updating role…</span>}</div>}
         {user.role !== 'admin' && user.role !== 'super_admin' && <button type="button" onClick={() => void toggleUser(user)} disabled={updateStatus.isPending} aria-busy={updateStatus.isPending} className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold disabled:opacity-50 ${user.status === 'active' ? 'border border-rose-200 text-rose-800 hover:bg-rose-50' : 'bg-primary text-primary-foreground hover:bg-primary/90'}`} data-testid={`button-user-status-${user.clerkUserId}`}>{updateStatus.isPending && <LoaderCircle className="h-3 w-3 animate-spin" />}{updateStatus.isPending ? 'Updating…' : user.status === 'active' ? 'Suspend' : 'Reactivate'}</button>}
         {user.role === 'admin' && user.canManageRole && <button type="button" onClick={() => void toggleUser(user)} disabled={updateStatus.isPending} aria-busy={updateStatus.isPending} className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold disabled:opacity-50 ${user.status === 'active' ? 'border border-rose-200 text-rose-800 hover:bg-rose-50' : 'bg-primary text-primary-foreground hover:bg-primary/90'}`} data-testid={`button-user-status-${user.clerkUserId}`}>{updateStatus.isPending && <LoaderCircle className="h-3 w-3 animate-spin" />}{updateStatus.isPending ? 'Updating…' : user.status === 'active' ? 'Suspend Admin' : 'Reactivate Admin'}</button>}
       </div></article>)}</div>}
       {users.data && users.data.total > USER_PAGE_SIZE && <div className="flex items-center justify-between border-t border-border/70 px-5 py-3"><p className="text-[10px] text-muted-foreground">Showing {(page - 1) * USER_PAGE_SIZE + 1}–{Math.min(page * USER_PAGE_SIZE, users.data.total)} of {fmt(users.data.total)} accounts</p><div className="flex gap-2"><button type="button" onClick={() => setPage((current) => Math.max(1, current - 1))} disabled={page <= 1 || users.isFetching} className="min-h-9 rounded-lg border border-border px-3 text-xs font-semibold disabled:opacity-40">Previous</button><button type="button" onClick={() => setPage((current) => Math.min(Math.ceil(users.data!.total / USER_PAGE_SIZE), current + 1))} disabled={page * USER_PAGE_SIZE >= users.data.total || users.isFetching} className="min-h-9 rounded-lg border border-border px-3 text-xs font-semibold disabled:opacity-40">Next</button></div></div>}
    </section>}

    {tab === 'campaigns' && <section className={box}>
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border/70 p-5 sm:px-6"><div><p className="font-mono text-[9px] uppercase tracking-[.15em] text-primary">Discovery listing sequence</p><h3 className="font-display mt-1 text-xl font-bold">Campaign sorting</h3><p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">Automatic mode follows earlier listing date, then greater token benefit. Manual mode saves one complete ordered campaign list.</p></div><span className="inline-flex items-center gap-2 rounded-full bg-muted px-3 py-1.5 font-mono text-[10px]"><ListOrdered className="h-3.5 w-3.5" />{orderQuery.data?.items.length ?? 0} campaigns</span></div>
      {orderQuery.isLoading ? <div role="status" className="space-y-2 p-5"><div className="skeleton h-16 rounded-lg" /><div className="skeleton h-16 rounded-lg" /></div> : orderQuery.isError ? <div role="alert" className="p-6 text-sm text-destructive">Campaign order could not load. <button onClick={() => orderQuery.refetch()} className="font-semibold underline">Retry</button></div> : <><div className="flex flex-wrap items-center gap-2 p-4 sm:px-5"><button type="button" onClick={() => { setOrderMode('automatic'); setOrderItems(null); }} aria-pressed={currentMode === 'automatic'} className={`rounded-lg px-3 py-2 text-xs font-semibold ${currentMode === 'automatic' ? 'bg-primary text-primary-foreground' : 'border border-border hover:bg-secondary'}`}>Automatic order</button><button type="button" onClick={() => { setOrderMode('manual'); setOrderItems([...visibleItems]); }} aria-pressed={currentMode === 'manual'} className={`rounded-lg px-3 py-2 text-xs font-semibold ${currentMode === 'manual' ? 'bg-primary text-primary-foreground' : 'border border-border hover:bg-secondary'}`}>Manual order</button><span className="ml-auto text-[10px] text-muted-foreground">Reward priority reflects configured token benefit.</span></div>
        {!visibleItems.length ? <p className="px-5 py-10 text-center text-sm text-muted-foreground">No campaign order records are available.</p> : <ol className="divide-y divide-border/70 border-y border-border/70">{visibleItems.map((item, index) => <li key={item.campaignId} className="flex items-center gap-3 px-4 py-3 sm:px-5" data-testid={`campaign-order-${item.campaignId}`}><span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-muted font-mono text-xs">{index + 1}</span><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{item.projectName} <span className="font-normal text-muted-foreground">/ {item.campaignName}</span></p><p className="mt-1 truncate font-mono text-[9px] text-muted-foreground">{item.network} · {item.tokenSymbol} · {label(item.status)} · Listed {date(item.listedAt)} · Benefit {item.rewardPriority}</p></div>{currentMode === 'manual' && <div className="flex gap-1"><button type="button" aria-label={`Move ${item.campaignName} up`} onClick={() => moveItem(index, -1)} disabled={index === 0} className="grid h-9 w-9 place-items-center rounded-lg border border-border hover:bg-secondary disabled:opacity-30"><ArrowUp className="h-4 w-4" /></button><button type="button" aria-label={`Move ${item.campaignName} down`} onClick={() => moveItem(index, 1)} disabled={index === visibleItems.length - 1} className="grid h-9 w-9 place-items-center rounded-lg border border-border hover:bg-secondary disabled:opacity-30"><ArrowDown className="h-4 w-4" /></button></div>}</li>)}</ol>}
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:px-5"><p className="text-[10px] text-muted-foreground">The complete list is submitted on save, including campaigns outside the current viewport.</p><button type="button" onClick={saveOrder} disabled={!orderQuery.data || orderSave.isPending || (currentMode === orderQuery.data.mode && !orderItems)} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-xs font-bold text-primary-foreground disabled:opacity-45" data-testid="button-save-campaign-order"><Check className="h-4 w-4" />{orderSave.isPending ? 'Saving order…' : 'Save complete order'}</button></div>
      </>}
    </section>}

    {tab === 'support' && <SupportInbox admin />}

    {tab === 'announcements' && <AdminAnnouncementsPanel />}

    {tab === 'running-news' && <AdminRunningNewsPanel />}

    {tab === 'calendar' && <AdminCalendarPanel />}

    {tab === 'footer' && <section className={box}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 p-5 sm:px-6"><div><p className="font-mono text-[9px] uppercase tracking-[.15em] text-primary">Public homepage</p><h3 className="font-display mt-1 text-xl font-bold">Footer settings</h3><p className="mt-1 text-xs text-muted-foreground">Social links are only shown when returned by the validated public settings API.</p></div>{!footerDraft && footer.data && <button type="button" onClick={beginFooterEdit} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-border px-3 text-xs font-semibold hover:bg-secondary"><Settings2 className="h-4 w-4" />Edit footer</button>}</div>
      {footer.isLoading ? <div role="status" className="space-y-2 p-5"><div className="skeleton h-14 rounded-lg" /><div className="skeleton h-14 rounded-lg" /></div> : footer.isError ? <div role="alert" className="p-6 text-sm text-destructive">Footer settings could not load. <button onClick={() => footer.refetch()} className="underline">Retry</button></div> : footerDraft ? <form onSubmit={saveFooter} className="space-y-5 p-5 sm:p-6">
        <div><div className="mb-3 flex items-center justify-between gap-3"><div><h4 className="text-sm font-bold">Social links</h4><p className="text-[10px] text-muted-foreground">Only configured, validated links will appear publicly.</p></div><button type="button" onClick={() => setFooterDraft((draft) => draft && draft.socialLinks.length < 8 ? { ...draft, socialLinks: [...draft.socialLinks, { platform: 'telegram', url: '' }] } : draft)} disabled={footerDraft.socialLinks.length >= 8} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary disabled:opacity-40">Add social link</button></div>
          {footerDraft.socialLinks.map((link, index) => <div key={index} className="mb-2 grid gap-2 sm:grid-cols-[180px_1fr_auto]"><label className="sr-only" htmlFor={`footer-platform-${index}`}>Platform</label><select id={`footer-platform-${index}`} value={link.platform} onChange={(event) => setFooterSocial(index, 'platform', event.target.value)} className={control}>{socialPlatforms.map((platform) => <option key={platform} value={platform}>{label(platform)}</option>)}</select><label className="sr-only" htmlFor={`footer-url-${index}`}>Social URL</label><input id={`footer-url-${index}`} type="url" required maxLength={2048} value={link.url} onChange={(event) => setFooterSocial(index, 'url', event.target.value)} placeholder="https://" className={control} /><button type="button" onClick={() => setFooterDraft((draft) => draft ? { ...draft, socialLinks: draft.socialLinks.filter((_, itemIndex) => itemIndex !== index) } : draft)} className="rounded-lg border border-border px-3 text-xs font-semibold text-muted-foreground hover:bg-secondary">Remove</button></div>)}
        </div>
         <div className="grid gap-4 sm:grid-cols-2">
           <label className="text-xs font-semibold text-muted-foreground">Telegram Channel URL<input type="url" maxLength={2048} value={footerDraft.telegramChannelUrl ?? ''} onChange={(event) => setFooterDraft({ ...footerDraft, telegramChannelUrl: event.target.value || null })} className={`${control} mt-1.5`} placeholder="https://t.me/your_channel" data-testid="input-telegram-channel-url" /></label>
           <label className="text-xs font-semibold text-muted-foreground">Telegram Group URL<input type="url" maxLength={2048} value={footerDraft.telegramGroupUrl ?? ''} onChange={(event) => setFooterDraft({ ...footerDraft, telegramGroupUrl: event.target.value || null })} className={`${control} mt-1.5`} placeholder="https://t.me/your_group" data-testid="input-telegram-group-url" /></label>
           <label className="text-xs font-semibold text-muted-foreground">Telegram support URL<input type="url" maxLength={2048} value={footerDraft.telegramSupportUrl ?? ''} onChange={(event) => setFooterDraft({ ...footerDraft, telegramSupportUrl: event.target.value || null })} className={`${control} mt-1.5`} placeholder="Leave blank to hide external Telegram support" /></label>
           <label className="text-xs font-semibold text-muted-foreground">Support email<input type="email" maxLength={254} value={footerDraft.supportEmail ?? ''} onChange={(event) => setFooterDraft({ ...footerDraft, supportEmail: event.target.value || null })} className={`${control} mt-1.5`} placeholder="support@example.com" /></label>
         </div>
        <label className="block text-xs font-semibold text-muted-foreground">Footer text<textarea required minLength={1} maxLength={600} value={footerDraft.footerText} onChange={(event) => setFooterDraft({ ...footerDraft, footerText: event.target.value })} className={`${control} mt-1.5 min-h-20 resize-y`} /></label>
        <div className="flex flex-wrap justify-end gap-2"><button type="button" onClick={() => setFooterDraft(null)} className="min-h-10 rounded-lg border border-border px-4 text-xs font-semibold hover:bg-secondary">Cancel</button><button disabled={footerSave.isPending} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-xs font-bold text-primary-foreground disabled:opacity-50" data-testid="button-save-footer"><Check className="h-4 w-4" />{footerSave.isPending ? 'Saving…' : 'Save footer settings'}</button></div>
       </form> : footer.data && <div className="space-y-4 p-5 sm:p-6"><div><p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Footer text</p><p className="mt-1 text-sm">{footer.data.footerText}</p></div><div><p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Configured social links</p><div className="mt-2 flex flex-wrap gap-2">{footer.data.socialLinks.length ? footer.data.socialLinks.map((link) => <span key={`${link.platform}-${link.url}`} className="rounded-full bg-muted px-3 py-1.5 text-xs">{label(link.platform)} · {link.url}</span>) : <span className="text-xs text-muted-foreground">No social links configured</span>}</div></div><div className="grid gap-3 break-all text-xs sm:grid-cols-2"><p><span className="text-muted-foreground">Telegram Channel: </span>{footer.data.telegramChannelUrl ?? 'Not configured'}</p><p><span className="text-muted-foreground">Telegram Group: </span>{footer.data.telegramGroupUrl ?? 'Not configured'}</p><p><span className="text-muted-foreground">Telegram support: </span>{footer.data.telegramSupportUrl ?? 'Not configured'}</p><p><span className="text-muted-foreground">Support email: </span>{footer.data.supportEmail ?? 'Not configured'}</p></div></div>}
      {footerStatus && <div role={footerError ? 'alert' : 'status'} className={`flex flex-wrap items-center gap-2 border-t px-5 py-3 text-xs ${footerError ? 'border-amber-300 bg-amber-50 text-amber-950' : 'border-primary/15 bg-primary/[.04] text-primary'}`}><span>{footerStatus}</span>{footerError && <><code className="w-full break-words font-mono text-[10px]">{footerError}</code><button type="button" onClick={() => void copyError(footerError)} className="inline-flex items-center gap-1 rounded-md border border-current/20 px-2 py-1 font-semibold"><Copy className="h-3 w-3" />{copiedError ? 'Copied' : 'Copy details'}</button></>}</div>}
    </section>}

    {feedback && <div role={feedbackError ? 'alert' : 'status'} className={`flex flex-wrap items-center gap-2 rounded-xl border p-3 text-xs ${feedbackError ? 'border-amber-300 bg-amber-50 text-amber-950' : 'border-primary/20 bg-primary/[.05] text-primary'}`}>{feedbackError ? <AlertCircle className="h-4 w-4 shrink-0" /> : <Check className="h-4 w-4 shrink-0" />}<span>{feedback}</span>{feedbackError && <><code className="w-full break-words font-mono text-[10px]">{feedbackError}</code><button type="button" onClick={() => void copyError(feedbackError)} className="inline-flex items-center gap-1 rounded-md border border-current/20 px-2 py-1 font-semibold"><Copy className="h-3 w-3" />{copiedError ? 'Copied' : 'Copy details'}</button></>}<button type="button" onClick={() => { setFeedback(''); setFeedbackError(''); }} className="ml-auto underline">Dismiss</button></div>}
    <p className="flex items-center gap-2 text-[10px] leading-5 text-muted-foreground"><LifeBuoy className="h-4 w-4 shrink-0" />Administrative changes are submitted to the platform API and confirmed before the interface updates.</p>
  </div>;
}
