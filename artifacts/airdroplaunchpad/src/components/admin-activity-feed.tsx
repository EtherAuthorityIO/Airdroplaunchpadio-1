import { getListAdminActivityQueryKey, getListAdminProjectCampaignsQueryKey, getListAdminProjectsQueryKey, useListAdminActivity, useListAdminProjectCampaigns, useListAdminProjects } from '@workspace/api-client-react';
import { Activity, CircleAlert, Clock3, RefreshCw, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { AdminGuidance } from '@/components/admin-guidance';

const actionLabels: Record<string, string> = {
  email_settings_updated: 'Updated email sender settings',
  email_campaign_queued: 'Queued an email campaign',
  email_campaign_retry_queued: 'Queued a retry for failed deliveries',
  campaign_funding_balance_low: 'Campaign balance fell below one full participant allocation',
  campaign_funding_exhausted: 'Campaign automatically completed after its distribution balance was exhausted',
  campaign_gas_funding_required: 'Campaign needs additional owner-paid gas funding',
  community_activity_settings_updated: 'Updated public activity notification settings',
};

function readableAction(action: string) {
  if (actionLabels[action]) return actionLabels[action];
  const words = action.replace(/^email_/, '').replaceAll('_', ' ').trim();
  if (!words) return 'Recorded an administrator action';
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function timestamp(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

export default function AdminActivityFeed({ projectId, projectSelector = false }: { projectId?: string; projectSelector?: boolean } = {}) {
  const activity = useListAdminActivity({ query: { queryKey: getListAdminActivityQueryKey(), refetchInterval: 15000 } });
  const projects = useListAdminProjects({ query: { queryKey: getListAdminProjectsQueryKey(), enabled: projectSelector, staleTime: 30_000 } });
  const campaigns = useListAdminProjectCampaigns({
    query: {
      queryKey: getListAdminProjectCampaignsQueryKey(),
      enabled: Boolean(projectId || projectSelector),
      staleTime: 30_000,
    },
  });
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const activeProjectId = projectId ?? selectedProjectId;
  const campaignTargetIds = (campaigns.data?.items ?? [])
    .filter((campaign) => campaign.projectId === activeProjectId)
    .map((campaign) => campaign.id);
  const targetIds = new Set([activeProjectId, ...campaignTargetIds].filter((id): id is string => Boolean(id)));
  const scopedItems = (activity.data?.items ?? []).filter((item) => item.targetId && targetIds.has(item.targetId));
  const visibleItems = projectSelector || projectId ? scopedItems : activity.data?.items ?? [];

  return (
    <section className="rounded-2xl border border-card-border bg-card" aria-labelledby="admin-activity-heading" data-testid="section-admin-activity">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/80 p-5 sm:px-6">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary/10 text-primary"><Activity className="h-5 w-5" aria-hidden="true" /></span>
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[.16em] text-muted-foreground">Operations log</p>
            <h2 id="admin-activity-heading" className="font-display mt-1 text-lg font-bold">Administrator activity</h2>
            <p className="mt-1 text-[10px] text-muted-foreground">15-day scope supplied by server</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5 text-[10px] text-muted-foreground"><Clock3 className="h-3.5 w-3.5" />Last 15 days</span>
          <button type="button" onClick={() => activity.refetch()} disabled={activity.isFetching} aria-label="Refresh administrator activity" data-testid="button-refresh-admin-activity" className="grid h-8 w-8 place-items-center rounded-lg border border-border text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:opacity-50">
            <RefreshCw className={`h-3.5 w-3.5 ${activity.isFetching ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
        </div>
      </div>

      {projectSelector && <div className="px-5 pt-4 sm:px-6"><label className="block text-xs font-semibold text-muted-foreground">Select a project to filter its recent target events<select value={selectedProjectId} onChange={(event) => setSelectedProjectId(event.target.value)} className="mt-1.5 min-h-10 w-full rounded-lg border border-input bg-background px-3 text-sm sm:max-w-md" data-testid="select-activity-project"><option value="">Choose a project</option>{(projects.data?.items ?? []).map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select></label></div>}
      <div className="px-5 pt-4 sm:px-6">
        <AdminGuidance
          purpose="Review administrator and automated actions recorded during the server-provided recent activity window."
          scope="Read-only audit events, actor information, targets, and timestamps."
          confirm="Use Refresh to request the latest activity; retry if loading fails."
        />
      </div>

      {activity.isLoading ? (
        <div className="space-y-4 p-5 sm:p-6" role="status" aria-label="Loading administrator activity" data-testid="loading-admin-activity">
          {[1, 2, 3].map((row) => <div key={row} className="flex gap-3"><div className="skeleton h-8 w-8 shrink-0 rounded-full" /><div className="flex-1 space-y-2 pt-1"><div className="skeleton h-3 w-2/5 rounded" /><div className="skeleton h-3 w-3/5 rounded" /></div></div>)}
        </div>
      ) : activity.isError ? (
        <div className="flex flex-col items-center px-5 py-8 text-center" data-testid="error-admin-activity">
          <span className="grid h-9 w-9 place-items-center rounded-full bg-rose-50 text-rose-700"><CircleAlert className="h-4 w-4" aria-hidden="true" /></span>
          <p className="mt-3 text-sm font-semibold">Activity could not be loaded</p>
          <p className="mt-1 text-xs text-muted-foreground">The administrator log is temporarily unavailable.</p>
          <button type="button" onClick={() => activity.refetch()} className="mt-3 text-xs font-semibold text-primary underline-offset-4 hover:underline" data-testid="button-retry-admin-activity">Try again</button>
        </div>
      ) : (projectSelector || projectId) && campaigns.isLoading ? (
        <div role="status" className="space-y-3 p-5"><div className="skeleton h-12 rounded-lg" /><div className="skeleton h-12 rounded-lg" /></div>
      ) : (projectSelector || projectId) && campaigns.isError ? (
        <div role="alert" className="p-5 text-sm text-destructive">Project campaign targets could not be loaded. <button type="button" onClick={() => void campaigns.refetch()} className="underline">Retry</button></div>
      ) : projectSelector && projects.isLoading ? (
        <div role="status" className="space-y-3 p-5"><div className="skeleton h-12 rounded-lg" /><div className="skeleton h-12 rounded-lg" /></div>
      ) : projectSelector && projects.isError ? (
        <div role="alert" className="p-5 text-sm text-destructive">Project list could not be loaded. <button type="button" onClick={() => void projects.refetch()} className="underline">Retry</button></div>
      ) : projectSelector && !activeProjectId ? (
        <div className="px-5 py-9 text-center" data-testid="empty-project-activity-select"><Activity className="mx-auto h-6 w-6 text-muted-foreground/60" /><p className="mt-3 text-sm font-semibold">Select a project</p><p className="mt-1 text-xs text-muted-foreground">Only events whose target ID matches the selected project are shown.</p></div>
      ) : !visibleItems.length ? (
        <div className="px-5 py-9 text-center" data-testid="empty-admin-activity">
          <Activity className="mx-auto h-6 w-6 text-muted-foreground/60" aria-hidden="true" />
          <p className="mt-3 text-sm font-semibold">{projectSelector || projectId ? 'No recent activity for this project' : 'No recent administrator activity'}</p>
          <p className="mt-1 text-xs text-muted-foreground">{projectSelector || projectId ? 'No event in the last 15 days matches this project target ID.' : 'New actions will appear here as they happen.'}</p>
        </div>
      ) : (
        <>
          <div className="divide-y divide-border/70">
            {visibleItems.map((entry) => (
              <article key={entry.id} className="flex gap-3.5 px-5 py-4 sm:px-6" data-testid={`admin-activity-${entry.id}`}>
                <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full border border-primary/15 bg-primary/[.04] text-primary"><ShieldCheck className="h-4 w-4" aria-hidden="true" /></span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <p className="text-sm font-semibold">{readableAction(entry.action)}</p>
                    <time dateTime={entry.createdAt} className="font-mono text-[10px] text-muted-foreground">{timestamp(entry.createdAt)}</time>
                  </div>
                  <p className="mt-1 break-all text-xs text-muted-foreground">{entry.actorEmail ?? (entry.action.startsWith('campaign_funding_') || entry.action === 'campaign_gas_funding_required' ? 'Automated funding monitor' : 'Actor unavailable')}</p>
                  {entry.targetId && <p className="mt-2 break-all text-[10px] text-muted-foreground"><span className="font-semibold uppercase tracking-wide">Target</span><span className="mx-1.5">·</span><span className="font-mono">{entry.targetId}</span></p>}
                </div>
              </article>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
