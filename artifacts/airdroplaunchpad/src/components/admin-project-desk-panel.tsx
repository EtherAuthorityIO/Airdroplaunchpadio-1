import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Check, CircleAlert, FileCheck2, FolderKanban, LoaderCircle, LockKeyhole, RefreshCw, ShieldCheck, UsersRound } from 'lucide-react';
import {
  getGetProjectOwnerAccessQueryKey, getListAdminProjectCampaignsQueryKey, getListAdminProjectOwnerRequestsQueryKey,
  getListAdminProjectsQueryKey, getListDiscoveryCampaignsQueryKey, getListMyProjectsQueryKey, getListPublicProjectsQueryKey,
  useAdminUpdateProject, useAdminUpdateProjectCampaign, useDecideProjectOwnerRequest, useListAdminProjectCampaigns,
  useListAdminProjectOwnerRequests, useListAdminProjects, useRequestProjectAssetUploadUrl, useReviewProject,
  useReviewProjectCampaign, useUpdateProjectCampaignControls, useUpdateProjectControls,
} from '@workspace/api-client-react';
import type { ProjectCampaignPatch, ProjectCampaignRecord, ProjectInput, ProjectRecord, ProjectOwnerRequestItem } from '@workspace/api-client-react';
import { CampaignConfigurationForm, ProjectListingForm } from '@/components/project-desk-panel';
import { uploadSignedImage, uploadSignedProjectDocument } from '@/lib/upload';
import { AdminFieldError, AdminGuidance } from '@/components/admin-guidance';

const box = 'rounded-2xl border border-card-border bg-card shadow-sm';
const dateText = (value?: string | null) => value ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : '—';
const apiErrorMessage = (error: unknown) => {
  if (!error || typeof error !== 'object' || !('data' in error)) return null;
  const data = error.data;
  if (!data || typeof data !== 'object' || !('error' in data)) return null;
  const body = data.error;
  if (!body || typeof body !== 'object' || !('message' in body)) return null;
  return typeof body.message === 'string' ? body.message : null;
};
type ReviewTab = 'access' | 'projects' | 'campaigns';
type PendingDecision =
  | { kind: 'owner' | 'campaign'; id: string; decision: 'approve' | 'reject' }
  | { kind: 'project'; id: string; decision: 'approve' | 'reject' | 'request_changes' };

export default function AdminProjectDeskPanel({ initialTab = 'access', allowedTabs, projectId, initialProjectStatus, startEditing = false }: { initialTab?: ReviewTab; allowedTabs?: ReviewTab[]; projectId?: string; initialProjectStatus?: ProjectRecord['status']; startEditing?: boolean } = {}) {
  const client = useQueryClient();
  const requests = useListAdminProjectOwnerRequests({ query: { queryKey: getListAdminProjectOwnerRequestsQueryKey() } });
  const projects = useListAdminProjects({ query: { queryKey: getListAdminProjectsQueryKey() } });
  const campaigns = useListAdminProjectCampaigns({ query: { queryKey: getListAdminProjectCampaignsQueryKey() } });
  const decideRequest = useDecideProjectOwnerRequest();
  const updateProject = useAdminUpdateProject();
  const uploadUrl = useRequestProjectAssetUploadUrl();
  const reviewProject = useReviewProject();
  const projectControls = useUpdateProjectControls();
  const updateCampaign = useAdminUpdateProjectCampaign();
  const reviewCampaign = useReviewProjectCampaign();
  const campaignControls = useUpdateProjectCampaignControls();
  const [tab, setTab] = useState<ReviewTab>(initialTab);
  const [projectEditing, setProjectEditing] = useState<ProjectRecord | null>(null);
  const [campaignEditing, setCampaignEditing] = useState<ProjectCampaignRecord | null>(null);
  const [feedback, setFeedback] = useState('');
  const [reviewReason, setReviewReason] = useState('');
  const [pendingDecision, setPendingDecision] = useState<PendingDecision | null>(null);
  const autoEditStarted = useRef(false);
  const visibleProjects = (projects.data?.items ?? []).filter((project) => (
    (!projectId || project.id === projectId)
    && (!initialProjectStatus || project.status === initialProjectStatus)
  ));
  const visibleCampaigns = (campaigns.data?.items ?? []).filter((campaign) => !projectId || campaign.projectId === projectId);
  useEffect(() => {
    if (!startEditing || autoEditStarted.current || projectEditing || !projectId) return;
    const project = visibleProjects.find((item) => item.id === projectId);
    if (project) {
      autoEditStarted.current = true;
      setProjectEditing(project);
    }
  }, [projectId, projectEditing, startEditing, visibleProjects]);

  const refresh = async () => Promise.all([
    client.invalidateQueries({ queryKey: getListAdminProjectOwnerRequestsQueryKey() }),
    client.invalidateQueries({ queryKey: getListAdminProjectsQueryKey() }),
    client.invalidateQueries({ queryKey: getListAdminProjectCampaignsQueryKey() }),
    client.invalidateQueries({ queryKey: getListMyProjectsQueryKey() }),
    client.invalidateQueries({ queryKey: getListPublicProjectsQueryKey() }),
    client.invalidateQueries({ queryKey: getListDiscoveryCampaignsQueryKey() }),
    client.invalidateQueries({ predicate: (query) => {
      const route = query.queryKey[0];
      return typeof route === 'string' && route.startsWith('/api/projects/') && route !== getListPublicProjectsQueryKey()[0];
    } }),
    client.invalidateQueries({ queryKey: getGetProjectOwnerAccessQueryKey() }),
  ]);
  const decide = async () => {
    if (!pendingDecision) return;
    const task = pendingDecision;
    const reason = reviewReason.trim();
    try {
      if (task.kind === 'owner') {
        await decideRequest.mutateAsync({ requestId: task.id, data: { decision: task.decision, reason: reason || null } });
      } else if (task.kind === 'project') {
        await reviewProject.mutateAsync({ projectId: task.id, data: { decision: task.decision, reason: reason || null } });
      } else {
        await reviewCampaign.mutateAsync({ campaignId: task.id, data: { decision: task.decision, reason: reason || null } });
      }
      await refresh();
      setPendingDecision(null);
      setReviewReason('');
      setFeedback(`${task.kind === 'owner' ? 'Owner request' : task.kind === 'project' ? 'Project listing' : 'Campaign'} ${task.decision === 'approve' ? 'approved' : task.decision === 'request_changes' ? 'returned for corrections' : 'rejected'}.`);
    } catch {
      setFeedback('The review decision could not be saved. The item remains in its last confirmed state.');
    }
  };
  const saveProject = async (data: ProjectInput, files: { logo: File | null; banner: File | null; gallery: File[]; documents: File[] }) => {
    if (!projectEditing) return;
    try {
      let payload = data;
      for (const kind of ['logo', 'banner'] as const) {
        const file = files[kind];
        if (!file) continue;
        const signed = await uploadUrl.mutateAsync({ projectId: projectEditing.id, data: { assetKind: kind, fileName: file.name, size: file.size, contentType: file.type as 'image/png' | 'image/jpeg' | 'image/webp' } });
        await uploadSignedImage(signed.uploadURL, file, kind);
        payload = { ...payload, [kind === 'logo' ? 'logoPath' : 'bannerPath']: signed.objectPath };
      }
      const galleryPaths = [...(payload.projectImages ?? [])];
      for (const file of files.gallery) {
        const signed = await uploadUrl.mutateAsync({ projectId: projectEditing.id, data: { assetKind: 'gallery', fileName: file.name, size: file.size, contentType: file.type as 'image/png' | 'image/jpeg' | 'image/webp' } });
        await uploadSignedImage(signed.uploadURL, file, 'gallery');
        galleryPaths.push(signed.objectPath);
      }
      if (files.gallery.length) payload = { ...payload, projectImages: galleryPaths };
      const uploadedDocuments: NonNullable<ProjectInput['projectDocuments']> = [];
      for (const file of files.documents) {
        const signed = await uploadUrl.mutateAsync({ projectId: projectEditing.id, data: { assetKind: 'document', fileName: file.name, size: file.size, contentType: 'application/pdf' } });
        await uploadSignedProjectDocument(signed.uploadURL, file);
        uploadedDocuments.push({ id: crypto.randomUUID(), fileName: file.name, objectPath: signed.objectPath, size: file.size });
      }
      if (uploadedDocuments.length) payload = { ...payload, projectDocuments: [...(payload.projectDocuments ?? []), ...uploadedDocuments] };
      await updateProject.mutateAsync({ projectId: projectEditing.id, data: payload });
      await refresh();
      setProjectEditing(null);
      setFeedback('Project changes saved. Review status and public visibility remain controlled by Admin approval.');
    } catch {
      setFeedback('Project changes could not be saved. Check the listing details and signed media uploads, then retry.');
    }
  };
  const saveCampaign = async (data: ProjectCampaignPatch): Promise<ProjectCampaignRecord | null> => {
    if (!campaignEditing) return null;
    try {
      const saved = await updateCampaign.mutateAsync({ campaignId: campaignEditing.id, data });
      setCampaignEditing(saved);
      try {
        await refresh();
        setFeedback('Campaign section saved. Changes are awaiting Admin review; the last approved version remains public.');
      } catch {
        setFeedback('Campaign section saved successfully, but the Admin list could not refresh. The saved campaign is still open in this editor.');
      }
      return saved;
    } catch (error) {
      setFeedback(apiErrorMessage(error) ?? 'Campaign section could not be saved. No changes were confirmed; please retry.');
      return null;
    }
  };
  const pendingCount = (requests.data?.items ?? []).filter((item) => item.status === 'pending').length;
  const awaitingProjects = visibleProjects.filter((item) => item.status === 'review_pending').length;
  const awaitingCampaigns = visibleCampaigns.filter((item) => item.status === 'review_pending').length;
  const stats = [
    { label: 'Owner requests', value: requests.isLoading ? '—' : pendingCount, note: 'awaiting decision', icon: UsersRound },
    { label: 'Project listings', value: projects.isLoading ? '—' : awaitingProjects, note: 'awaiting review', icon: FolderKanban },
    { label: 'Campaigns', value: campaigns.isLoading ? '—' : awaitingCampaigns, note: 'awaiting review', icon: FileCheck2 },
  ];
  const startDecision = (kind: 'owner' | 'project' | 'campaign', id: string, decision: 'approve' | 'reject' | 'request_changes') => {
    const title = decision === 'approve' ? 'Approve' : decision === 'request_changes' ? 'Request changes' : 'Reject';
    if (!window.confirm(`${title} this ${kind === 'owner' ? 'owner-access request' : kind === 'project' ? 'project listing' : 'campaign configuration'}?`)) return;
    setReviewReason('');
    setPendingDecision({ kind, id, decision } as PendingDecision);
  };
  const toggleProject = (project: ProjectRecord, field: 'isEnabled' | 'isLocked') => {
    projectControls.mutate({ projectId: project.id, data: { [field]: !project[field] } }, {
      onSuccess: async () => { await refresh(); setFeedback(`Project ${field === 'isEnabled' ? (!project.isEnabled ? 'enabled' : 'disabled') : (!project.isLocked ? 'locked' : 'unlocked')}.`); },
      onError: () => setFeedback('Project control could not be changed.'),
    });
  };
  const toggleCampaign = (campaign: ProjectCampaignRecord, field: 'isEnabled' | 'isLocked') => {
    campaignControls.mutate({ campaignId: campaign.id, data: { [field]: !campaign[field] } }, {
      onSuccess: async () => { await refresh(); setFeedback(`Campaign ${field === 'isEnabled' ? (!campaign.isEnabled ? 'enabled' : 'disabled') : (!campaign.isLocked ? 'locked' : 'unlocked')}.`); },
      onError: (error) => setFeedback(apiErrorMessage(error) ?? 'Campaign control could not be changed. No change was confirmed.'),
    });
  };

  return <div className="mt-8 space-y-6" data-testid="section-admin-project-desk">
    <header className="overflow-hidden rounded-2xl bg-[#173f45] text-[#f3f4e8]">
      <div className="grid-field relative grid gap-5 p-6 sm:p-8 lg:grid-cols-[1fr_auto] lg:items-end">
        <div><p className="font-mono text-[10px] uppercase tracking-[.18em] text-[#b2d3c9]">Administration / listings & campaigns</p><h2 className="font-display mt-2 text-3xl font-bold">Project Desk control</h2><p className="mt-2 max-w-xl text-sm leading-6 text-[#d1e1d9]">Review ownership and submissions before publication. Prior approved project data stays public while a revised version is awaiting approval.</p></div>
        <span className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-xs text-[#d1e1d9]"><ShieldCheck className="h-4 w-4" />Admin review controls visibility</span>
      </div>
    </header>
     <AdminGuidance
       purpose="Review owner-access requests, project listings, and campaign submissions before they enter their existing approved state."
       scope="Approval decisions and controls affect the selected account, listing, or campaign; approved snapshots remain distinct from edits and enablement."
       confirm="Choose a queue, inspect the record, and use its review or control action. Approve/reject opens the existing confirmation and note flow; successful changes refresh the queues."
     />
    <div className="grid gap-3 sm:grid-cols-3">{stats.map(({ label, value, note, icon: Icon }) => <div key={label} className={`${box} flex items-center gap-3 p-4`}><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Icon className="h-5 w-5" /></span><div><p className="font-mono text-[9px] uppercase tracking-[.14em] text-muted-foreground">{label}</p><p className="mt-0.5 text-lg font-bold">{value} <span className="text-xs font-normal text-muted-foreground">{note}</span></p></div></div>)}</div>
    <nav aria-label="Project desk administration sections" className="flex flex-wrap gap-2 border-b border-border/80 pb-3">
      {([
        ['access', 'Owner access', requests.data?.items.length ?? null],
        ['projects', 'Project listings', projects.data?.items.length ?? null],
        ['campaigns', 'Campaign setups', campaigns.data?.items.length ?? null],
      ] as const).filter(([key]) => !allowedTabs || allowedTabs.includes(key)).map(([key, title, count]) => <button key={key} aria-pressed={tab === key} onClick={() => { setTab(key); setProjectEditing(null); setCampaignEditing(null); }} className={`inline-flex min-h-10 items-center gap-2 rounded-lg px-3.5 text-sm font-semibold transition-colors ${tab === key ? 'bg-primary text-primary-foreground' : 'border border-border bg-card text-muted-foreground hover:bg-secondary'}`}><span>{title}</span>{count !== null && <span className={`rounded-full px-1.5 py-0.5 font-mono text-[9px] ${tab === key ? 'bg-white/15' : 'bg-muted'}`}>{count}</span>}</button>)}
    </nav>

    {tab === 'access' && <section className={box}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 p-5 sm:px-6"><div><p className="font-mono text-[10px] uppercase tracking-[.15em] text-muted-foreground">Account permissions</p><h3 className="font-display mt-1 text-xl font-bold">Owner-access applications</h3></div><span className="rounded-full bg-secondary px-3 py-1 font-mono text-[10px]">{pendingCount} pending</span></div>
      {requests.isLoading ? <div role="status" className="space-y-3 p-5"><div className="skeleton h-20 rounded-xl" /><div className="skeleton h-20 rounded-xl" /></div> : requests.isError ? <div role="alert" className="p-6 text-sm text-destructive">Owner requests could not load. <button onClick={() => requests.refetch()} className="font-semibold underline">Retry</button></div> : !requests.data?.items.length ? <div className="grid justify-items-center px-5 py-10 text-center"><UsersRound className="h-7 w-7 text-muted-foreground/60" /><p className="mt-3 text-sm font-semibold">No owner-access requests</p><p className="mt-1 text-xs text-muted-foreground">New applications will appear here for review.</p></div> :
        <div className="divide-y divide-border/70">{requests.data.items.map((item: ProjectOwnerRequestItem) => <article key={item.id} className="grid gap-4 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:p-5" data-testid={`owner-request-${item.id}`}><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h4 className="break-all text-sm font-semibold">{item.applicantEmail ?? 'Email unavailable'}</h4><span className={`rounded-full px-2 py-1 font-mono text-[9px] uppercase ${item.status === 'pending' ? 'bg-amber-50 text-amber-900' : item.status === 'approved' ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'}`}>{item.status}</span></div><p className="mt-1 font-mono text-[10px] text-muted-foreground">Received {dateText(item.createdAt)} · Request {item.id.slice(0, 8)}</p><p className="mt-3 whitespace-pre-wrap rounded-lg bg-background/70 p-3 text-sm leading-6 text-muted-foreground">{item.message || 'No note was provided with this application.'}</p></div>{item.status === 'pending' && <div className="flex flex-row gap-2 self-start sm:flex-col"><button onClick={() => startDecision('owner', item.id, 'approve')} disabled={decideRequest.isPending} className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50">Approve access</button><button onClick={() => startDecision('owner', item.id, 'reject')} disabled={decideRequest.isPending} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary disabled:opacity-50">Reject</button></div>}</article>)}</div>}
    </section>}

    {tab === 'projects' && <section className={box}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 p-5 sm:px-6"><div><p className="font-mono text-[10px] uppercase tracking-[.15em] text-muted-foreground">Publication gate</p><h3 className="font-display mt-1 text-xl font-bold">Project listings</h3></div><span className="font-mono text-xs text-muted-foreground">{visibleProjects.length} records</span></div>
      {projectEditing ? <div className="p-4 sm:p-6"><div className="mb-5 flex flex-wrap items-start justify-between gap-3"><div><p className="font-mono text-[10px] uppercase tracking-[.15em] text-primary">Admin edit · {projectEditing.status.replace('_', ' ')}</p><h4 className="font-display mt-1 text-xl font-bold">{projectEditing.name}</h4><p className="mt-1 text-xs text-muted-foreground">Changes to an approved listing enter review; the existing approved snapshot remains public.</p></div><button onClick={() => setProjectEditing(null)} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary">Close editor</button></div><ProjectListingForm key={projectEditing.id} initial={projectEditing} busy={updateProject.isPending || uploadUrl.isPending} onSubmit={saveProject} /></div> :
         projects.isLoading ? <div role="status" className="space-y-3 p-5"><div className="skeleton h-24 rounded-xl" /><div className="skeleton h-24 rounded-xl" /></div> : projects.isError ? <div role="alert" className="p-6 text-sm text-destructive">Project listings failed to load. <button onClick={() => projects.refetch()} className="font-semibold underline">Retry</button></div> : !visibleProjects.length ? <p className="px-5 py-10 text-center text-sm text-muted-foreground">No project listings have been submitted.</p> :
            <div className="divide-y divide-border/70">{visibleProjects.map((project: ProjectRecord) => <article key={project.id} className="p-4 sm:p-5" data-testid={`admin-project-${project.id}`}>
             <div className="mb-3 flex items-center gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-xl bg-secondary font-display text-lg font-bold text-primary">{project.logoPath ? <img className="h-full w-full object-cover" src={`${import.meta.env.BASE_URL.replace(/\/$/, '')}/api/projects/${project.id}/assets/logo`} alt={`${project.name} logo`} /> : project.name.slice(0, 1).toUpperCase()}</span><div className="min-w-0"><p className="break-all text-xs font-semibold">{project.ownerEmail ?? 'Owner email unavailable'}</p><p className="mt-1 text-[10px] text-muted-foreground">Submitted {dateText(project.submittedAt)}</p></div></div>
            <div className="flex flex-wrap items-start justify-between gap-4"><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h4 className="text-base font-bold">{project.name}</h4><span className={`rounded-full px-2 py-1 font-mono text-[9px] uppercase ${project.status === 'approved' ? 'bg-emerald-50 text-emerald-800' : project.status === 'review_pending' || project.status === 'changes_requested' ? 'bg-amber-50 text-amber-900' : project.status === 'rejected' ? 'bg-rose-50 text-rose-800' : 'bg-muted text-muted-foreground'}`}>{project.status.replace('_', ' ')}</span><span className={`rounded-full px-2 py-1 font-mono text-[9px] uppercase ${project.isEnabled ? 'bg-emerald-50 text-emerald-800' : 'bg-muted text-muted-foreground'}`}>{project.isEnabled ? 'enabled' : 'disabled'}</span>{project.isLocked && <span className="rounded-full bg-rose-50 px-2 py-1 font-mono text-[9px] uppercase text-rose-800">locked</span>}</div><p className="mt-1 text-xs text-muted-foreground">{project.network} · {project.tokenName} ({project.tokenSymbol}) · version {project.version} / approved {project.approvedVersion}</p><p className="mt-2 line-clamp-2 text-sm leading-5 text-muted-foreground">{project.description}</p>{project.reviewReason && <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-950">Latest review note: {project.reviewReason}</p>}{!!project.projectDocuments?.length && <div className="mt-3 flex flex-wrap gap-2">{project.projectDocuments.map((document, index) => <a key={document.id} href={`${import.meta.env.BASE_URL.replace(/\/$/, '')}/api/projects/${project.id}/documents/${index}`} target="_blank" rel="noreferrer" className="rounded-md border border-border px-2.5 py-1.5 text-[10px] font-semibold text-primary hover:border-primary/40">Review PDF · {document.fileName}</a>)}</div>}</div>
               <div className="flex flex-wrap gap-2"><button onClick={() => setProjectEditing(project)} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary">{project.status === 'review_pending' ? 'Review submission' : 'Edit listing'}</button>{project.status === 'review_pending' && <><button onClick={() => startDecision('project', project.id, 'approve')} disabled={reviewProject.isPending} className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50">Approve</button><button onClick={() => startDecision('project', project.id, 'request_changes')} disabled={reviewProject.isPending} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary disabled:opacity-50">Request changes</button><button onClick={() => startDecision('project', project.id, 'reject')} disabled={reviewProject.isPending} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold text-destructive hover:bg-destructive/5 disabled:opacity-50">Reject</button></>}</div></div>
             <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border/60 pt-3"><span className="mr-1 inline-flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-wide text-muted-foreground"><LockKeyhole className="h-3 w-3" />Controls</span><button onClick={() => toggleProject(project, 'isEnabled')} disabled={projectControls.isPending} className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1.5 text-[10px] font-semibold hover:bg-secondary disabled:opacity-50">{projectControls.isPending && <LoaderCircle className="h-3 w-3 animate-spin" />}{projectControls.isPending ? 'Updating…' : project.isEnabled ? 'Disable listing' : 'Enable listing'}</button><button onClick={() => toggleProject(project, 'isLocked')} disabled={projectControls.isPending} className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1.5 text-[10px] font-semibold hover:bg-secondary disabled:opacity-50">{projectControls.isPending && <LoaderCircle className="h-3 w-3 animate-spin" />}{projectControls.isPending ? 'Updating…' : project.isLocked ? 'Unlock owner edits' : 'Lock owner edits'}</button><span className="ml-auto text-[10px] text-muted-foreground">Updated {dateText(project.updatedAt)}</span></div>
          </article>)}</div>}
    </section>}

    {tab === 'campaigns' && <section className={box}>
     <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 p-5 sm:px-6"><div><p className="font-mono text-[10px] uppercase tracking-[.15em] text-muted-foreground">Campaign integrity</p><h3 className="font-display mt-1 text-xl font-bold">Campaign configurations</h3></div><span className="font-mono text-xs text-muted-foreground">{visibleCampaigns.length} records</span></div>
      {campaignEditing ? <div className="p-4 sm:p-6"><div className="mb-5 flex flex-wrap items-start justify-between gap-3"><div><p className="font-mono text-[10px] uppercase tracking-[.15em] text-primary">Admin configuration edit</p><h4 className="font-display mt-1 text-xl font-bold">{campaignEditing.name}</h4><p className="mt-1 text-xs text-muted-foreground">Save campaign information, tasks, and reward settings independently. Editing configuration does not imply public launch.</p></div><button onClick={() => setCampaignEditing(null)} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary">Close editor</button></div><CampaignConfigurationForm key={campaignEditing.id} initial={campaignEditing} busy={updateCampaign.isPending} sectionedEdit onSectionSave={saveCampaign} onSubmit={saveCampaign} /></div> :
         campaigns.isLoading ? <div role="status" className="space-y-3 p-5"><div className="skeleton h-20 rounded-xl" /><div className="skeleton h-20 rounded-xl" /></div> : campaigns.isError ? <div role="alert" className="p-6 text-sm text-destructive">Campaign configurations failed to load. <button onClick={() => campaigns.refetch()} className="font-semibold underline">Retry</button></div> : !visibleCampaigns.length ? <p className="px-5 py-10 text-center text-sm text-muted-foreground">No campaign configurations are available for review.</p> :
           <div className="divide-y divide-border/70">{visibleCampaigns.map((campaign: ProjectCampaignRecord) => <article key={campaign.id} className="p-4 sm:p-5" data-testid={`admin-campaign-${campaign.id}`}>
            <div className="flex flex-wrap items-start justify-between gap-4"><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h4 className="text-base font-bold">{campaign.name}</h4><span className={`rounded-full px-2 py-1 font-mono text-[9px] uppercase ${campaign.status === 'approved' ? 'bg-emerald-50 text-emerald-800' : campaign.status === 'review_pending' ? 'bg-amber-50 text-amber-900' : campaign.status === 'rejected' ? 'bg-rose-50 text-rose-800' : 'bg-muted text-muted-foreground'}`}>{campaign.status.replace('_', ' ')}</span><span className="rounded-full bg-secondary px-2 py-1 font-mono text-[9px] uppercase">{campaign.network}</span>{campaign.isLocked && <span className="rounded-full bg-rose-50 px-2 py-1 font-mono text-[9px] uppercase text-rose-800">locked</span>}</div><p className="mt-1 text-xs text-muted-foreground">{dateText(campaign.startsAt)} — {dateText(campaign.endsAt)} · {campaign.tasks.length} tasks · Gas paid by {campaign.gasPayer.replace('_', ' ')}</p><p className="mt-1 break-all text-[10px] text-muted-foreground">Campaign contract: <span className="font-mono text-foreground">{campaign.campaignContractAddress ?? 'Not attached yet'}</span></p><p className="mt-2 line-clamp-2 text-sm leading-5 text-muted-foreground">{campaign.description}</p>{campaign.reviewReason && <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-950">Latest review note: {campaign.reviewReason}</p>}</div>
              <div className="flex flex-wrap gap-2"><button onClick={() => setCampaignEditing(campaign)} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary">Edit setup</button>{campaign.status === 'review_pending' && <><button onClick={() => startDecision('campaign', campaign.id, 'approve')} disabled={reviewCampaign.isPending} className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50">Approve</button><button onClick={() => startDecision('campaign', campaign.id, 'reject')} disabled={reviewCampaign.isPending} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary disabled:opacity-50">Reject</button></>}</div></div>
              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
                <span className="mr-1 inline-flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-wide text-muted-foreground"><LockKeyhole className="h-3 w-3" />Controls</span>
                <button
                  onClick={() => toggleCampaign(campaign, 'isEnabled')}
                  disabled={campaignControls.isPending || (!campaign.isEnabled && !campaign.hasPublishedSnapshot)}
                  title={!campaign.isEnabled && !campaign.hasPublishedSnapshot
                    ? campaign.status === 'review_pending' ? 'Admin approval is required before enabling this submitted campaign.' : 'Submit this campaign for Admin review and approval before enabling it.'
                    : undefined}
                  aria-describedby={!campaign.isEnabled && !campaign.hasPublishedSnapshot ? `campaign-enable-help-${campaign.id}` : undefined}
                  className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1.5 text-[10px] font-semibold hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {campaignControls.isPending && <LoaderCircle className="h-3 w-3 animate-spin" />}
                  {campaignControls.isPending ? 'Updating…' : campaign.isEnabled ? 'Disable campaign' : 'Enable campaign'}
                </button>
                <button onClick={() => toggleCampaign(campaign, 'isLocked')} disabled={campaignControls.isPending} className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1.5 text-[10px] font-semibold hover:bg-secondary disabled:opacity-50">
                  {campaignControls.isPending && <LoaderCircle className="h-3 w-3 animate-spin" />}
                  {campaignControls.isPending ? 'Updating…' : campaign.isLocked ? 'Unlock owner edits' : 'Lock owner edits'}
                </button>
                {!campaign.hasPublishedSnapshot && !campaign.isEnabled && <span id={`campaign-enable-help-${campaign.id}`} className="basis-full text-xs text-muted-foreground">
                  {campaign.status === 'review_pending'
                    ? 'This submitted campaign must be approved before enabling it.'
                    : 'Submit this campaign for Admin review and approval before enabling it.'}
                </span>}
              </div>
          </article>)}</div>}
    </section>}

    {pendingDecision && <div role="dialog" aria-modal="true" aria-labelledby="review-dialog-title" className="fixed inset-0 z-50 grid place-items-center bg-[#102d32]/45 p-4">
      <div className="w-full max-w-md rounded-2xl border border-card-border bg-card p-5 shadow-xl sm:p-6"><div className="flex items-start gap-3"><span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${pendingDecision.decision === 'approve' ? 'bg-primary/10 text-primary' : 'bg-amber-100 text-amber-900'}`}>{pendingDecision.decision === 'approve' ? <Check className="h-5 w-5" /> : <CircleAlert className="h-5 w-5" />}</span><div><h3 id="review-dialog-title" className="font-display text-lg font-bold">{pendingDecision.decision === 'approve' ? 'Confirm approval' : pendingDecision.decision === 'request_changes' ? 'Request corrections' : 'Confirm rejection'}</h3><p className="mt-1 text-xs leading-5 text-muted-foreground">This decision is recorded for the selected {pendingDecision.kind === 'owner' ? 'owner-access request' : pendingDecision.kind === 'project' ? 'project listing' : 'campaign'}. A note will be shared with the submitter.</p></div></div>
          <label className="mt-4 block text-xs font-semibold text-muted-foreground">Review note {(pendingDecision.decision === 'reject' || pendingDecision.decision === 'request_changes') && <span className="text-destructive">(required)</span>}<textarea required={pendingDecision.decision === 'reject' || pendingDecision.decision === 'request_changes'} value={reviewReason} onChange={(e) => setReviewReason(e.target.value)} maxLength={2000} aria-invalid={(pendingDecision.decision === 'reject' || pendingDecision.decision === 'request_changes') && !reviewReason.trim()} aria-describedby={(pendingDecision.decision === 'reject' || pendingDecision.decision === 'request_changes') && !reviewReason.trim() ? 'review-note-required' : undefined} className="mt-1.5 min-h-24 w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15" placeholder="Explain the decision or what needs attention" />{(pendingDecision.decision === 'reject' || pendingDecision.decision === 'request_changes') && !reviewReason.trim() && <AdminFieldError id="review-note-required">A review note is required for this decision.</AdminFieldError>}</label>
        {pendingDecision.decision === 'approve' && pendingDecision.kind !== 'owner' && <p className="mt-3 rounded-lg bg-emerald-50 p-3 text-xs leading-5 text-emerald-950">Approval makes the submitted version eligible for public listing, subject to its enabled control.</p>}
         <div className="mt-5 flex justify-end gap-2"><button onClick={() => setPendingDecision(null)} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary">Cancel</button><button onClick={decide} disabled={decideRequest.isPending || reviewProject.isPending || reviewCampaign.isPending || ((pendingDecision.decision === 'reject' || pendingDecision.decision === 'request_changes') && !reviewReason.trim())} className={`rounded-lg px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50 ${pendingDecision.decision === 'approve' ? 'bg-primary' : 'bg-rose-700'}`}>{decideRequest.isPending || reviewProject.isPending || reviewCampaign.isPending ? 'Saving decision…' : `Confirm ${pendingDecision.decision === 'request_changes' ? 'changes requested' : pendingDecision.decision}`}</button></div>
      </div>
    </div>}
    {feedback && <div role="status" className={`flex items-start gap-2 rounded-xl border p-3 text-sm ${feedback.includes('could not') || feedback.includes('failed') ? 'border-amber-300 bg-amber-50 text-amber-950' : 'border-primary/20 bg-primary/5 text-primary'}`}><Check className="mt-0.5 h-4 w-4 shrink-0" />{feedback}<button aria-label="Dismiss message" onClick={() => setFeedback('')} className="ml-auto text-xs underline">Dismiss</button></div>}
    <p className="flex items-center gap-2 text-[11px] leading-5 text-muted-foreground"><AlertCircle className="h-4 w-4 shrink-0" />Approval state, enablement, and owner edit locks are separate controls. Review notes and confirmed changes are stored by the API.</p>
    <button type="button" onClick={() => { void Promise.all([requests.refetch(), projects.refetch(), campaigns.refetch()]); }} className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"><RefreshCw className="h-3.5 w-3.5" />Refresh all queues</button>
  </div>;
}
