import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, ArrowUpRight, Check, Copy, LoaderCircle, Megaphone, ShieldCheck } from 'lucide-react';
import {
  getGetAdminOfficialCampaignQueryKey,
  getGetOfficialCampaignQueryKey,
  getListPublicProjectsQueryKey,
  useGetAdminOfficialCampaign,
  useInitializeAdminOfficialCampaignSettings,
  usePublishOfficialCampaignAnnouncement,
  useSaveAdminOfficialCampaign,
  useUpdateAdminOfficialCampaignControls,
  useUpdateOfficialCampaignAnnouncement,
} from '@workspace/api-client-react';
import type { OfficialCampaignAnnouncement, ProjectCampaignSubmission, ProjectSocialLink } from '@workspace/api-client-react';
import { CampaignConfigurationForm } from '@/components/project-desk-panel';
import { safeErrorDetails } from '@/lib/error-feedback';
import OfficialInformationAdmin from '@/components/official-information-admin';
import { AdminGuidance } from '@/components/admin-guidance';

const field = 'mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15';

function isMissingOfficialCampaignSettings(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('data' in error)) return false;
  const data = (error as { data?: unknown }).data;
  if (typeof data !== 'object' || data === null || !('error' in data)) return false;
  const apiError = (data as { error?: unknown }).error;
  return typeof apiError === 'object'
    && apiError !== null
    && 'code' in apiError
    && (apiError as { code?: unknown }).code === 'OFFICIAL_CAMPAIGN_UNAVAILABLE';
}

export default function OfficialCampaignAdmin({ showOfficialInformation = true }: { showOfficialInformation?: boolean } = {}) {
  const client = useQueryClient();
  const admin = useGetAdminOfficialCampaign({ query: { queryKey: getGetAdminOfficialCampaignQueryKey() } });
  const initializeSettings = useInitializeAdminOfficialCampaignSettings();
  const saveCampaign = useSaveAdminOfficialCampaign();
  const controls = useUpdateAdminOfficialCampaignControls();
  const publish = usePublishOfficialCampaignAnnouncement();
  const updateAnnouncement = useUpdateOfficialCampaignAnnouncement();
  const [socialLinks, setSocialLinks] = useState<ProjectSocialLink[] | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string; details?: string } | null>(null);
  const [copiedError, setCopiedError] = useState(false);
  const [copyErrorMessage, setCopyErrorMessage] = useState('');
  const [announcementTitle, setAnnouncementTitle] = useState('');
  const [announcementBody, setAnnouncementBody] = useState('');
  const [website, setWebsite] = useState<string | null>(null);

  const refresh = async () => Promise.all([
    client.invalidateQueries({ queryKey: getGetAdminOfficialCampaignQueryKey() }),
    client.invalidateQueries({ queryKey: getGetOfficialCampaignQueryKey() }),
    client.invalidateQueries({ queryKey: getListPublicProjectsQueryKey() }),
  ]);
  const showError = (text: string, error: unknown) => {
    setCopiedError(false);
    setCopyErrorMessage('');
    setFeedback({ kind: 'error', text, details: safeErrorDetails(error) });
  };
  const initialize = () => {
    initializeSettings.mutate(undefined, {
      onSuccess: async () => {
        await refresh();
        setFeedback({ kind: 'success', text: 'Empty settings initialized. Configure the official campaign before enabling it.' });
      },
      onError: (error) => showError('Official campaign settings could not be initialized.', error),
    });
  };
  const save = async (campaign: ProjectCampaignSubmission) => {
    if (!admin.data) return;
    const form = document.querySelector<HTMLFormElement>('[data-testid="form-official-links"]');
    const formData = form ? new FormData(form) : null;
    const nextWebsite = website ?? String(formData?.get('website') ?? admin.data.website).trim();
    const links = socialLinks ?? admin.data.socialLinks;
    if (links.some((link) => !link.label.trim() || !link.url.trim())) {
      setFeedback({ kind: 'error', text: 'Complete or remove each partially entered social link before saving.' });
      return;
    }
    try {
      await saveCampaign.mutateAsync({ data: { campaign, website: nextWebsite, socialLinks: links } });
      await refresh();
      setFeedback({ kind: 'success', text: 'Official campaign configuration saved.' });
    } catch (error) {
      showError('Configuration could not be saved. The last confirmed campaign remains unchanged.', error);
    }
  };
  const toggleEnabled = () => {
    if (!admin.data) return;
    const nextEnabled = !admin.data.isEnabled;
    controls.mutate({ data: { isEnabled: !admin.data.isEnabled } }, {
      onSuccess: async () => {
        await refresh();
        setFeedback({ kind: 'success', text: nextEnabled ? 'Official campaign enabled.' : 'Official campaign paused. Its public row remains visible.' });
      },
      onError: (error) => showError('Campaign visibility could not be changed.', error),
    });
  };
  const submitAnnouncement = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    publish.mutate({ data: { title: announcementTitle.trim(), body: announcementBody.trim() } }, {
      onSuccess: async () => {
        await refresh();
        setAnnouncementTitle('');
        setAnnouncementBody('');
        setFeedback({ kind: 'success', text: 'Announcement published.' });
      },
      onError: (error) => showError('Announcement could not be published.', error),
    });
  };
  const toggleAnnouncement = (announcement: OfficialCampaignAnnouncement) => {
    updateAnnouncement.mutate({ announcementId: announcement.id, data: { isPublished: !announcement.isPublished } }, {
      onSuccess: async () => {
        await refresh();
        setFeedback({ kind: 'success', text: announcement.isPublished ? 'Announcement hidden from public view.' : 'Announcement published.' });
      },
      onError: (error) => showError('Announcement visibility could not be updated.', error),
    });
  };
  const copyErrorDetails = async () => {
    if (feedback?.kind !== 'error') return;
    try {
      await navigator.clipboard.writeText([feedback.text, feedback.details].filter(Boolean).join('\n'));
      setCopiedError(true);
      setCopyErrorMessage('Error details copied.');
    } catch {
      setCopiedError(false);
      setCopyErrorMessage('Clipboard unavailable. Select the error details above to copy them.');
    }
  };

  return <section className="mt-8 overflow-hidden rounded-2xl border border-card-border bg-card shadow-sm" data-testid="section-admin-official-campaign">
    <header className="bg-[#173f45] px-5 py-6 text-[#f3f4e8] sm:px-7">
      <p className="font-mono text-[10px] uppercase tracking-[.18em] text-[#b5d7c8]">Permanent campaign / ALC</p>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
        <div><h2 className="font-display text-2xl font-bold sm:text-3xl">Official Airdrop Launchpad</h2><p className="mt-2 max-w-2xl text-sm leading-6 text-[#d0e1d8]">Configure the platform-owned campaign, independent visibility control, official links, and public announcements.</p></div>
        {admin.data && <span className={`rounded-full border px-3 py-1.5 font-mono text-[10px] uppercase ${admin.data.isEnabled ? 'border-[#a8d7be]/35 bg-[#a8d7be]/10 text-[#c7eed6]' : 'border-white/20 bg-white/5 text-[#e1e7df]'}`} data-testid="status-admin-official-campaign">{!admin.data.campaign ? 'Setup required' : admin.data.isEnabled ? 'Enabled' : 'Paused'}</span>}
      </div>
    </header>
    <div className="px-4 pt-4 sm:px-6">
      <AdminGuidance
        purpose="Maintain the platform-owned campaign configuration, its independent enabled state, official destinations, and announcements."
        scope="Campaign and announcement changes appear in the public Official Airdrop Launchpad surfaces; the existing public-information editor is separate."
        confirm="Save campaign details with the campaign form, use the visibility control to pause or enable, and use Publish announcement for a new update. Success follows API confirmation."
      />
    </div>
    {admin.isLoading ? <div role="status" aria-label="Loading official campaign settings" className="space-y-4 p-5"><div className="skeleton h-16 rounded-xl" /><div className="skeleton h-48 rounded-xl" /></div> :
      admin.isError || !admin.data ? <div role="alert" className="p-5 text-sm text-destructive" data-testid="error-admin-official-campaign">
        <AlertCircle className="mr-2 inline h-4 w-4" />
        {isMissingOfficialCampaignSettings(admin.error) ? (
          <div className="mt-2 space-y-3">
            <p>Production campaign settings are missing. Initialize only the empty settings record; this will not copy or enable campaign content.</p>
            <button
              type="button"
              onClick={initialize}
              disabled={initializeSettings.isPending}
              data-testid="button-initialize-official-campaign-settings"
              className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-xs font-bold text-primary-foreground disabled:opacity-50"
            >
              {initializeSettings.isPending ? <><LoaderCircle className="h-4 w-4 animate-spin" />Initializing…</> : 'Initialize empty settings'}
            </button>
          </div>
        ) : <>Official campaign settings could not load. <button type="button" onClick={() => admin.refetch()} className="font-semibold underline">Retry</button></>}
      </div> :
      <div className="space-y-6 p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-background/60 p-4">
          <div className="flex items-start gap-3"><span className="grid h-9 w-9 place-items-center rounded-xl bg-primary/10 text-primary"><ShieldCheck className="h-4 w-4" /></span><div><h3 className="text-sm font-bold">Public campaign control</h3><p className="mt-1 text-xs leading-5 text-muted-foreground">Pausing hides participation but keeps the official row visible with its paused state.</p></div></div>
          <button type="button" onClick={toggleEnabled} disabled={controls.isPending || (!admin.data.isEnabled && !admin.data.campaign)} data-testid="button-toggle-official-campaign" className={`min-h-10 rounded-lg px-4 text-xs font-bold transition disabled:opacity-50 ${admin.data.isEnabled ? 'border border-border bg-card hover:bg-secondary' : 'bg-primary text-primary-foreground hover:bg-primary/90'}`}>{controls.isPending ? 'Updating…' : admin.data.isEnabled ? 'Pause campaign' : 'Enable campaign'}</button>
        </div>
        <section className="rounded-xl border border-border/80 p-4 sm:p-5">
          <div className="mb-4"><h3 className="text-sm font-bold">Official website and channels</h3><p className="mt-1 text-xs text-muted-foreground">Optional public destinations. Only supplied URLs are published; changes are saved with the campaign configuration below.</p></div>
          <form data-testid="form-official-links" className="space-y-3" onSubmit={(event) => event.preventDefault()}>
            <label className="block text-xs font-semibold text-muted-foreground">Website<input name="website" type="url" maxLength={2048} defaultValue={admin.data.website} onChange={(event) => setWebsite(event.target.value)} placeholder="https://" className={field} data-testid="input-official-website" /></label>
            {(socialLinks ?? admin.data.socialLinks).map((item, index) => <div key={index} className="grid gap-2 sm:grid-cols-[.65fr_1.35fr_auto]">
              <input aria-label={`Official social link ${index + 1} label`} data-testid={`input-official-social-label-${index}`} value={item.label} onChange={(event) => setSocialLinks((socialLinks ?? admin.data!.socialLinks).map((link, i) => i === index ? { ...link, label: event.target.value } : link))} placeholder="Channel name" className={field} />
              <input aria-label={`Official social link ${index + 1} URL`} data-testid={`input-official-social-url-${index}`} type="url" value={item.url} onChange={(event) => setSocialLinks((socialLinks ?? admin.data!.socialLinks).map((link, i) => i === index ? { ...link, url: event.target.value } : link))} placeholder="https://" className={field} />
              <button type="button" aria-label={`Remove official social link ${index + 1}`} onClick={() => setSocialLinks((socialLinks ?? admin.data!.socialLinks).filter((_, i) => i !== index))} className="rounded-lg border border-border px-3 text-xs font-semibold hover:bg-secondary">Remove</button>
            </div>)}
            <button type="button" data-testid="button-add-official-social-link" onClick={() => setSocialLinks((socialLinks ?? admin.data!.socialLinks).length < 20 ? [...(socialLinks ?? admin.data!.socialLinks), { label: '', url: '' }] : socialLinks)} disabled={(socialLinks ?? admin.data.socialLinks).length >= 20} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary disabled:opacity-50">Add channel</button>
          </form>
        </section>
        <section>
          <div className="mb-4"><p className="font-mono text-[9px] uppercase tracking-[.15em] text-primary">Admin configuration</p><h3 className="font-display mt-1 text-xl font-bold">Campaign details</h3><p className="mt-1 text-xs leading-5 text-muted-foreground">No network, contract, task links, rewards, or dates are prefilled. Add only verified campaign details.</p></div>
          <CampaignConfigurationForm key={admin.data.campaign?.id ?? 'unconfigured-official-campaign'} initial={admin.data.campaign} fixedCampaignName="Airdrop Launchpad" tokenSymbol="ALC" busy={saveCampaign.isPending} onSubmit={save} />
        </section>
        <section className="rounded-xl border border-border/80 p-4 sm:p-5">
          <div className="mb-4 flex items-center gap-3"><span className="grid h-9 w-9 place-items-center rounded-xl bg-secondary text-primary"><Megaphone className="h-4 w-4" /></span><div><h3 className="text-sm font-bold">Campaign announcements</h3><p className="text-xs text-muted-foreground">Publish an update or hide a previously published one.</p></div></div>
          <form onSubmit={submitAnnouncement} className="space-y-3" data-testid="form-official-announcement">
            <label className="block text-xs font-semibold text-muted-foreground">Title<input required maxLength={120} value={announcementTitle} onChange={(event) => setAnnouncementTitle(event.target.value)} className={field} data-testid="input-official-announcement-title" /></label>
            <label className="block text-xs font-semibold text-muted-foreground">Announcement<textarea required maxLength={3000} value={announcementBody} onChange={(event) => setAnnouncementBody(event.target.value)} className={`${field} min-h-24 resize-y`} data-testid="input-official-announcement-body" /></label>
            <button type="submit" disabled={publish.isPending || !announcementTitle.trim() || !announcementBody.trim()} data-testid="button-publish-official-announcement" className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-xs font-bold text-primary-foreground disabled:opacity-50">{publish.isPending ? 'Publishing…' : <><Check className="h-4 w-4" />Publish announcement</>}</button>
          </form>
          <div className="mt-5 divide-y divide-border/70 border-t border-border/70">{admin.data.announcements.map((announcement) => <article key={announcement.id} className="py-4" data-testid={`admin-official-announcement-${announcement.id}`}>
            <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h4 className="text-sm font-semibold">{announcement.title}</h4><span className={`rounded-full px-2 py-1 font-mono text-[9px] uppercase ${announcement.isPublished ? 'bg-emerald-50 text-emerald-800' : 'bg-muted text-muted-foreground'}`}>{announcement.isPublished ? 'Published' : 'Hidden'}</span></div><p className="mt-2 whitespace-pre-wrap text-xs leading-5 text-muted-foreground">{announcement.body}</p></div>
               <button type="button" onClick={() => toggleAnnouncement(announcement)} disabled={updateAnnouncement.isPending} aria-busy={updateAnnouncement.isPending} data-testid={`button-toggle-announcement-${announcement.id}`} className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary disabled:opacity-50">{updateAnnouncement.isPending ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <ArrowUpRight className="h-3.5 w-3.5" />}{updateAnnouncement.isPending ? 'Updating…' : announcement.isPublished ? 'Hide' : 'Publish'}</button>
            </div>
          </article>)}</div>
          {!admin.data.announcements.length && <p className="mt-4 rounded-lg border border-dashed border-border p-4 text-xs text-muted-foreground">No announcements yet.</p>}
        </section>
        {feedback && <div role={feedback.kind === 'error' ? 'alert' : 'status'} className={`rounded-lg border p-3 text-xs ${feedback.kind === 'error' ? 'border-destructive/30 bg-destructive/5 text-destructive' : 'border-primary/20 bg-primary/5 text-primary'}`} data-testid={`status-official-admin-feedback-${feedback.kind}`}>
          <p>{feedback.text}</p>
          {feedback.details && <p className="mt-1 break-words text-[11px]">{feedback.details}</p>}
          {feedback.kind === 'error' && <button type="button" onClick={() => void copyErrorDetails()} data-testid="button-copy-official-admin-error" className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-destructive/25 px-2.5 py-1.5 font-semibold"><Copy className="h-3 w-3" />{copiedError ? 'Copied' : 'Copy details'}</button>}
           {feedback.kind === 'error' && copyErrorMessage && <p role="status" className="mt-1 text-[10px]">{copyErrorMessage}</p>}
        </div>}
         {showOfficialInformation && <OfficialInformationAdmin />}
      </div>}
  </section>;
}
