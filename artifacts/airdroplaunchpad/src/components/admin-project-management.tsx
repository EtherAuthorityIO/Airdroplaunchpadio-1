import { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getListAdminProjectCampaignsQueryKey,
  getListAdminProjectsQueryKey,
  getListPublicProjectsQueryKey,
  useArchiveProject,
  useListAdminProjectCampaigns,
  useListAdminProjects,
  useReviewProject,
  useUpdateProjectManagement,
} from '@workspace/api-client-react';
import type { ProjectRecord } from '@workspace/api-client-react';
import AdminActivityFeed from '@/components/admin-activity-feed';
import AdminProjectDeskPanel from '@/components/admin-project-desk-panel';

const field = 'min-h-10 rounded-lg border border-input bg-background px-3 text-sm';
const box = 'rounded-2xl border border-card-border bg-card shadow-sm';
type ApprovalFilter = 'all' | 'pending' | 'approved' | 'rejected' | 'draft';
type PublicStatus = 'upcoming' | 'running' | 'inactive' | 'completed';

const approvalLabel = (status: ProjectRecord['status']) => ({
  draft: 'Draft',
  review_pending: 'Pending',
  changes_requested: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
}[status]);

export default function AdminProjectManagement() {
  const client = useQueryClient();
  const projectsQuery = useListAdminProjects({ query: { queryKey: getListAdminProjectsQueryKey() } });
  const campaignsQuery = useListAdminProjectCampaigns({ query: { queryKey: getListAdminProjectCampaignsQueryKey() } });
  const updateManagement = useUpdateProjectManagement();
  const archiveProject = useArchiveProject();
  const reviewProject = useReviewProject();
  const [search, setSearch] = useState('');
  const [approvalFilter, setApprovalFilter] = useState<ApprovalFilter>('all');
  const [publicStatusFilter, setPublicStatusFilter] = useState<PublicStatus | 'all'>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [publicStatus, setPublicStatus] = useState<PublicStatus | ''>('');
  const [inactiveReason, setInactiveReason] = useState('');
  const [rank, setRank] = useState('1');
  const [reviewReason, setReviewReason] = useState('');
  const [section, setSection] = useState<'edit' | 'campaigns' | 'activity' | 'owner-access' | null>(null);

  const projects = projectsQuery.data?.items ?? [];
  const selected = projects.find((item) => item.id === selectedId) ?? null;
  const visible = useMemo(() => projects.filter((project) => {
    const query = search.trim().toLowerCase();
    const matchesQuery = !query || [
      project.name,
      project.companyName ?? '',
      project.ownerEmail ?? '',
      project.ownerRepresentativeName ?? '',
      project.network,
    ].some((value) => value.toLowerCase().includes(query));
    return matchesQuery
      && (approvalFilter === 'all'
        || approvalFilter === 'pending' && (project.status === 'review_pending' || project.status === 'changes_requested')
        || project.status === approvalFilter)
      && (publicStatusFilter === 'all' || project.projectStatus === publicStatusFilter);
  }), [projects, search, approvalFilter, publicStatusFilter]);

  useEffect(() => {
    if (!selectedId && visible.length) setSelectedId(visible[0].id);
    else if (selectedId && !projects.some((project) => project.id === selectedId)) setSelectedId(visible[0]?.id ?? null);
  }, [projects, selectedId, visible]);
  useEffect(() => {
    if (!selected) return;
    setPublicStatus(selected.projectStatusOverride ?? '');
    setInactiveReason(selected.inactiveReason ?? '');
    setRank(String(Math.max(1, selected.displayOrder ?? 1)));
    setReviewReason(selected.reviewReason ?? '');
    setSection(null);
  }, [selected?.id, selected?.projectStatusOverride, selected?.inactiveReason, selected?.displayOrder, selected?.reviewReason]);

  const refresh = async () => Promise.all([
    client.invalidateQueries({ queryKey: getListAdminProjectsQueryKey() }),
    client.invalidateQueries({ queryKey: getListAdminProjectCampaignsQueryKey() }),
    client.invalidateQueries({ queryKey: getListPublicProjectsQueryKey() }),
  ]);

  const submitReview = async (decision: 'approve' | 'reject') => {
    if (!selected) return;
    const reason = reviewReason.trim();
    if (decision === 'reject' && !reason) return;
    try {
      await reviewProject.mutateAsync({
        projectId: selected.id,
      data: { decision, reason: decision === 'reject' ? reason : null },
      });
      await refresh();
      setReviewReason('');
    } catch {
      // The query result remains authoritative; the controls stay open for retry.
    }
  };

  const saveManagement = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selected) return;
    const numericRank = Number(rank);
    if (!Number.isInteger(numericRank) || numericRank < 1) return;
    if (publicStatus === 'inactive' && !inactiveReason.trim()) return;
    try {
      await updateManagement.mutateAsync({
        projectId: selected.id,
        data: {
          projectStatusOverride: publicStatus || null,
          inactiveReason: publicStatus === 'inactive' ? inactiveReason.trim() : null,
          displayOrder: numericRank,
        },
      });
      await refresh();
    } catch {
      // Keep the form values so the Admin can correct or retry.
    }
  };

  const removeProject = async () => {
    if (!selected || !window.confirm(`Remove ${selected.name} from public and owner lists? Campaigns, voting, reward, payment, and audit records will be retained.`)) return;
    try {
      await archiveProject.mutateAsync({ projectId: selected.id });
      setSelectedId(null);
      await refresh();
    } catch {
      // Keep the selected project available for a retry.
    }
  };

  const selectedCampaigns = (campaignsQuery.data?.items ?? []).filter((campaign) => campaign.projectId === selected?.id);

  return <main className="mt-8 space-y-5" data-testid="admin-project-management">
    <header className="rounded-2xl bg-[#173f45] p-6 text-[#f3f4e8] sm:p-8">
      <p className="font-mono text-[10px] uppercase tracking-[.18em] text-[#b5d7c8]">Admin / Project Management</p>
      <h1 className="font-display mt-2 text-3xl font-bold">Project Management</h1>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-[#d1e1d9]">Review each listing, set its public status and rank, and keep its related records connected.</p>
    </header>

    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-muted-foreground">{projectsQuery.isLoading ? 'Loading projects…' : `${projects.length} projects · ${projects.filter((item) => item.status === 'review_pending' || item.status === 'changes_requested').length} pending`}</p>
      <button type="button" onClick={() => setSection((current) => current === 'owner-access' ? null : 'owner-access')} className="min-h-10 rounded-lg border border-border px-3 text-sm font-semibold hover:bg-secondary">Owner access requests</button>
    </div>
    {section === 'owner-access' && <AdminProjectDeskPanel initialTab="access" allowedTabs={['access']} />}

    <section className={box}>
      <div className="grid gap-3 border-b border-border/70 p-4 md:grid-cols-[minmax(220px,1fr)_200px_200px]">
        <label className="sr-only" htmlFor="admin-project-search">Search projects</label>
        <input id="admin-project-search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search project, owner, or network" className={field} />
        <label className="grid gap-1 text-[10px] font-semibold text-muted-foreground">Approval status<select value={approvalFilter} onChange={(event) => setApprovalFilter(event.target.value as ApprovalFilter)} className={field}><option value="all">All projects</option><option value="pending">Pending</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="draft">Draft</option></select></label>
        <label className="grid gap-1 text-[10px] font-semibold text-muted-foreground">Filter projects by status<select id="project-status-filter" value={publicStatusFilter} onChange={(event) => setPublicStatusFilter(event.target.value as PublicStatus | 'all')} className={field}><option value="all">All public statuses</option><option value="upcoming">Upcoming</option><option value="running">Running</option><option value="inactive">Inactive</option><option value="completed">Completed</option></select></label>
      </div>
      {projectsQuery.isError
        ? <div role="alert" className="p-5 text-sm text-destructive">Projects could not load. <button type="button" onClick={() => void projectsQuery.refetch()} className="underline">Retry</button></div>
        : projectsQuery.isLoading
          ? <div role="status" className="p-5 text-sm text-muted-foreground">Loading projects…</div>
          : visible.length === 0
            ? <p className="p-8 text-center text-sm text-muted-foreground">No projects match these filters.</p>
            : <div className="divide-y divide-border/70">{visible.map((project) => <button key={project.id} type="button" aria-pressed={selectedId === project.id} onClick={() => setSelectedId(project.id)} className={`grid w-full gap-2 px-4 py-3 text-left md:grid-cols-[minmax(0,1fr)_170px_150px_70px] md:items-center ${selectedId === project.id ? 'bg-primary/[.055]' : 'hover:bg-secondary/40'}`} data-testid={`admin-project-row-${project.id}`}>
               <span className="min-w-0"><strong className="block truncate text-sm">{project.name}</strong><span className="mt-1 block truncate text-[11px] text-muted-foreground">{project.ownerEmail ?? 'Owner email unavailable'} · {project.network} · Submitted {project.submittedAt ? new Date(project.submittedAt).toLocaleDateString() : 'Not submitted'} · Updated {new Date(project.updatedAt).toLocaleDateString()}</span></span>
              <span className="text-xs font-semibold">{approvalLabel(project.status)}</span>
              <span className="text-xs capitalize">{project.status === 'approved' ? project.projectStatus ?? 'inactive' : '—'}</span>
              <span className="text-xs text-muted-foreground">Rank {project.displayOrder ?? '—'}</span>
            </button>)}</div>}
    </section>

    {selected && <section className={`${box} overflow-hidden`} data-testid={`admin-project-workspace-${selected.id}`}>
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border/70 p-5">
        <div><p className="font-mono text-[10px] uppercase tracking-wide text-primary">Project listing</p><h2 className="font-display mt-1 text-2xl font-bold">{selected.name}</h2><p className="mt-1 text-xs text-muted-foreground">{selected.ownerEmail ?? 'Owner email unavailable'} · Submitted {selected.submittedAt ? new Date(selected.submittedAt).toLocaleString() : 'Not submitted'}</p></div>
         <div className="flex flex-wrap gap-2"><button type="button" onClick={() => setSection((current) => current === 'edit' ? null : 'edit')} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary">Edit details</button><button type="button" onClick={() => setSection((current) => current === 'campaigns' ? null : 'campaigns')} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary">Campaigns and tasks</button><button type="button" onClick={() => setSection((current) => current === 'activity' ? null : 'activity')} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary">Activity history</button><button type="button" onClick={() => void removeProject()} disabled={archiveProject.isPending} className="rounded-lg border border-destructive/30 px-3 py-2 text-xs font-semibold text-destructive hover:bg-destructive/5 disabled:opacity-50">{archiveProject.isPending ? 'Archiving…' : 'Archive project'}</button></div>
      </header>

      <div className="grid gap-5 p-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(280px,.8fr)]">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2"><span className="rounded-full bg-secondary px-3 py-1.5 text-xs font-semibold">{approvalLabel(selected.status)}</span>{selected.status === 'approved' && <span className="rounded-full bg-primary/10 px-3 py-1.5 text-xs font-semibold capitalize">{selected.projectStatus ?? 'inactive'}</span>}</div>
          <p className="whitespace-pre-wrap text-sm leading-6">{selected.description}</p>
          <dl className="grid gap-3 sm:grid-cols-2">
            <div><dt className="text-[10px] text-muted-foreground">Representative</dt><dd className="text-sm font-medium">{selected.ownerRepresentativeName || 'Not provided'}</dd></div>
            <div><dt className="text-[10px] text-muted-foreground">Official contact email</dt><dd className="break-all text-sm font-medium">{selected.ownerContactEmail || selected.ownerEmail || 'Not provided'}</dd></div>
            <div><dt className="text-[10px] text-muted-foreground">Telegram handle</dt><dd className="text-sm font-medium">{selected.ownerTelegramHandle || 'Not provided'}</dd></div>
            <div><dt className="text-[10px] text-muted-foreground">Project category</dt><dd className="text-sm font-medium">{selected.category || 'Not classified'}</dd></div>
          </dl>
          <div className="flex flex-wrap gap-2">{(selected.projectDocuments ?? []).map((document, index) => <a key={document.id} href={`${import.meta.env.BASE_URL.replace(/\/$/, '')}/api/projects/${selected.id}/documents/${index}`} target="_blank" rel="noreferrer" className="rounded-lg border border-border px-3 py-2 text-xs font-semibold text-primary hover:bg-secondary">{document.role === 'whitepaper' ? 'Whitepaper' : document.role ?? 'PDF'} · {document.fileName}</a>)}</div>
          {selected.reviewReason && <p className="rounded-lg bg-amber-50 p-3 text-xs leading-5 text-amber-950">Admin feedback: {selected.reviewReason}</p>}
           {(selected.status === 'review_pending' || selected.status === 'changes_requested') && <div className="space-y-3 rounded-xl border border-border p-4">
            <label className="grid gap-1 text-xs font-semibold">Rejection reason<textarea value={reviewReason} onChange={(event) => setReviewReason(event.target.value)} maxLength={2000} className="min-h-20 rounded-lg border border-input bg-background p-3 text-sm font-normal" placeholder="Required before rejecting this project." /></label>
            <div className="flex flex-wrap gap-2"><button type="button" onClick={() => void submitReview('approve')} disabled={reviewProject.isPending} className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground">Approve</button><button type="button" onClick={() => void submitReview('reject')} disabled={reviewProject.isPending || !reviewReason.trim()} className="rounded-lg border border-destructive/30 px-3 py-2 text-xs font-semibold text-destructive disabled:opacity-40">Reject</button><span className="self-center text-xs text-muted-foreground">Leave unchanged to keep it Pending.</span></div>
          </div>}
        </div>
        {selected.status === 'approved' && <form onSubmit={saveManagement} className="space-y-3 rounded-xl border border-border p-4">
          <h3 className="text-sm font-bold">Public status and ranking</h3>
          <label className="grid gap-1 text-xs font-semibold">Project status<select value={publicStatus} onChange={(event) => setPublicStatus(event.target.value as PublicStatus | '')} className={field}><option value="">Automatic from campaign dates</option><option value="upcoming">Upcoming</option><option value="running">Running</option><option value="inactive">Inactive</option><option value="completed">Completed</option></select></label>
          {publicStatus === 'inactive' && <label className="grid gap-1 text-xs font-semibold">Reason for inactivity<textarea value={inactiveReason} onChange={(event) => setInactiveReason(event.target.value)} required maxLength={2000} className="min-h-20 rounded-lg border border-input bg-background p-3 text-sm font-normal" /></label>}
          <label className="grid gap-1 text-xs font-semibold">Display rank<input type="number" min={1} max={1000000} required value={rank} onChange={(event) => setRank(event.target.value)} className={field} /></label>
          <p className="text-[11px] leading-5 text-muted-foreground">Automatic status uses linked campaign dates; a manual status stays in place until changed back to Automatic. Rank is unique within the project status.</p>
          <button type="submit" disabled={updateManagement.isPending || (publicStatus === 'inactive' && !inactiveReason.trim())} className="min-h-10 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50">{updateManagement.isPending ? 'Saving…' : 'Save status and rank'}</button>
        </form>}
      </div>
      {section === 'edit' && <AdminProjectDeskPanel key={`edit-${selected.id}`} projectId={selected.id} initialTab="projects" allowedTabs={['projects']} startEditing onReturn={() => setSection(null)} />}
      {section === 'campaigns' && <AdminProjectDeskPanel key={`campaigns-${selected.id}`} projectId={selected.id} initialTab="campaigns" allowedTabs={['campaigns']} />}
      {section === 'activity' && <div className="border-t border-border/70 p-5"><AdminActivityFeed projectId={selected.id} /></div>}
      {campaignsQuery.isError && <p role="alert" className="border-t border-destructive/20 p-4 text-xs text-destructive">Campaigns could not load. Retry from the campaign section.</p>}
      {!campaignsQuery.isLoading && selectedCampaigns.length > 0 && <p className="border-t border-border/70 px-5 py-3 text-xs text-muted-foreground">{selectedCampaigns.length} linked campaign{selectedCampaigns.length === 1 ? '' : 's'} retained with this project.</p>}
    </section>}
  </main>;
}
