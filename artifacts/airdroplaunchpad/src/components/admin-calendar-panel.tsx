import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Copy, LoaderCircle, Pencil, Search } from 'lucide-react';
import {
  getGetBlockchainNetworksQueryKey, getGetPublicProjectDetailQueryKey, getListAdminCalendarCampaignsQueryKey,
  getListAdminProjectCampaignsQueryKey, getListAdminProjectsQueryKey, getListCalendarEventsQueryKey,
  getListCalendarProjectsQueryKey, getListDiscoveryCampaignsQueryKey, getListPublicProjectsQueryKey,
  useGetBlockchainNetworks, useListAdminCalendarCampaigns, useRemoveAdminCalendarCampaign, useUpdateAdminCalendarCampaign,
} from '@workspace/api-client-react';
import type { CalendarCampaignInput, CalendarProject, ListAdminCalendarCampaignsParams } from '@workspace/api-client-react';
import QueryErrorNotice from '@/components/query-error-notice';
import { safeErrorDetails } from '@/lib/error-feedback';
import { AdminFieldError, AdminGuidance } from '@/components/admin-guidance';
import { CLAIM_LABEL, CLAIM_TONE, STATUS_LABEL, STATUS_TONE, fmtDateTime, isSafeHttps, isoToUtcInput, utcInputToIso, type ClaimStatusKey } from '@/lib/calendar-utils';

const ADMIN_PAGE_SIZE = 50;
const control = 'w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring';
const fieldLabel = 'mb-1 block text-[11px] font-semibold text-muted-foreground';

type Draft = Omit<CalendarCampaignInput, 'airdropType' | 'startsAt' | 'endsAt' | 'claimUrl'> & {
  airdropType: '' | 'testnet' | 'mainnet'; startsAt: string; endsAt: string; claimUrl: string;
};

function toDraft(item: CalendarProject): Draft {
  return {
    projectName: item.projectName, campaignName: item.campaignName, website: item.website, shortDescription: item.shortDescription,
    startsAt: isoToUtcInput(item.startsAt), endsAt: isoToUtcInput(item.endsAt), network: item.network,
    airdropType: item.airdropType ?? '', statusOverride: item.statusOverride ?? null, claimStatus: item.claimStatus,
    claimUrl: item.claimUrl ?? '', calendarEnabled: item.calendarEnabled,
  };
}
export function inputFrom(item: CalendarProject, patch: Partial<CalendarCampaignInput> = {}): CalendarCampaignInput | null {
  if (!item.airdropType) return null;
  return {
    projectName: item.projectName, campaignName: item.campaignName, website: item.website, shortDescription: item.shortDescription,
    startsAt: item.startsAt, endsAt: item.endsAt, network: item.network, airdropType: item.airdropType,
    statusOverride: item.statusOverride ?? null, claimStatus: item.claimStatus, claimUrl: item.claimUrl ?? null,
    calendarEnabled: item.calendarEnabled, ...patch,
  };
}
function validate(d: Draft): string[] {
  const errors: string[] = [];
  if (d.projectName.trim().length < 2 || d.projectName.length > 120) errors.push('Project name must be 2–120 characters.');
  if (d.campaignName.trim().length < 2 || d.campaignName.length > 120) errors.push('Campaign name must be 2–120 characters.');
  if (!isSafeHttps(d.website)) errors.push('Website must be a valid https:// URL.');
  if (!d.shortDescription.trim() || d.shortDescription.length > 300) errors.push('Short info must be 1–300 characters.');
  if (!d.startsAt || !d.endsAt) errors.push('Start and end date-times are required.');
  else if (d.endsAt <= d.startsAt) errors.push('End must be after start.');
  if (!d.network) errors.push('Select a network.');
  if (!d.airdropType) errors.push('Select an airdrop type (testnet or mainnet) before saving.');
  if (d.claimUrl && !isSafeHttps(d.claimUrl)) errors.push('Claim URL must be a valid https:// URL or left empty.');
  if (d.claimStatus === 'live' && !d.claimUrl) errors.push('Claim Live needs a configured https claim URL so users can reach it.');
  return errors;
}

function ErrorBox({ title, error }: { title: string; error: unknown }) {
  const [copied, setCopied] = useState('');
  const text = safeErrorDetails(error);
  return <div role="alert" className="rounded-lg border border-destructive/25 bg-destructive/[.04] p-3 text-xs text-destructive" data-testid="alert-calendar-admin-error">
    <p className="font-semibold">{title}</p>
    <code className="mt-1 block whitespace-pre-wrap break-words font-mono text-[10px]">{text}</code>
    <button type="button" onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied('Copied'), () => setCopied('Copy unavailable. Select the text above.'))} className="mt-2 inline-flex items-center gap-1 rounded-md border border-current/20 px-2 py-1 font-semibold" data-testid="button-copy-calendar-admin-error"><Copy className="h-3 w-3" />Copy error</button>
    {copied && <span role="status" className="ml-2">{copied}</span>}
  </div>;
}

function Editor({ item, networks, saving, onSave, onCancel }: { item: CalendarProject; networks: string[]; saving: boolean; onSave: (input: CalendarCampaignInput) => void; onCancel: () => void }) {
  const [draft, setDraft] = useState<Draft>(() => toDraft(item));
  const [errors, setErrors] = useState<string[]>([]);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const found = validate(draft);
    setErrors(found);
    if (found.length || !draft.airdropType) return;
    onSave({
      ...draft, projectName: draft.projectName.trim(), campaignName: draft.campaignName.trim(), shortDescription: draft.shortDescription.trim(),
      airdropType: draft.airdropType, startsAt: utcInputToIso(draft.startsAt), endsAt: utcInputToIso(draft.endsAt), claimUrl: draft.claimUrl.trim() || null,
    });
  };
  const networkOptions = networks.includes(draft.network) || !draft.network ? networks : [draft.network, ...networks];
  const fieldPrefixes: Partial<Record<keyof Draft, string[]>> = {
    projectName: ['Project name'],
    campaignName: ['Campaign name'],
    website: ['Website'],
    shortDescription: ['Short info'],
    startsAt: ['Start and end date-times'],
    endsAt: ['Start and end date-times', 'End must be after start'],
    network: ['Select a network'],
    airdropType: ['Select an airdrop type'],
    claimUrl: ['Claim URL', 'Claim Live needs'],
    claimStatus: ['Claim Live needs'],
  };
  const fieldError = (key: keyof Draft) => errors.find((error) => (fieldPrefixes[key] ?? []).some((prefix) => error.startsWith(prefix)));
  const fieldId = (key: keyof Draft) => `calendar-${item.campaignId}-${key}-error`;
  return <form onSubmit={submit} className="grid gap-3 border-t border-border/70 bg-muted/25 p-4 sm:grid-cols-2 lg:grid-cols-4" data-testid={`form-calendar-${item.campaignId}`}>
    <p className="text-[11px] leading-5 text-muted-foreground sm:col-span-2 lg:col-span-4">Edits update the existing project and campaign records and their approved snapshot together. Dates are entered in UTC.</p>
    <label><span className={fieldLabel}>Project name</span><input value={draft.projectName} onChange={(e) => set('projectName', e.target.value)} aria-invalid={!!fieldError('projectName')} aria-describedby={fieldError('projectName') ? fieldId('projectName') : undefined} className={control} data-testid="input-cal-project-name" />{fieldError('projectName') && <AdminFieldError id={fieldId('projectName')}>{fieldError('projectName')!}</AdminFieldError>}</label>
    <label><span className={fieldLabel}>Campaign name</span><input value={draft.campaignName} onChange={(e) => set('campaignName', e.target.value)} aria-invalid={!!fieldError('campaignName')} aria-describedby={fieldError('campaignName') ? fieldId('campaignName') : undefined} className={control} data-testid="input-cal-campaign-name" />{fieldError('campaignName') && <AdminFieldError id={fieldId('campaignName')}>{fieldError('campaignName')!}</AdminFieldError>}</label>
    <label className="sm:col-span-2"><span className={fieldLabel}>Website (https)</span><input value={draft.website} onChange={(e) => set('website', e.target.value)} aria-invalid={!!fieldError('website')} aria-describedby={fieldError('website') ? fieldId('website') : undefined} className={control} data-testid="input-cal-website" />{fieldError('website') && <AdminFieldError id={fieldId('website')}>{fieldError('website')!}</AdminFieldError>}</label>
    <label className="sm:col-span-2 lg:col-span-4"><span className={fieldLabel}>Short info ({draft.shortDescription.length}/300)</span><textarea value={draft.shortDescription} maxLength={300} rows={2} onChange={(e) => set('shortDescription', e.target.value)} aria-invalid={!!fieldError('shortDescription')} aria-describedby={fieldError('shortDescription') ? fieldId('shortDescription') : undefined} className={control} data-testid="input-cal-description" />{fieldError('shortDescription') && <AdminFieldError id={fieldId('shortDescription')}>{fieldError('shortDescription')!}</AdminFieldError>}</label>
    <label><span className={fieldLabel}>Starts (UTC)</span><input type="datetime-local" value={draft.startsAt} onChange={(e) => set('startsAt', e.target.value)} aria-invalid={!!fieldError('startsAt')} aria-describedby={fieldError('startsAt') ? fieldId('startsAt') : undefined} className={control} data-testid="input-cal-starts" />{fieldError('startsAt') && <AdminFieldError id={fieldId('startsAt')}>{fieldError('startsAt')!}</AdminFieldError>}</label>
    <label><span className={fieldLabel}>Ends (UTC)</span><input type="datetime-local" value={draft.endsAt} onChange={(e) => set('endsAt', e.target.value)} aria-invalid={!!fieldError('endsAt')} aria-describedby={fieldError('endsAt') ? fieldId('endsAt') : undefined} className={control} data-testid="input-cal-ends" />{fieldError('endsAt') && <AdminFieldError id={fieldId('endsAt')}>{fieldError('endsAt')!}</AdminFieldError>}</label>
    <label><span className={fieldLabel}>Network</span><select value={draft.network} onChange={(e) => set('network', e.target.value)} aria-invalid={!!fieldError('network')} aria-describedby={fieldError('network') ? fieldId('network') : undefined} className={control} data-testid="select-cal-network"><option value="">Select network</option>{networkOptions.map((n) => <option key={n} value={n}>{n}</option>)}</select>{fieldError('network') && <AdminFieldError id={fieldId('network')}>{fieldError('network')!}</AdminFieldError>}</label>
    <label><span className={fieldLabel}>Airdrop type</span><select value={draft.airdropType} onChange={(e) => set('airdropType', e.target.value as Draft['airdropType'])} aria-invalid={!!fieldError('airdropType')} aria-describedby={fieldError('airdropType') ? fieldId('airdropType') : undefined} className={control} data-testid="select-cal-type"><option value="">Select type</option><option value="testnet">Testnet</option><option value="mainnet">Mainnet</option></select>{fieldError('airdropType') && <AdminFieldError id={fieldId('airdropType')}>{fieldError('airdropType')!}</AdminFieldError>}</label>
    <label><span className={fieldLabel}>Live status</span><select value={draft.statusOverride ?? 'automatic'} onChange={(e) => set('statusOverride', e.target.value === 'automatic' ? null : e.target.value as 'inactive' | 'complete')} className={control} data-testid="select-cal-status"><option value="automatic">Automatic (dates decide upcoming / running)</option><option value="inactive">Inactive</option><option value="complete">Completed</option></select></label>
    <label><span className={fieldLabel}>Claim status (Admin schedule)</span><select value={draft.claimStatus} onChange={(e) => set('claimStatus', e.target.value as ClaimStatusKey)} aria-invalid={!!fieldError('claimStatus')} aria-describedby={fieldError('claimStatus') ? fieldId('claimStatus') : undefined} className={control} data-testid="select-cal-claim"><option value="not_started">Claim Not Started</option><option value="live">Claim Live</option><option value="closed">Claim Closed</option></select>{fieldError('claimStatus') && <AdminFieldError id={fieldId('claimStatus')}>{fieldError('claimStatus')!}</AdminFieldError>}</label>
    <label className="sm:col-span-2"><span className={fieldLabel}>Claim URL (https, optional)</span><input value={draft.claimUrl} onChange={(e) => set('claimUrl', e.target.value)} placeholder="https://" aria-invalid={!!fieldError('claimUrl')} aria-describedby={fieldError('claimUrl') ? fieldId('claimUrl') : undefined} className={control} data-testid="input-cal-claim-url" />{fieldError('claimUrl') && <AdminFieldError id={fieldId('claimUrl')}>{fieldError('claimUrl')!}</AdminFieldError>}</label>
    <label className="flex items-center gap-2 text-xs font-semibold sm:col-span-2 lg:col-span-4"><input type="checkbox" checked={draft.calendarEnabled} onChange={(e) => set('calendarEnabled', e.target.checked)} data-testid="checkbox-cal-enabled" />Show on the public calendar</label>
    {errors.length > 0 && <ul role="alert" className="list-disc space-y-0.5 rounded-lg border border-destructive/25 bg-destructive/[.04] py-2 pl-6 pr-3 text-[11px] text-destructive sm:col-span-2 lg:col-span-4" data-testid="list-cal-validation">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
    <div className="flex gap-2 sm:col-span-2 lg:col-span-4">
      <button type="submit" disabled={saving} className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-primary px-4 text-xs font-bold text-primary-foreground disabled:opacity-50" data-testid="button-cal-save">{saving && <LoaderCircle className="h-3.5 w-3.5 animate-spin" />}{saving ? 'Saving…' : 'Save changes'}</button>
      <button type="button" onClick={onCancel} className="min-h-9 rounded-lg border border-border px-4 text-xs font-semibold hover:bg-secondary" data-testid="button-cal-cancel">Cancel</button>
    </div>
  </form>;
}

export default function AdminCalendarPanel() {
  const client = useQueryClient();
  const [searchDraft, setSearchDraft] = useState('');
  const [q, setQ] = useState('');
  const [offset, setOffset] = useState(0);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const params: ListAdminCalendarCampaignsParams = { ...(q ? { q } : {}), offset, limit: ADMIN_PAGE_SIZE };
  const list = useListAdminCalendarCampaigns(params, { query: { queryKey: getListAdminCalendarCampaignsQueryKey(params), refetchInterval: 15_000, refetchOnWindowFocus: true } });
  const networks = useGetBlockchainNetworks({ query: { queryKey: getGetBlockchainNetworksQueryKey(), staleTime: 300_000 } });
  const update = useUpdateAdminCalendarCampaign();
  const remove = useRemoveAdminCalendarCampaign();
  const [editing, setEditing] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<CalendarProject | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [failure, setFailure] = useState<{ title: string; error: unknown } | null>(null);

  const invalidate = async (projectId: string) => {
    await Promise.all([
      getListCalendarEventsQueryKey(), getListCalendarProjectsQueryKey(), getListAdminCalendarCampaignsQueryKey(),
      getListDiscoveryCampaignsQueryKey(), getListPublicProjectsQueryKey(), getGetPublicProjectDetailQueryKey(projectId),
      getListAdminProjectsQueryKey(), getListAdminProjectCampaignsQueryKey(),
    ].map((queryKey) => client.invalidateQueries({ queryKey })));
  };
  const save = async (item: CalendarProject, data: CalendarCampaignInput, message: string) => {
    setBusy(item.campaignId); setFailure(null); setStatus('');
    try {
      const result = await update.mutateAsync({ campaignId: item.campaignId, data });
      await invalidate(result.projectId ?? item.projectId);
      setStatus(message);
      setEditing(null);
    } catch (error) {
      setFailure({ title: `${item.projectName} could not be saved. No changes were applied.`, error });
    } finally { setBusy(null); }
  };
  const quick = (item: CalendarProject, patch: Partial<CalendarCampaignInput>, message: string) => {
    const input = inputFrom(item, patch);
    const problems = validate(toDraft(item));
    if (!input || problems.length) { setEditing(item.campaignId); setStatus(`Complete the required fields for ${item.projectName} before this change can be saved: ${problems.join(' ')}`); return; }
    void save(item, input, message);
  };
  const doRemove = async (item: CalendarProject) => {
    setBusy(item.campaignId); setFailure(null); setStatus('');
    try {
      await remove.mutateAsync({ campaignId: item.campaignId });
      await invalidate(item.projectId);
      setStatus(`${item.projectName} was removed from the calendar. The project, campaign and financial history are preserved.`);
      setConfirmRemove(null);
    } catch (error) {
      setFailure({ title: `${item.projectName} could not be removed from the calendar.`, error });
    } finally { setBusy(null); }
  };
  const onSearch = (value: string) => {
    setSearchDraft(value);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { setQ(value.trim()); setOffset(0); }, 350);
  };
  const networkNames = networks.data?.items.map((n) => n.name) ?? [];
  const total = list.data?.total ?? 0;

  return <section className="rounded-2xl border border-card-border bg-card shadow-sm" data-testid="section-admin-calendar">
    <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border/70 p-5 sm:px-6">
      <div><p className="inline-flex items-center gap-2 font-mono text-[9px] uppercase tracking-[.15em] text-primary"><CalendarDays className="h-3.5 w-3.5" />Existing approved campaigns only</p><h3 className="font-display mt-1 text-xl font-bold">Airdrop Calendar</h3><p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">Enroll, edit, deactivate or remove approved campaign records from the public calendar. Dates decide upcoming and running; Admin can set inactive or completed. Claim status is an Admin-configured schedule, not on-chain verification.</p></div>
      <span className="font-mono text-[10px] text-muted-foreground">{list.data ? `${total} campaigns` : '—'}</span>
    </div>
     <div className="px-5 pt-4 sm:px-6">
       <AdminGuidance
         purpose="Manage which existing approved campaigns are enrolled in the public calendar and review their displayed dates and claim state."
         scope="Enrollment, calendar metadata, and removal affect the public calendar row; removal preserves the project, campaign, and financial history."
         confirm="Use Edit and Save changes for full metadata edits. Enrollment and status controls save immediately; removal requires the displayed confirmation."
       />
     </div>
    <div className="border-b border-border/70 p-4 sm:px-5"><label className="relative block"><Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" /><input type="search" aria-label="Search calendar campaigns" value={searchDraft} onChange={(e) => onSearch(e.target.value)} placeholder="Search project, company or campaign" className={`${control} pl-9`} data-testid="input-admin-calendar-search" /></label></div>
    <div className="space-y-2 p-4 empty:hidden sm:px-5">
      {status && <p role="status" className="rounded-lg bg-primary/10 px-3 py-2 text-xs font-semibold text-primary" data-testid="text-calendar-admin-status">{status}</p>}
      {failure && <ErrorBox title={failure.title} error={failure.error} />}
      {list.isError && <QueryErrorNotice title="Calendar campaigns could not load." error={list.error} onRetry={() => list.refetch()} />}
      {networks.isError && <QueryErrorNotice title="Blockchain options could not load." error={networks.error} onRetry={() => networks.refetch()} />}
    </div>
    {list.isLoading ? <div role="status" aria-label="Loading calendar campaigns" className="space-y-2 p-5"><div className="skeleton h-14 rounded-lg" /><div className="skeleton h-14 rounded-lg" /><div className="skeleton h-14 rounded-lg" /></div>
      : !list.isError && !list.data?.items.length ? <div className="px-6 py-12 text-center" data-testid="empty-admin-calendar"><CalendarDays className="mx-auto h-7 w-7 text-primary/60" /><p className="mt-3 text-sm font-semibold">No approved campaigns found</p><p className="mt-1 text-xs text-muted-foreground">Campaigns appear here once they are approved in Project Desk review.</p></div>
        : <ul className="divide-y divide-border/70">{list.data?.items.map((item) => {
          const isBusy = busy === item.campaignId;
          const deactivated = item.statusOverride === 'inactive';
          return <li key={item.campaignId} data-testid={`admin-calendar-row-${item.campaignId}`}>
            <div className="grid gap-3 p-4 sm:px-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2"><h4 className="text-sm font-bold">{item.projectName}</h4><span className="text-xs text-muted-foreground">/ {item.campaignName}{item.companyName ? ` · ${item.companyName}` : ''}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${STATUS_TONE[item.status].badge}`}>{STATUS_LABEL[item.status]}{item.statusOverride ? ' · set by Admin' : ''}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${CLAIM_TONE[item.claimStatus]}`}>{CLAIM_LABEL[item.claimStatus]}</span>
                  <span className={`rounded-full px-2 py-0.5 font-mono text-[9px] uppercase ${item.calendarEnabled ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'}`} data-testid={`status-enrolled-${item.campaignId}`}>{item.calendarEnabled ? 'On calendar' : 'Not on calendar'}</span>
                  {!item.airdropType && <span className="rounded-full bg-[#fbf3e1] px-2 py-0.5 text-[10px] font-semibold text-[#6b4a12]">Type required</span>}</div>
                <p className="mt-1 font-mono text-[10px] text-muted-foreground">{fmtDateTime(item.startsAt)} → {fmtDateTime(item.endsAt)} · {item.network} · {item.airdropType ?? 'type not set'} · updated {fmtDateTime(item.updatedAt)}</p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {isBusy && <span role="status" className="inline-flex items-center gap-1 text-[10px] text-muted-foreground"><LoaderCircle className="h-3 w-3 animate-spin" />Saving…</span>}
                <button type="button" onClick={() => setEditing(editing === item.campaignId ? null : item.campaignId)} disabled={isBusy} className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-border px-2.5 text-[11px] font-semibold hover:bg-secondary disabled:opacity-50" data-testid={`button-edit-calendar-${item.campaignId}`}><Pencil className="h-3 w-3" />{editing === item.campaignId ? 'Close' : 'Edit'}</button>
                {item.calendarEnabled && <button type="button" onClick={() => quick(item, { statusOverride: deactivated ? null : 'inactive' }, deactivated ? `${item.projectName} is active again; dates now decide its status.` : `${item.projectName} is now shown as inactive.`)} disabled={isBusy} className="min-h-8 rounded-lg border border-border px-2.5 text-[11px] font-semibold hover:bg-secondary disabled:opacity-50" data-testid={`button-toggle-active-${item.campaignId}`}>{deactivated ? 'Activate' : 'Deactivate'}</button>}
                {item.calendarEnabled
                  ? <button type="button" onClick={() => setConfirmRemove(item)} disabled={isBusy} className="min-h-8 rounded-lg border border-destructive/30 px-2.5 text-[11px] font-semibold text-destructive hover:bg-destructive/5 disabled:opacity-50" data-testid={`button-remove-calendar-${item.campaignId}`}>Remove from calendar</button>
                  : <button type="button" onClick={() => quick(item, { calendarEnabled: true }, `${item.projectName} is now on the calendar.`)} disabled={isBusy} className="min-h-8 rounded-lg bg-primary px-2.5 text-[11px] font-bold text-primary-foreground disabled:opacity-50" data-testid={`button-enroll-calendar-${item.campaignId}`}>Add to calendar</button>}
              </div>
            </div>
            {confirmRemove?.campaignId === item.campaignId && <div role="alertdialog" aria-label={`Remove ${item.projectName} from calendar`} className="mx-4 mb-4 rounded-xl border border-destructive/25 bg-destructive/[.04] p-4 sm:mx-5" data-testid={`confirm-remove-${item.campaignId}`}>
              <p className="text-sm font-bold">Remove {item.projectName} from the calendar?</p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">This only hides the campaign from the calendar and its rows. The project, campaign, participation and financial history are preserved, and you can add it back at any time.</p>
              <div className="mt-3 flex gap-2"><button type="button" onClick={() => void doRemove(item)} disabled={isBusy} className="min-h-8 rounded-lg bg-destructive px-3 text-xs font-bold text-destructive-foreground disabled:opacity-50" data-testid={`button-confirm-remove-${item.campaignId}`}>{isBusy ? 'Removing…' : 'Remove from calendar'}</button><button type="button" onClick={() => setConfirmRemove(null)} className="min-h-8 rounded-lg border border-border px-3 text-xs font-semibold hover:bg-secondary" data-testid={`button-cancel-remove-${item.campaignId}`}>Keep</button></div>
            </div>}
            {editing === item.campaignId && <Editor item={item} networks={networkNames} saving={isBusy} onCancel={() => setEditing(null)} onSave={(data) => void save(item, data, `${item.projectName} saved. Calendar and listings now reflect the change.`)} />}
          </li>;
        })}</ul>}
    {total > ADMIN_PAGE_SIZE && <div className="flex items-center justify-between border-t border-border/70 px-5 py-3"><p className="text-[10px] text-muted-foreground">{offset + 1}–{Math.min(offset + ADMIN_PAGE_SIZE, total)} of {total}</p><div className="flex gap-2"><button type="button" onClick={() => setOffset((o) => Math.max(0, o - ADMIN_PAGE_SIZE))} disabled={offset === 0 || list.isFetching} className="min-h-8 rounded-lg border border-border px-3 text-xs font-semibold disabled:opacity-40" data-testid="button-admin-calendar-prev">Previous</button><button type="button" onClick={() => setOffset((o) => o + ADMIN_PAGE_SIZE)} disabled={offset + ADMIN_PAGE_SIZE >= total || list.isFetching} className="min-h-8 rounded-lg border border-border px-3 text-xs font-semibold disabled:opacity-40" data-testid="button-admin-calendar-next">Next</button></div></div>}
  </section>;
}
