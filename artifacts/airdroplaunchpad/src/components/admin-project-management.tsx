import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getListAdminProjectCampaignsQueryKey,
  getListAdminProjectsQueryKey,
  getListPublicProjectsQueryKey,
  getGetAdminProjectListingSettingsQueryKey,
  getListAdminProjectStatusHistoryQueryKey,
  getListProjectRevisionHistoryQueryKey,
  useArchiveProject,
  useGetAdminProjectListingSettings,
  useListAdminProjectCampaigns,
  useListAdminProjects,
  useListAdminProjectStatusHistory,
  useListProjectRevisionHistory,
  useReviewProject,
  useUpdateProjectListingSettings,
  useUpdateProjectReviewStage,
  useUpdateProjectManagement,
} from '@workspace/api-client-react';
import type { ProjectRecord } from '@workspace/api-client-react';
import AdminActivityFeed from '@/components/admin-activity-feed';
import AdminProjectDeskPanel from '@/components/admin-project-desk-panel';
import SupportInbox from '@/components/support-inbox';

const OfficialCampaignAdmin = lazy(() => import('@/components/official-campaign-admin'));
const AdminCommunityVoting = lazy(() => import('@/components/admin-community-voting'));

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
  const [statusChangeReason, setStatusChangeReason] = useState('');
  const [statusFeedback, setStatusFeedback] = useState('');
  const [rank, setRank] = useState('1');
  const [reviewReason, setReviewReason] = useState('');
  const [reviewFeedback, setReviewFeedback] = useState('');
  const [section, setSection] = useState<'edit' | 'campaigns' | 'activity' | 'owner-access' | 'history' | 'communication' | 'settings' | 'official-campaign' | 'community-voting' | null>(null);
  const listingSettingsQuery = useGetAdminProjectListingSettings({ query: { queryKey: getGetAdminProjectListingSettingsQueryKey() } });
  const updateListingSettings = useUpdateProjectListingSettings();
  const updateReviewStage = useUpdateProjectReviewStage();
  const [requiredDocuments, setRequiredDocuments] = useState<string[]>([]);
  const [maxDocumentSizeMb, setMaxDocumentSizeMb] = useState('20');
  const [settingsFeedback, setSettingsFeedback] = useState('');

  const projects = projectsQuery.data?.items ?? [];
  const selected = projects.find((item) => item.id === selectedId) ?? null;
  const revisionHistory = useListProjectRevisionHistory(selected?.id ?? '', { query: { enabled: Boolean(selected?.id), queryKey: getListProjectRevisionHistoryQueryKey(selected?.id ?? '') } });
  const statusHistory = useListAdminProjectStatusHistory(selected?.id ?? '', { query: { enabled: Boolean(selected?.id), queryKey: getListAdminProjectStatusHistoryQueryKey(selected?.id ?? '') } });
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
    if (listingSettingsQuery.data) {
      setRequiredDocuments(listingSettingsQuery.data.requiredDocuments);
      setMaxDocumentSizeMb(String(listingSettingsQuery.data.maxDocumentSizeBytes / 1_048_576));
    }
  }, [listingSettingsQuery.data?.maxDocumentSizeBytes, listingSettingsQuery.data?.requiredDocuments.join(',')]);

  useEffect(() => {
    if (!selectedId && visible.length) setSelectedId(visible[0].id);
    else if (selectedId && !projects.some((project) => project.id === selectedId)) setSelectedId(visible[0]?.id ?? null);
  }, [projects, selectedId, visible]);
  useEffect(() => {
    if (!selected) return;
    setPublicStatus(selected.projectStatusOverride ?? '');
    setStatusChangeReason(selected.inactiveReason ?? '');
    setStatusFeedback('');
    setRank(String(Math.max(1, selected.displayOrder ?? 1)));
    setReviewReason(selected.reviewReason ?? '');
    setSection(null);
  }, [selected?.id, selected?.projectStatusOverride, selected?.inactiveReason, selected?.displayOrder, selected?.reviewReason]);

  const refresh = async () => Promise.all([
    client.invalidateQueries({ queryKey: getListAdminProjectsQueryKey() }),
    client.invalidateQueries({ queryKey: getListAdminProjectCampaignsQueryKey() }),
    client.invalidateQueries({ queryKey: getListPublicProjectsQueryKey() }),
    ...(selected?.id ? [client.invalidateQueries({ queryKey: getListAdminProjectStatusHistoryQueryKey(selected.id) })] : []),
  ]);

  const submitReview = async (decision: 'approve' | 'request_changes' | 'reject') => {
    if (!selected) return;
    const reason = reviewReason.trim();
    if (decision !== 'approve' && !reason) return;
    setReviewFeedback('');
    try {
      await reviewProject.mutateAsync({
        projectId: selected.id,
        data: { decision, reason: decision === 'approve' ? null : reason },
      });
      await refresh();
      setReviewReason('');
      setReviewFeedback(decision === 'approve' ? 'Project approved.' : decision === 'request_changes' ? 'Correction request sent to the owner.' : 'Project rejected.');
    } catch {
      setReviewFeedback('The review action failed. The project remains in its last confirmed state; retry after checking the listing.');
    }
  };

  const moveToVerification = async () => {
    if (!selected) return;
    setReviewFeedback('');
    try {
      await updateReviewStage.mutateAsync({ projectId: selected.id, data: { reviewStage: 'under_verification' } });
      await refresh();
      setReviewFeedback('Project moved to under verification.');
    } catch {
      setReviewFeedback('The verification stage could not be updated. The project remains unchanged.');
    }
  };

  const saveManagement = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selected) return;
    const numericRank = Number(rank);
    if (!Number.isInteger(numericRank) || numericRank < 1) return;
    const nextOverride = publicStatus || null;
    const statusOverrideChanged = nextOverride !== (selected.projectStatusOverride ?? null);
    const reason = statusChangeReason.trim();
    if (statusOverrideChanged && !reason) return;
    if (publicStatus === 'inactive' && !reason) return;
    setStatusFeedback('');
    try {
      await updateManagement.mutateAsync({
        projectId: selected.id,
        data: {
          projectStatusOverride: nextOverride,
          inactiveReason: publicStatus === 'inactive' ? reason : null,
          statusChangeReason: reason || null,
          displayOrder: numericRank,
        },
      });
      await refresh();
      setStatusFeedback('Status and rank saved. The change is in the status history below.');
    } catch (error) {
      setStatusFeedback(error instanceof Error ? error.message : 'Status could not be saved. The project remains unchanged.');
    }
  };

  const removeProject = async () => {
    if (!selected || !window.confirm(`Remove ${selected.name} from public and owner lists? Campaign, reward, payment, and audit records will be retained.`)) return;
    try {
      await archiveProject.mutateAsync({ projectId: selected.id });
      setSelectedId(null);
      await refresh();
    } catch {
      // Keep the selected project available for a retry.
    }
  };

  const selectedCampaigns = (campaignsQuery.data?.items ?? []).filter((campaign) => campaign.projectId === selected?.id);
  const saveListingSettings = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const sizeMb = Number(maxDocumentSizeMb);
    const size = sizeMb * 1_048_576;
    if (!Number.isInteger(size) || size < 1_048_576 || size > 104_857_600) {
      setSettingsFeedback('Choose a document limit from 1 MB to 100 MB.');
      return;
    }
    try {
      await updateListingSettings.mutateAsync({ data: { requiredDocuments: requiredDocuments as ('whitepaper' | 'roadmap' | 'pitch_deck' | 'tokenomics' | 'audit' | 'supporting' | 'other')[], maxDocumentSizeBytes: size } });
      await client.invalidateQueries({ queryKey: getGetAdminProjectListingSettingsQueryKey() });
      setSettingsFeedback('Document requirements saved.');
    } catch {
      setSettingsFeedback('Document requirements could not be saved. Your previous settings remain active.');
    }
  };

  return <main className="mt-8 space-y-5" data-testid="admin-project-management">
    <header className="rounded-2xl bg-[#173f45] p-6 text-[#f3f4e8] sm:p-8">
      <p className="font-mono text-[10px] uppercase tracking-[.18em] text-[#b5d7c8]">Admin / Project Management</p>
      <h1 className="font-display mt-2 text-3xl font-bold">Project Management</h1>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-[#d1e1d9]">Review each listing, set its public status and rank, and keep its related records connected.</p>
    </header>

    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-muted-foreground">{projectsQuery.isLoading ? 'Loading projects…' : `${projects.length} projects · ${projects.filter((item) => item.status === 'review_pending' || item.status === 'changes_requested').length} pending`}</p>
      <button type="button" onClick={() => setSection((current) => current === 'official-campaign' ? null : 'official-campaign')} className="min-h-10 rounded-lg border border-primary/30 px-3 text-sm font-semibold text-primary hover:bg-primary/5" data-testid="button-official-campaign-settings">Official campaign settings</button>
      <button type="button" onClick={() => setSection((current) => current === 'community-voting' ? null : 'community-voting')} className="min-h-10 rounded-lg border border-primary/30 px-3 text-sm font-semibold text-primary hover:bg-primary/5" data-testid="button-admin-community-voting">Community E-Voting</button>
      <button type="button" onClick={() => setSection((current) => current === 'owner-access' ? null : 'owner-access')} className="min-h-10 rounded-lg border border-border px-3 text-sm font-semibold hover:bg-secondary">Owner access requests</button>
      <button type="button" onClick={() => setSection((current) => current === 'settings' ? null : 'settings')} className="min-h-10 rounded-lg border border-border px-3 text-sm font-semibold hover:bg-secondary">Document requirements</button>
    </div>
    {section === 'official-campaign' && <Suspense fallback={<div role="status" className="rounded-xl border border-border p-5 text-sm text-muted-foreground">Loading official campaign settings…</div>}>
      <OfficialCampaignAdmin showOfficialInformation={false} />
    </Suspense>}
    {section === 'community-voting' && <Suspense fallback={<div role="status" className="rounded-xl border border-border p-5 text-sm text-muted-foreground">Loading Community E-Voting…</div>}>
      <AdminCommunityVoting />
    </Suspense>}
    {section === 'owner-access' && <AdminProjectDeskPanel initialTab="access" allowedTabs={['access']} />}
    {section === 'settings' && <form onSubmit={saveListingSettings} className={`${box} space-y-4 p-5`} data-testid="form-project-document-settings">
      <div><p className="font-mono text-[10px] uppercase tracking-wide text-primary">Listing policy</p><h2 className="font-display mt-1 text-xl font-bold">Required project documents</h2><p className="mt-1 text-xs text-muted-foreground">These requirements guide owner forms and are checked before submission.</p></div>
      {listingSettingsQuery.isError && <p role="alert" className="text-sm text-destructive">Settings could not load. <button type="button" onClick={() => void listingSettingsQuery.refetch()} className="underline">Retry</button></p>}
      <fieldset className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4"><legend className="mb-2 text-xs font-semibold">Required roles</legend>{['whitepaper','roadmap','pitch_deck','tokenomics','audit','supporting','other'].map((role) => <label key={role} className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs capitalize"><input type="checkbox" checked={requiredDocuments.includes(role)} onChange={(event) => setRequiredDocuments((current) => event.target.checked ? [...current, role] : current.filter((item) => item !== role))} className="accent-primary" />{role.replaceAll('_', ' ')}</label>)}</fieldset>
      <label className="block max-w-sm text-xs font-semibold">Maximum document size in MB<input type="number" min={1} max={100} step={1} value={maxDocumentSizeMb} onChange={(event) => setMaxDocumentSizeMb(event.target.value)} className={`${field} mt-1 w-full`} /></label>
      {settingsFeedback && <p role="status" className="text-xs text-primary">{settingsFeedback}</p>}
      <button type="submit" disabled={updateListingSettings.isPending || listingSettingsQuery.isLoading || listingSettingsQuery.isError || !listingSettingsQuery.data} className="min-h-10 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50">{updateListingSettings.isPending ? 'Saving…' : 'Save document settings'}</button>
    </form>}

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
                <span className="text-xs font-semibold">{approvalLabel(project.status)}{(project.status === 'review_pending' || project.status === 'changes_requested') && <span className="mt-1 block font-mono text-[9px] font-normal uppercase tracking-wide text-muted-foreground">{project.reviewStage.replace('_', ' ')}</span>}</span>
              <span className="text-xs capitalize">{project.status === 'approved' ? project.projectStatus ?? 'inactive' : '—'}</span>
              <span className="text-xs text-muted-foreground">Rank {project.displayOrder ?? '—'}</span>
            </button>)}</div>}
    </section>

    {selected && <section className={`${box} overflow-hidden`} data-testid={`admin-project-workspace-${selected.id}`}>
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border/70 p-5">
         <div><p className="font-mono text-[10px] uppercase tracking-wide text-primary">Project listing · v{selected.version} · approved v{selected.approvedVersion}</p><h2 className="font-display mt-1 text-2xl font-bold">{selected.name}</h2><p className="mt-1 text-xs text-muted-foreground">{selected.ownerEmail ?? 'Owner email unavailable'} · Submitted {selected.submittedAt ? new Date(selected.submittedAt).toLocaleString() : 'Not submitted'} · Review stage {selected.reviewStage.replace('_', ' ')}</p></div>
          <div className="flex flex-wrap gap-2"><button type="button" onClick={() => setSection((current) => current === 'edit' ? null : 'edit')} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary">Edit details</button><button type="button" onClick={() => setSection((current) => current === 'campaigns' ? null : 'campaigns')} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary">Campaigns and tasks</button><button type="button" onClick={() => setSection((current) => current === 'activity' ? null : 'activity')} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary">Activity history</button><button type="button" onClick={() => setSection((current) => current === 'history' ? null : 'history')} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary">Edit history</button><button type="button" onClick={() => setSection((current) => current === 'communication' ? null : 'communication')} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary">Communication</button><button type="button" onClick={() => void removeProject()} disabled={archiveProject.isPending} className="rounded-lg border border-destructive/30 px-3 py-2 text-xs font-semibold text-destructive hover:bg-destructive/5 disabled:opacity-50">{archiveProject.isPending ? 'Archiving…' : 'Archive project'}</button></div>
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
             <label className="grid gap-1 text-xs font-semibold">Review note<textarea value={reviewReason} onChange={(event) => setReviewReason(event.target.value)} maxLength={2000} className="min-h-20 rounded-lg border border-input bg-background p-3 text-sm font-normal" placeholder="Required for a correction request or rejection." /></label>
             <div className="flex flex-wrap gap-2"><button type="button" onClick={() => void submitReview('approve')} disabled={reviewProject.isPending} className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground">Approve</button><button type="button" onClick={() => void submitReview('request_changes')} disabled={reviewProject.isPending || !reviewReason.trim()} className="rounded-lg border border-amber-400/50 px-3 py-2 text-xs font-semibold text-amber-900 disabled:opacity-40">Request changes</button><button type="button" onClick={() => void submitReview('reject')} disabled={reviewProject.isPending || !reviewReason.trim()} className="rounded-lg border border-destructive/30 px-3 py-2 text-xs font-semibold text-destructive disabled:opacity-40">Reject</button></div>
             {selected.status === 'review_pending' && selected.reviewStage === 'submitted' && <button type="button" onClick={() => void moveToVerification()} disabled={updateReviewStage.isPending} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary disabled:opacity-50">{updateReviewStage.isPending ? 'Updating…' : 'Move to under verification'}</button>}
             <span className="text-xs text-muted-foreground">Stage: {selected.reviewStage.replace('_', ' ')}</span>
             {reviewFeedback && <p role="status" aria-live="polite" className="w-full text-xs text-primary">{reviewFeedback}</p>}
          </div>}
        </div>
        {selected.status === 'approved' && <form onSubmit={saveManagement} className="space-y-3 rounded-xl border border-border p-4">
          <h3 className="text-sm font-bold">Project lifecycle status and ranking</h3>
          <label className="grid gap-1 text-xs font-semibold">Lifecycle status<select value={publicStatus} onChange={(event) => { setPublicStatus(event.target.value as PublicStatus | ''); setStatusChangeReason(''); setStatusFeedback(''); }} className={field}><option value="">Automatic from campaign dates</option><option value="upcoming">Upcoming</option><option value="running">Running</option><option value="inactive">Inactive</option><option value="completed">Completed</option></select></label>
          {(publicStatus === 'inactive' || (publicStatus || null) !== (selected.projectStatusOverride ?? null)) && <label className="grid gap-1 text-xs font-semibold">Reason for this status change<textarea value={statusChangeReason} onChange={(event) => setStatusChangeReason(event.target.value)} required maxLength={2000} className="min-h-20 rounded-lg border border-input bg-background p-3 text-sm font-normal" /><span className="text-[10px] font-normal text-muted-foreground">Required for manual status changes. For Inactive, this reason is also shown with the public listing.</span></label>}
          {statusFeedback && <p role="status" className="text-xs text-muted-foreground" data-testid="status-project-management-feedback">{statusFeedback}</p>}
          <label className="grid gap-1 text-xs font-semibold">Display rank<input type="number" min={1} max={1000000} required value={rank} onChange={(event) => setRank(event.target.value)} className={field} /></label>
          <p className="text-[11px] leading-5 text-muted-foreground">Automatic status uses linked campaign dates; a manual status stays in place until changed back to Automatic. Rank is unique within the project status.</p>
          <button type="submit" disabled={updateManagement.isPending || (publicStatus === 'inactive' && !statusChangeReason.trim()) || (((publicStatus || null) !== (selected.projectStatusOverride ?? null)) && !statusChangeReason.trim())} className="min-h-10 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50">{updateManagement.isPending ? 'Saving…' : 'Save status and rank'}</button>
        </form>}
        {selected.status === 'approved' && <section className="space-y-3 rounded-xl border border-border p-4" aria-labelledby="project-status-history-heading" data-testid="project-status-history">
          <div><h3 id="project-status-history-heading" className="text-sm font-bold">Project status history</h3><p className="mt-1 text-[11px] text-muted-foreground">Each manual change records the prior status, new status, Admin account, time, and reason.</p></div>
          {statusHistory.isLoading ? <div role="status" className="skeleton h-16 rounded-lg" /> : statusHistory.isError ? <p role="alert" className="text-xs text-destructive">Status history could not load. <button type="button" onClick={() => void statusHistory.refetch()} className="underline">Retry</button></p> : !statusHistory.data?.items.length ? <p className="text-xs text-muted-foreground">No status changes have been recorded.</p> : statusHistory.data.items.map((entry) => <article key={entry.id} className="rounded-lg bg-background/70 p-3" data-testid={`project-status-history-entry-${entry.id}`}>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs"><strong className="capitalize">{entry.previousStatus ?? 'Unlisted'} → {entry.nextStatus}</strong><time className="text-muted-foreground">{new Date(entry.createdAt).toLocaleString()}</time></div>
            <p className="mt-1 break-all text-[10px] text-muted-foreground">Admin ID: {entry.adminUserId ?? 'Unavailable'}</p>
            <p className="mt-1 text-xs leading-5">{entry.reason || 'No reason was recorded.'}</p>
          </article>)}
        </section>}
      </div>
      {section === 'edit' && <AdminProjectDeskPanel key={`edit-${selected.id}`} projectId={selected.id} initialTab="projects" allowedTabs={['projects']} startEditing onReturn={() => setSection(null)} />}
      {section === 'campaigns' && <AdminProjectDeskPanel key={`campaigns-${selected.id}`} projectId={selected.id} initialTab="campaigns" allowedTabs={['campaigns']} />}
      {section === 'activity' && <div className="border-t border-border/70 p-5"><AdminActivityFeed projectId={selected.id} /></div>}
      {section === 'history' && <div className="space-y-3 border-t border-border/70 p-5" data-testid="section-project-revision-history"><div><h3 className="font-display text-lg font-bold">Project edit history</h3><p className="text-xs text-muted-foreground">Recorded Admin changes, version, actor and timestamp.</p></div>{revisionHistory.isLoading ? <div role="status" className="skeleton h-20 rounded-xl" /> : revisionHistory.isError ? <p role="alert" className="text-sm text-destructive">Edit history could not load. <button type="button" onClick={() => void revisionHistory.refetch()} className="underline">Retry</button></p> : !revisionHistory.data?.items.length ? <p className="text-sm text-muted-foreground">No Admin edit history is available for this project.</p> : revisionHistory.data.items.map((entry) => <article key={entry.id} className="rounded-xl border border-border bg-background/60 p-4"><div className="flex flex-wrap justify-between gap-2 text-xs"><strong>Version {entry.version}</strong><time>{new Date(entry.createdAt).toLocaleString()}</time></div><p className="mt-1 text-xs text-muted-foreground">{entry.actorEmail ?? 'Admin'}{entry.reason ? ` · ${entry.reason}` : ''}</p><details className="mt-3"><summary className="cursor-pointer text-xs font-semibold text-primary">Compare saved snapshots</summary><div className="mt-2 grid gap-3 md:grid-cols-2"><pre className="max-h-64 overflow-auto rounded-lg bg-card p-3 text-[10px]">{JSON.stringify(entry.beforeSnapshot, null, 2)}</pre><pre className="max-h-64 overflow-auto rounded-lg bg-card p-3 text-[10px]">{JSON.stringify(entry.afterSnapshot, null, 2)}</pre></div></details></article>)}</div>}
      {section === 'communication' && <div className="space-y-2 border-t border-border/70 p-5"><p className="text-xs leading-5 text-muted-foreground">Project context is available in the conversation list where threads were linked by the owner. The API provides a shared queue; choose a thread labeled with this project to review its messages.</p><SupportInbox admin /></div>}
      {campaignsQuery.isError && <p role="alert" className="border-t border-destructive/20 p-4 text-xs text-destructive">Campaigns could not load. Retry from the campaign section.</p>}
      {!campaignsQuery.isLoading && selectedCampaigns.length > 0 && <p className="border-t border-border/70 px-5 py-3 text-xs text-muted-foreground">{selectedCampaigns.length} linked campaign{selectedCampaigns.length === 1 ? '' : 's'} retained with this project.</p>}
    </section>}
  </main>;
}
