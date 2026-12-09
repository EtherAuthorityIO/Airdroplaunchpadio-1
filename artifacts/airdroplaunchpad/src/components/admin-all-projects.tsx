import { useEffect, useMemo, useState } from 'react';
import { FileText, FolderKanban, Search, ShieldCheck } from 'lucide-react';
import {
  getListAdminProjectsQueryKey, getListAdminProjectCampaignsQueryKey,
  useListAdminProjects, useListAdminProjectCampaigns,
} from '@workspace/api-client-react';
import type { ProjectRecord } from '@workspace/api-client-react';
import AdminProjectDeskPanel from '@/components/admin-project-desk-panel';
import AdminActivityFeed from '@/components/admin-activity-feed';
import AdminDiscoveryPanel from '@/components/admin-discovery-panel';
import { ProjectRankingTools } from '@/components/admin-project-tools';

type WorkspaceTab = 'overview' | 'information' | 'documents' | 'campaigns' | 'publication' | 'ranking' | 'activity';
type PublicLifecycle = 'upcoming' | 'running' | 'inactive' | 'completed';
const tabItems: { id: WorkspaceTab; title: string }[] = [
  { id: 'overview', title: 'Overview' },
  { id: 'information', title: 'Company & Project Information' },
  { id: 'documents', title: 'Documents & Verification' },
  { id: 'campaigns', title: 'Campaigns & Tasks' },
  { id: 'publication', title: 'Publication & Visibility' },
  { id: 'ranking', title: 'Ranking & Ordering' },
  { id: 'activity', title: 'Activity History' },
];
const box = 'rounded-2xl border border-card-border bg-card shadow-sm';
const date = (value?: string | null) => value ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : '—';
const display = (value?: string | null) => value?.trim() || 'Not provided';
const projectApiPath = (projectId: string, resource: string) => `${import.meta.env.BASE_URL.replace(/\/$/, '')}/api/projects/${projectId}/${resource}`;
const isPublishedProject = (project: ProjectRecord) => project.hasPublishedSnapshot === true
  && project.isEnabled
  && project.isPubliclyVisible
  && !project.isLocked;
const publicLifecycle = (status?: 'upcoming' | 'running' | 'inactive' | 'complete'): PublicLifecycle | null =>
  status === 'complete' ? 'completed' : status ?? null;

export default function AdminAllProjects({ initialTab = 'overview' }: { initialTab?: WorkspaceTab } = {}) {
  const projectsQuery = useListAdminProjects({ query: { queryKey: getListAdminProjectsQueryKey() } });
  const campaignsQuery = useListAdminProjectCampaigns({ query: { queryKey: getListAdminProjectCampaignsQueryKey() } });
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<WorkspaceTab>(initialTab);
  const [projectIdFilter, setProjectIdFilter] = useState<string[] | null>(null);
  const [filterLifecycle, setFilterLifecycle] = useState('');
  const [isVerifiedFilter, setIsVerifiedFilter] = useState<boolean | null>(null);
  const [enabledFilter, setEnabledFilter] = useState<boolean | null>(null);
  const [publishedFilter, setPublishedFilter] = useState<boolean | null>(null);
  const [lifecycleFilter, setLifecycleFilter] = useState<PublicLifecycle | ''>('');
  const [manageProject, setManageProject] = useState(false);
  const [manageCampaigns, setManageCampaigns] = useState(false);
  const projects = projectsQuery.data?.items ?? [];
  const projectIdsByLifecycle = useMemo(() => {
    const publishedProjectIds = new Set(projects.filter(isPublishedProject).map((project) => project.id));
    const ids = new Map<PublicLifecycle, Set<string>>([
      ['upcoming', new Set()],
      ['running', new Set()],
      ['inactive', new Set()],
      ['completed', new Set()],
    ]);
    for (const campaign of campaignsQuery.data?.items ?? []) {
      const lifecycle = publicLifecycle(campaign.publicDiscoveryStatus);
      if (
        campaign.projectId
        && publishedProjectIds.has(campaign.projectId)
        && campaign.isEnabled
        && campaign.hasPublishedSnapshot
        && lifecycle
      ) ids.get(lifecycle)?.add(campaign.projectId);
    }
    return ids;
  }, [projects, campaignsQuery.data]);
  useEffect(() => {
    const handleProjectFilter = (event: Event) => {
      const detail = (event as CustomEvent<{ projectIds?: string[]; lifecycle?: string; status?: string; isVerified?: boolean; enabled?: boolean; published?: boolean }>).detail;
      setProjectIdFilter(detail.projectIds ?? null);
      setFilterLifecycle(detail.lifecycle ?? '');
      setStatus(detail.status ?? 'all');
      setIsVerifiedFilter(detail.isVerified ?? null);
      setEnabledFilter(detail.enabled ?? null);
      setPublishedFilter(detail.published ?? null);
      setLifecycleFilter(detail.lifecycle === 'running' || detail.lifecycle === 'upcoming' ? detail.lifecycle : '');
      setSearch('');
    };
    window.addEventListener('admin:project-filter', handleProjectFilter);
    return () => window.removeEventListener('admin:project-filter', handleProjectFilter);
  }, []);
  useEffect(() => {
    if (initialTab !== 'overview' && !selectedId && projects.length) setSelectedId(projects[0].id);
  }, [initialTab, projects, selectedId]);
  const filtered = useMemo(() => projects.filter((project) => {
    const matchesStatus = status === 'all' || project.status === status;
    const q = search.trim().toLowerCase();
    const matchesSearch = !q || [project.name, project.companyName ?? '', project.ownerEmail ?? '', project.network, project.tokenSymbol].some((v) => v.toLowerCase().includes(q));
    const matchesCampaignLifecycle = !projectIdFilter || projectIdFilter.includes(project.id);
    const matchesSelectedLifecycle = !lifecycleFilter || projectIdsByLifecycle.get(lifecycleFilter)?.has(project.id);
    const matchesVerified = isVerifiedFilter === null || project.isVerified === isVerifiedFilter;
    const matchesEnabled = enabledFilter === null || project.isEnabled === enabledFilter;
    const matchesPublished = publishedFilter === null || isPublishedProject(project) === publishedFilter;
    return matchesStatus && matchesSearch && matchesCampaignLifecycle && matchesSelectedLifecycle && matchesVerified && matchesEnabled && matchesPublished;
  }), [projects, search, status, projectIdFilter, lifecycleFilter, projectIdsByLifecycle, isVerifiedFilter, enabledFilter, publishedFilter]);
  const selected = projects.find((project) => project.id === selectedId) ?? null;
  const projectCampaigns = (campaignsQuery.data?.items ?? []).filter((campaign) => campaign.projectId === selected?.id);
  const projectIsPublished = selected ? isPublishedProject(selected) : false;
  const loading = projectsQuery.isLoading || campaignsQuery.isLoading;
  return <div className="mt-8 space-y-5" data-testid="admin-all-projects">
    <header className="overflow-hidden rounded-2xl bg-[#173f45] text-[#f3f4e8]">
      <div className="grid-field relative flex flex-wrap items-end justify-between gap-5 p-6 sm:p-8"><div><p className="font-mono text-[10px] uppercase tracking-[.18em] text-[#b5d7c8]">Project Management / registry</p><h2 className="font-display mt-2 text-3xl font-bold">All projects</h2><p className="mt-2 max-w-2xl text-sm leading-6 text-[#d1e1d9]">Search current Admin listings, inspect submitted information, and keep review, enablement, verification and public visibility distinct.</p></div><span className="rounded-xl border border-white/15 bg-white/5 px-3 py-2 font-mono text-xs">{projectsQuery.isLoading ? '—' : projects.length} records</span></div>
    </header>
    <section className={`${box} overflow-hidden`}>
      {(projectIdFilter || status !== 'all' || isVerifiedFilter !== null || enabledFilter !== null || publishedFilter !== null || lifecycleFilter !== '') && <div role="status" className="flex flex-wrap items-center justify-between gap-2 border-b border-primary/15 bg-primary/[.035] px-4 py-3 text-xs text-primary"><span>{projectIdFilter ? `Filtered to projects with ${filterLifecycle} campaigns, matched by campaign ID → project ID.` : `Filtered projects · ${[status !== 'all' ? status === 'review_pending' ? 'pending' : status.replaceAll('_', ' ') : '', isVerifiedFilter === false ? 'not marked verified' : isVerifiedFilter === true ? 'marked verified' : '', enabledFilter === false ? 'disabled' : enabledFilter === true ? 'enabled' : '', publishedFilter === false ? 'not published' : publishedFilter === true ? 'published' : '', lifecycleFilter].filter(Boolean).join(' · ')}`}</span><button type="button" onClick={() => { setProjectIdFilter(null); setFilterLifecycle(''); setStatus('all'); setIsVerifiedFilter(null); setEnabledFilter(null); setPublishedFilter(null); setLifecycleFilter(''); }} className="font-semibold underline" data-testid="button-clear-project-campaign-filter">Clear filter</button></div>}
      <div className="grid gap-2 border-b border-border/70 p-4 sm:grid-cols-2 xl:grid-cols-5">
        <label className="relative xl:col-span-2"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Project, company, owner email, network…" aria-label="Search projects" className="min-h-10 w-full rounded-lg border border-input bg-background pl-9 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid="input-admin-project-search" /></label>
        <label className="text-[10px] font-semibold text-muted-foreground">Review status<select aria-label="Filter project review status" value={status} onChange={(event) => setStatus(event.target.value)} data-testid="select-admin-project-status" className="mt-1 min-h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"><option value="all">All Projects</option><option value="review_pending">Pending</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="draft">Draft</option><option value="changes_requested">Changes requested</option></select></label>
        <label className="text-[10px] font-semibold text-muted-foreground">Enablement<select value={enabledFilter === null ? 'all' : enabledFilter ? 'enabled' : 'disabled'} onChange={(event) => setEnabledFilter(event.target.value === 'all' ? null : event.target.value === 'enabled')} aria-label="Filter enabled projects" data-testid="select-admin-project-enabled" className="mt-1 min-h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"><option value="all">All enabled states</option><option value="enabled">Enabled</option><option value="disabled">Disabled</option></select></label>
        <label className="text-[10px] font-semibold text-muted-foreground">Publication<select value={publishedFilter === null ? 'all' : publishedFilter ? 'published' : 'unpublished'} onChange={(event) => setPublishedFilter(event.target.value === 'all' ? null : event.target.value === 'published')} aria-label="Filter published projects" data-testid="select-admin-project-publication" className="mt-1 min-h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"><option value="all">All publication states</option><option value="published">Published</option><option value="unpublished">Not published</option></select></label>
        <label className="text-[10px] font-semibold text-muted-foreground sm:col-span-2 xl:col-span-2">Campaign lifecycle<select value={lifecycleFilter} onChange={(event) => { setProjectIdFilter(null); setFilterLifecycle(event.target.value); setLifecycleFilter(event.target.value as PublicLifecycle | ''); }} aria-label="Filter project campaign lifecycle" data-testid="select-admin-project-lifecycle" className="mt-1 min-h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"><option value="">All campaign statuses</option><option value="upcoming">Upcoming</option><option value="running">Running</option><option value="inactive">Inactive</option><option value="completed">Completed</option></select></label>
      </div>
       {campaignsQuery.isError && <p role="alert" className="border-b border-destructive/20 bg-destructive/5 px-4 py-2 text-xs text-destructive">Campaign lifecycle filters are unavailable because campaign status data could not load. <button type="button" onClick={() => void campaignsQuery.refetch()} className="font-semibold underline">Retry</button></p>}
      {loading ? <div role="status" aria-label="Loading projects" className="space-y-2 p-4"><div className="skeleton h-14 rounded-lg" /><div className="skeleton h-14 rounded-lg" /><div className="skeleton h-14 rounded-lg" /></div>
        : projectsQuery.isError ? <div role="alert" className="p-5 text-sm text-destructive">Project records could not load. <button type="button" onClick={() => void projectsQuery.refetch()} className="underline" data-testid="button-retry-admin-projects">Retry</button></div>
          : !filtered.length ? <div className="px-5 py-12 text-center"><FolderKanban className="mx-auto h-7 w-7 text-primary/60" /><p className="mt-3 text-sm font-semibold">No matching projects</p><p className="mt-1 text-xs text-muted-foreground">Adjust the search or review status filter.</p></div>
             : <div className="divide-y divide-border/70">{filtered.map((project) => <article key={project.id} className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 ${selectedId === project.id ? 'bg-primary/[.055]' : ''}`} data-testid={`admin-project-row-${project.id}`}><button type="button" onClick={() => { setSelectedId(project.id); setTab('overview'); }} aria-pressed={selectedId === project.id} className="min-w-0 flex-1 text-left"><span className="block truncate text-sm font-semibold">{project.name}<span className="ml-2 text-xs font-normal text-muted-foreground">{project.companyName || ''}</span></span><span className="mt-1 block break-all text-[10px] text-muted-foreground">{project.ownerEmail ?? 'Owner email unavailable'} · {project.network} · {project.tokenSymbol}</span><span className="mt-1 flex flex-wrap gap-1.5"><i className="rounded-full bg-muted px-2 py-1 font-mono text-[9px] not-italic uppercase">{project.status === 'review_pending' ? 'pending' : project.status.replaceAll('_', ' ')}</i><i className={`rounded-full px-2 py-1 font-mono text-[9px] not-italic uppercase ${project.isEnabled ? 'bg-emerald-50 text-emerald-800' : 'bg-muted text-muted-foreground'}`}>{project.isEnabled ? 'enabled' : 'disabled'}</i><i className={`rounded-full px-2 py-1 font-mono text-[9px] not-italic uppercase ${isPublishedProject(project) ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'}`}>{isPublishedProject(project) ? 'published' : 'not published'}</i><i className={`rounded-full px-2 py-1 font-mono text-[9px] not-italic uppercase ${project.isPubliclyVisible ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'}`}>{project.isPubliclyVisible ? 'visibility on' : 'visibility off'}</i></span></button><button type="button" onClick={() => { setSelectedId(project.id); setTab('overview'); }} className="inline-flex min-h-9 shrink-0 items-center gap-2 rounded-lg border border-border px-3 text-xs font-semibold hover:bg-secondary" data-testid={`button-open-project-management-${project.id}`}>Open Project Management</button></article>)}</div>}
    </section>
    {selected && <section className={`${box} overflow-hidden`} data-testid={`admin-project-workspace-${selected.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/70 p-5"><div><p className="font-mono text-[9px] uppercase tracking-[.15em] text-primary">Selected project / {selected.id.slice(0, 8)}</p><h3 className="font-display mt-1 text-2xl font-bold">{selected.name}</h3><p className="mt-1 text-xs text-muted-foreground">{selected.ownerEmail ?? 'Owner email unavailable'} · Updated {date(selected.updatedAt)}</p></div><button type="button" onClick={() => setSelectedId(null)} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary" data-testid="button-close-project-workspace">Close</button></div>
      <nav aria-label="Project workspace tabs" className="flex gap-1 overflow-x-auto border-b border-border/70 p-2">{tabItems.map((item) => <button type="button" key={item.id} onClick={() => setTab(item.id)} aria-pressed={tab === item.id} className={`min-h-9 shrink-0 rounded-lg px-3 text-[11px] font-semibold ${tab === item.id ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-secondary'}`} data-testid={`project-workspace-tab-${item.id}`}>{item.title}</button>)}</nav>
      {tab === 'overview' && <div className="grid gap-3 p-5 sm:grid-cols-2 xl:grid-cols-5">{[
        ['Approval status', selected.status.replaceAll('_', ' ')],
        ['Enablement', selected.isEnabled ? 'Enabled' : 'Disabled'],
        ['Publication visibility', selected.isPubliclyVisible ? 'Publicly visible' : 'Hidden'],
        ['Public listing status', isPublishedProject(selected) ? 'Published' : 'Not published'],
        ['Verification flag', selected.isVerified ? 'Marked verified' : 'Not marked verified'],
      ].map(([label, value]) => <article key={label} className="rounded-xl border border-border/80 bg-background/60 p-4"><p className="font-mono text-[9px] uppercase tracking-[.12em] text-muted-foreground">{label}</p><p className="mt-2 text-sm font-bold capitalize">{value}</p></article>)}</div>}
      {tab === 'information' && <div className="space-y-5 p-5">
        <div className="flex flex-wrap gap-3">{selected.logoPath && <img src={projectApiPath(selected.id, 'assets/logo')} alt={`${selected.name} logo`} className="h-16 w-16 rounded-xl border border-border object-cover" data-testid="project-workspace-logo" />}{selected.bannerPath && <img src={projectApiPath(selected.id, 'assets/banner')} alt={`${selected.name} banner`} className="h-16 min-w-40 max-w-72 flex-1 rounded-xl border border-border object-cover" data-testid="project-workspace-banner" />}<p className="self-center text-xs text-muted-foreground">{(selected.projectImages ?? []).length} additional project images</p></div>
        <dl className="grid gap-4 sm:grid-cols-2">{[
          ['Company', selected.companyName], ['Project name', selected.name], ['Category', selected.category], ['Network', selected.network],
          ['Token', `${selected.tokenName} (${selected.tokenSymbol})`], ['Token deployed', selected.tokenDeployed ? 'Yes' : 'No'],
          ['Token contract address', selected.tokenContractAddress], ['Website', selected.website], ['Documentation URL', selected.documentationUrl],
          ['Owner email', selected.ownerEmail],
        ].map(([label, value]) => <div key={label}><dt className="font-mono text-[9px] uppercase tracking-wide text-muted-foreground">{label}</dt><dd className="mt-1 break-all text-sm font-medium">{display(value)}</dd></div>)}
          <div className="sm:col-span-2"><dt className="font-mono text-[9px] uppercase tracking-wide text-muted-foreground">Project description</dt><dd className="mt-1 whitespace-pre-wrap text-sm leading-6">{selected.description}</dd></div>
          <div className="sm:col-span-2"><dt className="font-mono text-[9px] uppercase tracking-wide text-muted-foreground">Token information</dt><dd className="mt-1 whitespace-pre-wrap text-sm leading-6">{display(selected.tokenDetails)}</dd></div>
          <div className="sm:col-span-2"><dt className="font-mono text-[9px] uppercase tracking-wide text-muted-foreground">Smart contract information</dt><dd className="mt-1 whitespace-pre-wrap text-sm leading-6">{display(selected.smartContractDetails)}</dd></div>
          <div className="sm:col-span-2"><dt className="font-mono text-[9px] uppercase tracking-wide text-muted-foreground">Additional information</dt><dd className="mt-1 whitespace-pre-wrap text-sm leading-6">{display(selected.additionalInformation)}</dd></div>
          <div className="sm:col-span-2"><dt className="font-mono text-[9px] uppercase tracking-wide text-muted-foreground">Social links</dt><dd className="mt-1 flex flex-wrap gap-2">{selected.socialLinks.length ? selected.socialLinks.map((link) => <span key={`${link.label}-${link.url}`} className="rounded-md bg-background/70 px-2.5 py-1.5 text-xs"><span className="font-semibold">{link.label}:</span> <span className="break-all">{link.url}</span></span>) : 'Not provided'}</dd></div>
        </dl>
        <button type="button" onClick={() => setManageProject((current) => !current)} className="min-h-9 rounded-lg border border-border px-3 text-xs font-semibold hover:bg-secondary" data-testid="button-edit-project-from-workspace">{manageProject ? 'Close project editor' : 'Edit project information'}</button>
        {manageProject && <AdminProjectDeskPanel key={`project-edit-${selected.id}`} projectId={selected.id} initialTab="projects" allowedTabs={['projects']} startEditing />}
      </div>}
      {tab === 'documents' && <div className="space-y-4 p-5"><div className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-primary" /><p className="text-sm font-semibold">Verification is the existing project flag</p></div><p className="text-xs text-muted-foreground">{selected.isVerified ? 'Marked verified' : 'Not marked verified'} · No separate verification queue is available.</p>{selected.projectDocuments?.length ? <ul className="divide-y divide-border/70 rounded-xl border border-border/70">{selected.projectDocuments.map((document, index) => <li key={document.id} className="flex items-center gap-3 p-3"><FileText className="h-4 w-4 shrink-0 text-primary" /><a href={projectApiPath(selected.id, `documents/${index}`)} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate text-sm font-semibold text-primary underline-offset-2 hover:underline" data-testid={`link-project-document-${document.id}`}>{document.fileName}</a><span className="font-mono text-[10px] text-muted-foreground">{(document.size / 1024).toFixed(0)} KB</span></li>)}</ul> : <p className="rounded-xl border border-dashed border-border p-5 text-center text-sm text-muted-foreground">No project documents attached.</p>}<button type="button" onClick={() => setManageProject((current) => !current)} className="min-h-9 rounded-lg border border-border px-3 text-xs font-semibold hover:bg-secondary" data-testid="button-manage-project-documents">{manageProject ? 'Close project editor' : 'Edit project details & documents'}</button>{manageProject && <AdminProjectDeskPanel key={`project-docs-${selected.id}`} projectId={selected.id} initialTab="projects" allowedTabs={['projects']} startEditing />}</div>}
       {tab === 'campaigns' && <div className="space-y-4 p-5"><p className="text-xs leading-5 text-muted-foreground">Public discovery lifecycle follows the existing four-status rules. Approval and publication gates are separate; an approved snapshot stays public while an edit is pending review.</p>{projectCampaigns.length > 0 && <div className="divide-y divide-border/70 rounded-xl border border-border/70">{projectCampaigns.map((campaign) => { const lifecycle = publicLifecycle(campaign.publicDiscoveryStatus); const isPubliclyListed = projectIsPublished && campaign.isEnabled && campaign.hasPublishedSnapshot; return <div key={campaign.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5" data-testid={`project-campaign-lifecycle-${campaign.id}`}><span className="text-sm font-semibold">{campaign.name}</span><span className="text-xs text-muted-foreground">Approval: {campaign.status.replaceAll('_', ' ')} · Public lifecycle: {isPubliclyListed ? lifecycle ?? 'Unavailable' : 'Not listed'}</span></div>; })}</div>}<button type="button" onClick={() => setManageCampaigns((current) => !current)} className="min-h-9 rounded-lg border border-border px-3 text-xs font-semibold hover:bg-secondary" data-testid="button-manage-project-campaigns">{manageCampaigns ? 'Close campaign management' : 'Manage campaigns, tasks & rewards'}</button>{manageCampaigns && <AdminProjectDeskPanel key={`campaigns-${selected.id}`} projectId={selected.id} initialTab="campaigns" allowedTabs={['campaigns']} />}{campaignsQuery.isError && <div role="alert" className="text-sm text-destructive">Campaign records could not load. <button type="button" onClick={() => void campaignsQuery.refetch()} className="underline">Retry</button></div>}{!campaignsQuery.isError && !campaignsQuery.isLoading && !projectCampaigns.length && <p className="text-xs text-muted-foreground">No campaign configurations for this project.</p>}</div>}
      {tab === 'publication' && <div className="space-y-4 p-5"><p className="text-xs leading-5 text-muted-foreground">A public listing needs an approved snapshot, enabled state, public visibility, and unlocked owner edits. A review-pending edit can keep the prior approved snapshot available. Homepage and Project Discovery use these listing conditions; User Dashboard campaign availability follows each campaign’s existing rules and has no separate project placement toggle.</p><div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">{[
        ['Approved snapshot', selected.hasPublishedSnapshot === true],
        ['Enabled', selected.isEnabled],
        ['Public visibility', selected.isPubliclyVisible],
        ['Owner edits unlocked', !selected.isLocked],
      ].map(([label, ready]) => <div key={String(label)} className="rounded-lg border border-border/70 bg-background/60 p-3"><p className="text-xs font-semibold">{label}</p><p className={`mt-1 text-xs ${ready ? 'text-primary' : 'text-destructive'}`}>{ready ? 'Ready' : 'Required for publication'}</p></div>)}</div><p className="text-sm font-bold">{isPublishedProject(selected) ? 'Published' : 'Not published'}</p><AdminDiscoveryPanel view="project-controls" projectId={selected.id} /><button type="button" onClick={() => setManageProject((current) => !current)} className="min-h-9 rounded-lg border border-border px-3 text-xs font-semibold hover:bg-secondary" data-testid="button-manage-project-publication">{manageProject ? 'Close enablement controls' : 'Open enablement and owner-edit controls'}</button>{manageProject && <AdminProjectDeskPanel key={`project-publication-${selected.id}`} projectId={selected.id} initialTab="projects" allowedTabs={['projects']} />}</div>}
      {tab === 'ranking' && <div className="p-5"><p className="mb-4 text-xs leading-5 text-muted-foreground">Use the existing ranking service to adjust project order and pinning. The ranking algorithm is unchanged.</p><ProjectRankingTools /></div>}
      {tab === 'activity' && <div className="p-5"><AdminActivityFeed projectId={selected.id} /></div>}
    </section>}
  </div>;
}
