import { getListAdminProjectsQueryKey, getListAdminProjectCampaignsQueryKey, useListAdminProjects, useListAdminProjectCampaigns } from '@workspace/api-client-react';
import { ArrowRight } from 'lucide-react';
import type { ProjectRecord } from '@workspace/api-client-react';

const panel = 'rounded-2xl border border-card-border bg-card shadow-sm';
type Metric = { label: string; value: number; section: string; projectIds?: string[]; lifecycle?: 'running' | 'upcoming'; filter?: { status?: string; isVerified?: boolean; enabled?: boolean; published?: boolean } };
const isPublishedProject = (project: ProjectRecord) => (
  project.hasPublishedSnapshot === true && project.isEnabled && project.isPubliclyVisible && !project.isLocked
);

export default function AdminProjectOverview() {
  const projects = useListAdminProjects({ query: { queryKey: getListAdminProjectsQueryKey() } });
  const campaigns = useListAdminProjectCampaigns({ query: { queryKey: getListAdminProjectCampaignsQueryKey() } });
  const rows = projects.data?.items ?? [];
  const campaignRecords = campaigns.data?.items ?? [];
  const publicProjectIds = new Set(rows.filter(isPublishedProject).map((project) => project.id));
  const publicCampaigns = campaignRecords.filter((campaign) => (
    campaign.projectId !== null
    && publicProjectIds.has(campaign.projectId)
    && campaign.isEnabled
    && campaign.hasPublishedSnapshot
  ));
  const campaignIdsFor = (lifecycle: 'running' | 'upcoming') => publicCampaigns
    .filter((campaign) => campaign.publicDiscoveryStatus === lifecycle)
    .map((campaign) => campaign.projectId)
    .filter((id): id is string => Boolean(id));
  const metrics: Metric[] = projects.data && campaigns.data ? [
    { label: 'Total projects', value: rows.length, section: 'all-projects' },
    { label: 'Pending review', value: rows.filter((project) => project.status === 'review_pending').length, section: 'all-projects', filter: { status: 'review_pending' } },
    { label: 'Not marked verified', value: rows.filter((project) => !project.isVerified).length, section: 'all-projects', filter: { isVerified: false } },
    { label: 'Approved', value: rows.filter((project) => project.status === 'approved').length, section: 'all-projects', filter: { status: 'approved' } },
    { label: 'Rejected', value: rows.filter((project) => project.status === 'rejected').length, section: 'all-projects', filter: { status: 'rejected' } },
    { label: 'Enabled', value: rows.filter((project) => project.isEnabled).length, section: 'all-projects', filter: { enabled: true } },
    { label: 'Published', value: rows.filter(isPublishedProject).length, section: 'all-projects', filter: { published: true } },
    { label: 'Disabled', value: rows.filter((project) => !project.isEnabled).length, section: 'all-projects', filter: { enabled: false } },
    { label: 'Active campaigns', value: publicCampaigns.filter((campaign) => campaign.publicDiscoveryStatus === 'running').length, section: 'all-projects', projectIds: campaignIdsFor('running'), lifecycle: 'running' },
    { label: 'Upcoming campaigns', value: publicCampaigns.filter((campaign) => campaign.publicDiscoveryStatus === 'upcoming').length, section: 'all-projects', projectIds: campaignIdsFor('upcoming'), lifecycle: 'upcoming' },
  ] : [];
  const loading = projects.isLoading || campaigns.isLoading;
  const failed = projects.isError || campaigns.isError;
  const retry = () => { void projects.refetch(); void campaigns.refetch(); };
  const openMetric = (metric: Metric) => {
    window.dispatchEvent(new CustomEvent('admin:select-section', { detail: metric.section }));
    if (metric.projectIds || metric.filter) window.setTimeout(() => window.dispatchEvent(new CustomEvent('admin:project-filter', { detail: { projectIds: metric.projectIds, lifecycle: metric.lifecycle, ...metric.filter } })), 0);
  };
  return <div className="mt-8 space-y-5" data-testid="admin-project-overview">
    <header className="overflow-hidden rounded-2xl bg-[#173f45] text-[#f3f4e8]">
      <div className="grid-field relative flex flex-wrap items-end justify-between gap-5 p-6 sm:p-8">
        <div><p className="font-mono text-[10px] uppercase tracking-[.18em] text-[#b5d7c8]">Project Management / live records</p><h2 className="font-display mt-2 text-3xl font-bold">Project overview</h2><p className="mt-2 max-w-2xl text-sm leading-6 text-[#d1e1d9]">Verified counts from current project, campaign and reporting records. Open a count to continue in its management view.</p></div>
        <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('admin:select-section', { detail: 'all-projects' }))} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-white/20 px-4 text-xs font-bold text-white hover:bg-white/10" data-testid="button-open-all-projects">Open project registry <ArrowRight className="h-4 w-4" /></button>
      </div>
    </header>
    {loading ? <div role="status" aria-label="Loading project overview" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">{Array.from({ length: 10 }, (_, index) => <div key={index} className="skeleton h-24 rounded-xl" />)}</div>
      : failed ? <div role="alert" className={`${panel} p-5 text-sm text-destructive`}>Project overview data could not load. <button type="button" onClick={retry} className="font-semibold underline" data-testid="button-retry-project-overview">Retry</button></div>
        : <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">{metrics.map((metric) => <button type="button" key={metric.label} onClick={() => openMetric(metric)} className={`${panel} group p-4 text-left transition-colors hover:border-primary/40 hover:bg-primary/[.025]`} data-testid={`metric-project-overview-${metric.label}`}><span className="font-mono text-[9px] uppercase tracking-[.13em] text-muted-foreground">{metric.label}</span><span className="mt-2 flex items-end justify-between gap-2"><span className="font-mono text-2xl font-semibold tabular-nums">{metric.value}</span><ArrowRight className="h-4 w-4 text-primary opacity-60 transition-transform group-hover:translate-x-1" /></span></button>)}</div>}
  </div>;
}
