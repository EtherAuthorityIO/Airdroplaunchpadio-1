import { BrandMark } from '@/components/brand-mark';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { useUser } from '@clerk/react';
import {
  getGetCampaignTaskProgressQueryKey,
  getGetOfficialCampaignQueryKey,
  getGetPublicProjectDetailQueryKey,
  getListPublicProjectsQueryKey,
  useCompleteCampaignTask,
  useGetOfficialCampaign,
  useGetPublicProjectDetail,
  useGetCampaignTaskProgress,
  useListPublicProjects,
} from '@workspace/api-client-react';
import type { CampaignTaskPublic, OfficialCampaignPublicResponse, ProjectCampaignPublic, PublicProject } from '@workspace/api-client-react';
import { AlertTriangle, ArrowDownRight, ArrowUpRight, CalendarDays, CheckCircle2, Clock3, Copy, ExternalLink, Filter, Gift, LoaderCircle, Network, Search, ShieldCheck, X, Megaphone } from 'lucide-react';
import { SiDiscord, SiFacebook, SiInstagram, SiMedium, SiTelegram, SiTiktok, SiX, SiYoutube } from 'react-icons/si';
import type { IconType } from 'react-icons';
import { isValidTokenAmount, splitTokenAmountIntoFive, sumTokenAmounts } from '@/lib/token-amount';
import WalletManagementPanel from '@/components/wallet-management-panel';
import CampaignClaimPanel from '@/components/campaign-claim-panel';
import { safeErrorDetails } from '@/lib/error-feedback';

type CampaignStatus = 'active' | 'upcoming' | 'completed' | 'paused';
type CampaignProject = Pick<PublicProject, 'id' | 'name' | 'logoPath' | 'website' | 'socialLinks'>;
type CampaignEntry = { project: CampaignProject; campaign: ProjectCampaignPublic; status: CampaignStatus };
type TabKey = 'active' | 'upcoming' | 'completed';

const tabs: { id: TabKey; label: string; icon: typeof CheckCircle2; hint: string }[] = [
  { id: 'active', label: 'Active', icon: CheckCircle2, hint: 'Open now' },
  { id: 'upcoming', label: 'Upcoming', icon: ArrowUpRight, hint: 'On the horizon' },
  { id: 'completed', label: 'Completed', icon: ArrowDownRight, hint: 'Window closed' },
];

const dateTime = (value: string) => new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
const taskErrorText = (error: unknown) => safeErrorDetails(error);

function socialIcon(label: string): IconType | null {
  const normalized = label.trim().toLowerCase();
  if (normalized.includes('telegram')) return SiTelegram;
  if (normalized === 'x' || normalized.includes('twitter')) return SiX;
  if (normalized.includes('instagram')) return SiInstagram;
  if (normalized.includes('facebook')) return SiFacebook;
  if (normalized.includes('medium')) return SiMedium;
  if (normalized.includes('youtube')) return SiYoutube;
  if (normalized.includes('discord')) return SiDiscord;
  if (normalized.includes('tiktok')) return SiTiktok;
  return null;
}

function classify(campaign: ProjectCampaignPublic, now: number): CampaignStatus {
  if (campaign.status === 'completed') return 'completed';
  if (campaign.status === 'upcoming') return 'upcoming';
  const start = new Date(campaign.startsAt).getTime();
  const end = new Date(campaign.endsAt).getTime();
  if (now >= end) return 'completed';
  if (now >= start) return 'active';
  return 'upcoming';
}

function officialEntry(data: OfficialCampaignPublicResponse, now: number): CampaignEntry | null {
  if (!data.campaign) return null;
  const project: CampaignProject = {
    id: 'official-airdrop-launchpad',
    name: data.name,
    logoPath: null,
    website: data.website ?? '',
    socialLinks: data.socialLinks,
  };
  const status: CampaignStatus = data.status === 'completed' ? 'completed' : !data.isEnabled ? 'paused' : data.status === 'active' ? 'active' : data.status === 'upcoming' ? 'upcoming' : classify(data.campaign, now);
  return { project, campaign: data.campaign, status };
}

function projectCampaignEntry(
  project: CampaignProject,
  summary: NonNullable<ReturnType<typeof useGetPublicProjectDetail>['data']>['campaigns'][number]['campaign'],
  now: number,
): CampaignEntry {
  const campaign: ProjectCampaignPublic = {
    id: summary.id,
    name: summary.name,
    description: summary.description,
    startsAt: summary.startsAt,
    endsAt: summary.endsAt,
    network: summary.network,
    airdropType: summary.airdropType,
    tokenSymbol: summary.tokenSymbol,
    tasks: summary.tasks,
    referralRewardAmount: summary.referralRewardAmount,
    referralRewardDetails: summary.referralRewardDetails,
    tokenDistributionDetails: summary.tokenDistributionDetails,
    gasPayer: summary.gasPayer,
    status: summary.discoveryStatus === 'complete' ? 'completed' : summary.discoveryStatus === 'upcoming' ? 'upcoming' : 'active',
    discoveryStatus: summary.discoveryStatus,
    fundingExhausted: summary.fundingExhausted,
    displayOrder: summary.displayOrder,
  };
  return { project, campaign, status: classify(campaign, now) };
}

function OfficialCampaignRow({ data, now }: { data: OfficialCampaignPublicResponse; now: number }) {
  const entry = officialEntry(data, now);
  const status = data.status === 'unconfigured' ? 'setup required' : data.status === 'completed' ? 'completed' : !data.isEnabled ? 'paused' : data.status;
  const statusStyle = status === 'active' ? 'bg-[#e4f2ec] text-[#176b64]' : status === 'upcoming' ? 'bg-[#fbf1d8] text-[#805d08]' : status === 'paused' ? 'bg-muted text-muted-foreground' : status === 'completed' ? 'bg-muted text-muted-foreground' : 'bg-amber-50 text-amber-900';
  return <article className="relative overflow-hidden rounded-2xl border border-[#a9c9b6] bg-[#f4f7ed] shadow-[0_12px_30px_-24px_rgba(23,107,100,.45)]" data-testid="row-official-campaign">
    <div className="absolute inset-y-0 left-0 w-1 bg-[#176b64]" />
    <div className="grid gap-4 p-4 pl-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start sm:p-5 sm:pl-6">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2"><span className="rounded-full bg-[#173f45] px-2.5 py-1 font-mono text-[9px] font-bold uppercase tracking-[.12em] text-[#f3f4e8]">Official · Airdrop Launchpad</span><span className={`rounded-full px-2.5 py-1 font-mono text-[9px] uppercase ${statusStyle}`} data-testid="status-official-campaign">{status}</span></div>
        <div className="mt-3 flex items-center gap-3"><BrandMark className="h-11 w-11 shrink-0" /><div className="min-w-0"><p className="font-mono text-[9px] uppercase tracking-[.14em] text-muted-foreground">Permanent launch campaign</p><h3 className="font-display text-xl font-bold leading-tight sm:text-2xl">{data.name}<span className="ml-2 font-mono text-sm text-primary">/{data.tokenSymbol}</span></h3></div></div>
        {entry ? <>
          <p className="mt-3 max-w-3xl text-xs leading-5 text-muted-foreground">{entry.campaign.description}</p>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[10px] text-muted-foreground"><span className="inline-flex items-center gap-1.5"><CalendarDays className="h-3.5 w-3.5 text-primary" />{dateTime(entry.campaign.startsAt).split(',')[0]} – {dateTime(entry.campaign.endsAt).split(',')[0]}</span><span className="font-mono">{entry.campaign.network}</span>{entry.status !== 'completed' && entry.status !== 'paused' && <Countdown campaign={entry.campaign} now={now} compact />}</div>
        </> : <p className="mt-3 max-w-3xl rounded-lg border border-amber-300/60 bg-amber-50/70 px-3 py-2.5 text-xs leading-5 text-amber-950" data-testid="text-official-setup-required"><strong>Admin setup required.</strong> Campaign dates, network, tasks, and rewards will appear here after configuration.</p>}
        {data.announcements.length > 0 && <section className="mt-4 border-t border-[#d6e4d8] pt-3" aria-label="Official campaign announcements" data-testid="official-announcements">
          <div className="mb-2 flex items-center gap-2 font-mono text-[9px] uppercase tracking-[.13em] text-[#607a6f]"><Megaphone className="h-3.5 w-3.5" />Announcements</div>
          <div className="space-y-2">{data.announcements.map((announcement) => <article key={announcement.id} className="rounded-lg bg-white/75 px-3 py-2" data-testid={`official-announcement-${announcement.id}`}><h4 className="text-xs font-semibold">{announcement.title}</h4><p className="mt-1 whitespace-pre-wrap text-[11px] leading-5 text-muted-foreground">{announcement.body}</p></article>)}</div>
        </section>}
      </div>
      <div className="flex flex-wrap items-center gap-2 sm:justify-end">
        <span className="rounded-md bg-white px-2.5 py-1.5 font-mono text-[10px] font-semibold text-primary">{data.tokenSymbol}</span>
        {entry ? <Link href={`/panel/user/campaign/${entry.campaign.id}`} data-testid="link-official-campaign-detail" className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#173f45] px-3.5 text-xs font-semibold text-white transition hover:bg-[#24545a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">View campaign<ArrowUpRight className="h-4 w-4" /></Link> : <span className="rounded-lg border border-[#d3dfd5] px-3 py-2 text-[11px] font-semibold text-muted-foreground">Configuration pending</span>}
      </div>
    </div>
  </article>;
}

function Countdown({ campaign, now, compact = false }: { campaign: ProjectCampaignPublic; now: number; compact?: boolean }) {
  const start = new Date(campaign.startsAt).getTime();
  const end = new Date(campaign.endsAt).getTime();
  if (now >= end) return null;
  const live = now >= start;
  const remaining = Math.max(0, (live ? end : start) - now);
  const days = Math.floor(remaining / 86_400_000);
  const hours = Math.floor((remaining % 86_400_000) / 3_600_000);
  const minutes = Math.floor((remaining % 3_600_000) / 60_000);
  const seconds = Math.floor((remaining % 60_000) / 1000);
  return (
    <div role="timer" aria-label={`${live ? 'Ends' : 'Starts'} in ${days} days, ${hours} hours, ${minutes} minutes, ${seconds} seconds`} aria-live="off" className={`inline-flex items-center gap-2 ${compact ? 'text-[11px]' : 'text-xs'}`} data-testid={`countdown-campaign-${campaign.id}`}>
      <span className={`grid h-7 w-7 place-items-center rounded-lg ${live ? 'bg-[#dff1e9] text-[#176b64]' : 'bg-[#f8edcf] text-[#815900]'}`}><Clock3 className="h-3.5 w-3.5" aria-hidden="true" /></span>
      <span className="min-w-0">
        <span className="block font-mono font-semibold tabular-nums text-foreground">{days > 0 ? `${days}d ${hours}h ${minutes}m` : `${hours}h ${minutes}m ${seconds}s`}</span>
        {!compact && <span className="block text-[10px] text-muted-foreground">{live ? 'time remaining' : 'until it opens'}</span>}
      </span>
    </div>
  );
}

function CampaignDetail({ entry, now, onClose, isPage = false }: { entry: CampaignEntry; now: number; onClose: () => void; isPage?: boolean }) {
  const { campaign, project, status } = entry;
  const totalConfiguredRewards = sumTokenAmounts(campaign.tasks.map((task) => task.rewardAmount));
  const { user } = useUser();
  const dialogRef = useRef<HTMLElement | null>(null);
  const queryClient = useQueryClient();
  const progressQueryKey = [...getGetCampaignTaskProgressQueryKey(campaign.id), user?.id ?? 'signed-out'];
  const progress = useGetCampaignTaskProgress(campaign.id, {
    query: { enabled: isPage && Boolean(user?.id) && !campaign.fundingExhausted && status !== 'paused', queryKey: progressQueryKey },
  });
  const completeTask = useCompleteCampaignTask();
  const [taskFeedback, setTaskFeedback] = useState<{ kind: 'success' | 'error'; text: string; taskId?: string } | null>(null);
  const [copiedError, setCopiedError] = useState(false);
  const [copyErrorFeedback, setCopyErrorFeedback] = useState('');

  const recordTaskAction = useCallback((taskId: string) => {
    setTaskFeedback(null);
    setCopiedError(false);
    setCopyErrorFeedback('');
    completeTask.mutate({ campaignId: campaign.id, taskId }, {
      onSuccess: async (result) => {
        await queryClient.invalidateQueries({ queryKey: progressQueryKey });
        setTaskFeedback({
          kind: 'success',
          taskId,
          text: result.newlyCompleted
            ? 'Task action recorded. This records the click only; it does not verify an external follow or subscription.'
            : 'This task was already recorded. Repeated clicks do not add duplicate rewards.',
        });
      },
      onError: (error) => setTaskFeedback({
        kind: 'error',
        taskId,
        text: taskErrorText(error),
      }),
    });
  }, [campaign.id, completeTask, progressQueryKey, queryClient]);

  const copyTaskError = async () => {
    if (taskFeedback?.kind !== 'error') return;
    try {
      await navigator.clipboard.writeText(taskFeedback.text);
      setCopiedError(true);
      setCopyErrorFeedback('Error details copied.');
    } catch {
      setCopiedError(false);
      setCopyErrorFeedback('Clipboard unavailable. Select the error text above to copy it.');
    }
  };
  useEffect(() => {
    if (isPage) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
        return;
      }
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ));
      if (!focusable.length) {
        event.preventDefault();
        dialogRef.current.focus();
      } else if (document.activeElement === dialogRef.current) {
        event.preventDefault();
        (event.shiftKey ? focusable[focusable.length - 1] : focusable[0]).focus();
      } else if (event.shiftKey && document.activeElement === focusable[0]) {
        event.preventDefault();
        focusable[focusable.length - 1].focus();
      } else if (!event.shiftKey && document.activeElement === focusable[focusable.length - 1]) {
        event.preventDefault();
        focusable[0].focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      previousFocus?.focus();
    };
  }, [isPage, onClose]);

  return (
    <div className={isPage ? 'w-full' : 'fixed inset-0 z-50 flex items-end justify-center bg-[#132d31]/55 p-0 backdrop-blur-[2px] sm:items-center sm:p-5'} onMouseDown={(event) => { if (!isPage && event.target === event.currentTarget) onClose(); }} data-testid={isPage ? `page-campaign-detail-${campaign.id}` : `dialog-campaign-detail-${campaign.id}`}>
      <section ref={dialogRef} role={isPage ? undefined : 'dialog'} aria-modal={isPage ? undefined : true} aria-labelledby={`detail-title-${campaign.id}`} tabIndex={isPage ? undefined : -1} className={`${isPage ? 'w-full rounded-2xl' : 'max-h-[94dvh] w-full max-w-3xl overflow-y-auto rounded-t-[1.4rem] shadow-[0_26px_90px_-34px_rgba(11,48,47,.48)] sm:rounded-[1.4rem]'} border border-card-border bg-card`}>
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-border/80 bg-card/95 px-5 py-4 backdrop-blur sm:px-7">
          <div className="flex min-w-0 items-center gap-3">
            <ProjectMark project={project} size="large" />
            <div className="min-w-0"><p className="truncate font-mono text-[10px] uppercase tracking-[.15em] text-primary">{project.name} / {campaign.network}</p><h2 id={`detail-title-${campaign.id}`} className="font-display mt-1 text-xl font-bold sm:text-2xl">{campaign.name}</h2></div>
          </div>
          {isPage ? <Link href="/panel/user" data-testid={`button-back-campaign-${campaign.id}`} className="shrink-0 rounded-lg border border-border px-3 py-2 text-xs font-semibold transition hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Back to campaigns</Link> : <button type="button" aria-label="Close campaign details" onClick={onClose} data-testid={`button-close-campaign-${campaign.id}`} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-border text-muted-foreground transition hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><X className="h-4 w-4" /></button>}
        </div>
        <div className="space-y-6 px-5 py-5 sm:px-7 sm:py-7">
          <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-center">
            <p className="max-w-2xl text-sm leading-6 text-muted-foreground">{campaign.description}</p>
            <div className="rounded-xl border border-border/80 bg-background/70 px-3 py-2.5">
              {status === 'completed'
                ? <span className="inline-flex items-center gap-2 text-xs font-semibold text-muted-foreground"><CheckCircle2 className="h-4 w-4" />Campaign ended</span>
                : status === 'paused'
                  ? <span className="text-xs font-semibold text-muted-foreground" data-testid="status-official-campaign-paused">Official campaign paused</span>
                  : <Countdown campaign={campaign} now={now} />}
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-border/80 bg-background/60 p-4"><p className="font-mono text-[9px] uppercase tracking-[.14em] text-muted-foreground">Campaign window</p><p className="mt-2 flex items-center gap-2 text-xs font-semibold"><CalendarDays className="h-3.5 w-3.5 text-primary" />{dateTime(campaign.startsAt)}</p><p className="mt-1 pl-[22px] text-xs text-muted-foreground">through {dateTime(campaign.endsAt)}</p></div>
            <div className="rounded-xl border border-border/80 bg-background/60 p-4"><p className="font-mono text-[9px] uppercase tracking-[.14em] text-muted-foreground">Campaign rails</p><div className="mt-2 flex flex-wrap gap-2"><span className="rounded-full bg-secondary px-2.5 py-1 font-mono text-[10px] font-semibold text-secondary-foreground">{campaign.network}</span><span className="rounded-full bg-primary/10 px-2.5 py-1 font-mono text-[10px] font-semibold text-primary">{campaign.tokenSymbol}</span></div><p className="mt-2 text-xs text-muted-foreground">Gas paid by <span className="font-semibold text-foreground">{campaign.gasPayer === 'user' ? 'participant' : 'project owner'}</span></p></div>
          </div>
          {isPage && !campaign.fundingExhausted && <WalletManagementPanel initialNetworkName={campaign.network} compact />}
          <section aria-labelledby={`tasks-title-${campaign.id}`}>
            <div className="mb-3 flex items-end justify-between gap-3">
              <div><p className="font-mono text-[9px] uppercase tracking-[.15em] text-primary">Campaign configuration</p><h3 id={`tasks-title-${campaign.id}`} className="font-display mt-1 text-lg font-bold">Tasks & rewards</h3></div>
              <span className="font-mono text-[10px] text-muted-foreground">{campaign.tasks.length} configured</span>
            </div>
            {status === 'paused' && <p role="status" className="mb-3 rounded-xl border border-border bg-muted/60 px-4 py-3 text-xs leading-5 text-muted-foreground" data-testid="notice-official-campaign-paused">Admin has paused this campaign. You can review its configured tasks, but progress and claims are unavailable while it is paused.</p>}
            {campaign.fundingExhausted && <p role="status" className="mb-3 rounded-xl border border-border bg-muted/60 px-4 py-3 text-xs leading-5 text-muted-foreground" data-testid={`notice-campaign-completed-${campaign.id}`}>Campaign funding is exhausted. New task progress and claims are unavailable.</p>}
            {isPage && progress.data && <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/15 bg-primary/[.035] px-4 py-3" data-testid={`task-reward-summary-${campaign.id}`}>
              <div><p className="text-xs font-semibold">Your completed task rewards</p><p className="mt-1 font-mono text-lg font-bold text-primary">{progress.data.earnedReward} {progress.data.tokenSymbol}</p><p className="mt-1 text-[10px] text-muted-foreground">{totalConfiguredRewards} {campaign.tokenSymbol} total task rewards configured</p><p className="mt-1 text-[10px] text-muted-foreground">Task progress is saved by the server. Claim success requires blockchain verification.</p></div>
              <span className="rounded-full bg-secondary px-3 py-1.5 text-xs font-semibold text-secondary-foreground">{progress.data.completedCount} / {campaign.tasks.length} complete</span>
            </div>}
            {isPage && progress.isLoading && <p role="status" className="mb-3 rounded-lg bg-muted/60 p-3 text-xs text-muted-foreground" data-testid="status-task-progress-loading">Loading your saved task progress…</p>}
            {isPage && progress.isError && <div role="alert" className="mb-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive" data-testid="alert-task-progress-load">
              <p>{taskErrorText(progress.error)}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" onClick={() => progress.refetch()} data-testid="button-retry-task-progress" className="rounded-md border border-destructive/25 px-2.5 py-1.5 font-semibold">Retry progress</button>
                <button type="button" onClick={async () => {
                  try { await navigator.clipboard.writeText(taskErrorText(progress.error)); setCopiedError(true); }
                  catch { return; }
                }} data-testid="button-copy-task-progress-error" className="inline-flex items-center gap-1.5 rounded-md border border-destructive/25 px-2.5 py-1.5 font-semibold"><Copy className="h-3 w-3" />{copiedError ? 'Copied' : 'Copy details'}</button>
              </div>
            </div>}
            {campaign.tasks.length ? <div className="divide-y divide-border/70 overflow-hidden rounded-xl border border-border/80">{campaign.tasks.map((task, index) => <TaskCard
              key={task.id}
              task={task}
              index={index}
              campaignId={campaign.id}
              tokenSymbol={campaign.tokenSymbol}
              completedAt={progress.data?.tasks.find((item) => item.taskId === task.id)?.completedAt ?? null}
              showStatus={isPage && Boolean(progress.data)}
              canRecord={isPage && Boolean(user?.id) && status === 'active'}
              pending={completeTask.isPending}
              onRecord={recordTaskAction}
            />)}</div> : <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">No tasks are configured for this campaign.</p>}
            {taskFeedback && <div role={taskFeedback.kind === 'error' ? 'alert' : 'status'} className={`mt-3 rounded-lg border p-3 text-xs ${taskFeedback.kind === 'error' ? 'border-destructive/30 bg-destructive/5 text-destructive' : 'border-primary/20 bg-primary/[.035] text-primary'}`} data-testid={`status-task-action-${taskFeedback.kind}`}>
              <p>{taskFeedback.text}</p>
              {taskFeedback.kind === 'error' && <div className="mt-2 flex flex-wrap gap-2">
                {taskFeedback.taskId && <button type="button" onClick={() => recordTaskAction(taskFeedback.taskId!)} disabled={completeTask.isPending} aria-busy={completeTask.isPending} data-testid="button-retry-task-action" className="inline-flex items-center gap-1.5 rounded-md border border-destructive/25 px-2.5 py-1.5 font-semibold disabled:opacity-50">{completeTask.isPending && <LoaderCircle className="h-3.5 w-3.5 animate-spin" />}{completeTask.isPending ? 'Retrying…' : 'Retry task update'}</button>}
                <button type="button" onClick={() => void copyTaskError()} data-testid="button-copy-task-action-error" className="inline-flex items-center gap-1.5 rounded-md border border-destructive/25 px-2.5 py-1.5 font-semibold"><Copy className="h-3 w-3" />{copiedError ? 'Copied' : 'Copy details'}</button>
                {copyErrorFeedback && <span role="status" className="basis-full text-[10px]">{copyErrorFeedback}</span>}
              </div>}
            </div>}
            {isPage && completeTask.isPending && <p role="status" className="mt-2 inline-flex items-center gap-2 text-xs text-muted-foreground" data-testid="status-task-action-saving"><LoaderCircle className="h-3.5 w-3.5 animate-spin" />Saving task progress…</p>}
          </section>
          {isPage && !campaign.fundingExhausted && status !== 'paused' && <CampaignClaimPanel campaignId={campaign.id} />}
          <section aria-labelledby={`project-links-title-${campaign.id}`} className="rounded-xl border border-border/80 bg-background/50 p-4" data-testid={`project-links-${campaign.id}`}>
            <div><p className="font-mono text-[9px] uppercase tracking-[.15em] text-primary">Official channels</p><h3 id={`project-links-title-${campaign.id}`} className="font-display mt-1 text-base font-bold">Project links</h3></div>
            <div className="mt-3 flex flex-wrap gap-2">
              {project.website && <a href={project.website} target="_blank" rel="noreferrer" data-testid={`link-project-website-${project.id}`} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs font-semibold hover:border-primary/40 hover:text-primary"><ExternalLink className="h-3.5 w-3.5" />Website</a>}
              {project.socialLinks.map((link, index) => {
                const Icon = socialIcon(link.label);
                return <a key={`${link.url}-${index}`} href={link.url} target="_blank" rel="noreferrer" data-testid={`link-project-social-${project.id}-${index}`} aria-label={`${link.label} official link`} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs font-semibold hover:border-primary/40 hover:text-primary">
                  {Icon ? <Icon aria-hidden="true" className="h-3.5 w-3.5" /> : <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />}
                  {link.label}
                </a>;
              })}
            </div>
          </section>
          <section className="grid gap-3 sm:grid-cols-2">
            <InfoBlock title="Referral reward details" icon={ArrowUpRight} text={campaign.referralRewardDetails || 'No referral rewards are configured.'} testId={`referral-details-${campaign.id}`} />
            <InfoBlock title="Token distribution" icon={Network} text={campaign.tokenDistributionDetails} testId={`distribution-details-${campaign.id}`} />
          </section>
          <section className="rounded-xl border border-[#d4e2d8] bg-[#f2f7f1] p-4" data-testid={`referral-allocation-${campaign.id}`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><p className="font-mono text-[9px] uppercase tracking-[.16em] text-[#607a6f]">Referral allocation</p><h3 className="font-display mt-1 text-base font-bold text-[#214944]">Per qualified participant</h3></div>
              <span className="rounded-full bg-white px-2.5 py-1 font-mono text-[9px] text-[#176b64]">Accrued, not transferred</span>
            </div>
            {isValidTokenAmount(campaign.referralRewardAmount) ? <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <div className="rounded-lg bg-white px-3 py-2.5"><p className="text-[9px] text-[#71837d]">Configured total</p><p className="mt-1 font-mono text-sm font-semibold text-[#214944]">{campaign.referralRewardAmount} {campaign.tokenSymbol}</p></div>
              <div className="rounded-lg bg-white px-3 py-2.5"><p className="text-[9px] text-[#71837d]">Equal share per level</p><p className="mt-1 font-mono text-sm font-semibold text-[#214944]">{splitTokenAmountIntoFive(campaign.referralRewardAmount).perLevel} {campaign.tokenSymbol}</p></div>
            </div> : <p className="mt-3 rounded-lg bg-white px-3 py-2 text-xs text-[#71837d]">No valid referral allocation is configured for this campaign.</p>}
            <p className="mt-3 text-[10px] leading-5 text-[#607a6f]">The configured amount is the total across five levels, split equally once when this participant first earns an eligible task reward. Missing-level shares remain undistributed. Task rewards are separate; referral amounts shown in accounts are accrued liabilities and have not been paid or transferred.</p>
          </section>
          <p className="flex items-start gap-2 rounded-lg border border-[#d9e7e2] bg-[#f0f6f2] p-3 text-[11px] leading-5 text-[#45615b]"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />Campaign information shown here is the approved public configuration. Review links and requirements directly before participating.</p>
        </div>
      </section>
    </div>
  );
}

function TaskCard({
  task,
  index,
  campaignId,
  tokenSymbol,
  completedAt,
  showStatus,
  canRecord,
  pending,
  onRecord,
}: {
  task: CampaignTaskPublic;
  index: number;
  campaignId: string;
  tokenSymbol: string;
  completedAt: string | null;
  showStatus: boolean;
  canRecord: boolean;
  pending: boolean;
  onRecord: (taskId: string) => void;
}) {
  return <article className="flex gap-3 bg-card p-4" data-testid={`task-campaign-${campaignId}-${index}`}>
    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-secondary text-secondary-foreground"><Gift className="h-4 w-4" /></span>
    <div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><h4 className="text-sm font-semibold">{task.name}</h4><p className="mt-0.5 font-mono text-[9px] uppercase tracking-wide text-muted-foreground">{task.type.replaceAll('_', ' ')} · {task.required ? 'Required' : 'Optional'}</p></div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="shrink-0 rounded-md bg-[#e5f2ec] px-2 py-1 font-mono text-[10px] font-semibold text-[#176b64]">{task.rewardAmount} {tokenSymbol}</span>
          {showStatus && <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${completedAt ? 'bg-[#e5f2ec] text-[#176b64]' : 'bg-muted text-muted-foreground'}`} data-testid={`status-task-${task.id}`}>{completedAt ? 'Completed' : 'Not completed'}</span>}
        </div>
      </div>
      <p className="mt-2 whitespace-pre-wrap text-xs leading-5 text-muted-foreground">{task.instructions}</p>
      {task.url
        ? <a href={task.url} target="_blank" rel="noreferrer" onClick={() => { if (canRecord) onRecord(task.id); }} data-testid={`link-task-reference-${campaignId}-${index}`} className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-primary underline-offset-4 hover:underline">Open task link <ExternalLink className="h-3 w-3" /></a>
        : canRecord && <button type="button" onClick={() => onRecord(task.id)} disabled={pending} data-testid={`button-complete-task-${task.id}`} className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-primary underline-offset-4 hover:underline disabled:opacity-50">{pending ? 'Saving…' : 'Record task action'}<CheckCircle2 className="h-3.5 w-3.5" /></button>}
      {completedAt && <p className="mt-1 text-[10px] text-muted-foreground" data-testid={`text-task-completed-at-${task.id}`}>Recorded {dateTime(completedAt)}</p>}
    </div>
  </article>;
}

function ProjectMark({ project, size = 'small' }: { project: CampaignProject; size?: 'small' | 'large' }) {
  return <span className={`grid shrink-0 place-items-center overflow-hidden rounded-xl border border-border/70 bg-secondary font-display font-bold text-primary ${size === 'large' ? 'h-12 w-12 text-lg' : 'h-11 w-11 text-base'}`} data-testid={`project-logo-${project.id}`}>
    {project.logoPath ? <img src={`${import.meta.env.BASE_URL.replace(/\/$/, '')}/api/projects/${project.id}/assets/logo`} alt={`${project.name} logo`} loading="lazy" decoding="async" className="h-full w-full object-cover" /> : project.name.slice(0, 1).toUpperCase()}
  </span>;
}

function InfoBlock({ title, icon: Icon, text, testId }: { title: string; icon: typeof Gift; text: string; testId: string }) {
  return <article className="rounded-xl border border-border/80 bg-background/60 p-4" data-testid={testId}><div className="flex items-center gap-2"><span className="grid h-7 w-7 place-items-center rounded-lg bg-secondary text-primary"><Icon className="h-3.5 w-3.5" /></span><h3 className="text-xs font-bold">{title}</h3></div><p className="mt-3 whitespace-pre-wrap text-xs leading-5 text-muted-foreground">{text}</p></article>;
}

function CampaignCard({ entry, now }: { entry: CampaignEntry; now: number }) {
  const { campaign, project, status } = entry;
  return <article className="group relative overflow-hidden rounded-2xl border border-card-border bg-card transition duration-200 hover:-translate-y-0.5 hover:border-primary/35 hover:shadow-[0_16px_34px_-24px_rgba(23,107,100,.35)]" data-testid={`card-campaign-${campaign.id}`}>
    <div className={`absolute inset-y-0 left-0 w-[3px] ${status === 'active' ? 'bg-[#176b64]' : status === 'upcoming' ? 'bg-[#d3a83c]' : 'bg-[#a9bbb6]'}`} />
    <div className="p-4 pl-5 sm:p-5 sm:pl-6">
      <div className="flex items-start justify-between gap-3"><div className="flex min-w-0 items-center gap-3"><ProjectMark project={project} /><div className="min-w-0"><p className="truncate font-mono text-[9px] uppercase tracking-[.14em] text-muted-foreground">{project.name}</p><span className="mt-1 inline-flex rounded-full bg-secondary px-2 py-0.5 font-mono text-[9px] font-semibold text-secondary-foreground">{campaign.network}</span></div></div><span className={`shrink-0 rounded-full px-2.5 py-1 font-mono text-[9px] uppercase tracking-wide ${status === 'active' ? 'bg-[#e4f2ec] text-[#176b64]' : status === 'upcoming' ? 'bg-[#fbf1d8] text-[#805d08]' : 'bg-muted text-muted-foreground'}`}>{status}</span></div>
      <h3 className="font-display mt-4 line-clamp-2 text-lg font-bold leading-tight">{campaign.name}</h3>
      <p className="mt-2 line-clamp-2 min-h-10 text-xs leading-5 text-muted-foreground">{campaign.description}</p>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-3"><div className="flex flex-wrap gap-2"><span className="inline-flex items-center gap-1 rounded-md bg-background px-2 py-1 font-mono text-[9px] text-muted-foreground"><CalendarDays className="h-3 w-3" />{dateTime(campaign.startsAt).split(',')[0]}</span><span className="rounded-md bg-primary/10 px-2 py-1 font-mono text-[9px] font-semibold text-primary">{campaign.tokenSymbol}</span></div>{status !== 'completed' ? <Countdown campaign={campaign} now={now} compact /> : <span className="font-mono text-[10px] text-muted-foreground">Ended {dateTime(campaign.endsAt).split(',')[0]}</span>}</div>
       <Link href={`/panel/user/campaign/${campaign.id}?projectId=${encodeURIComponent(project.id)}`} aria-label={`View details for ${campaign.name}`} data-testid={`button-view-campaign-${campaign.id}`} className="mt-4 flex min-h-10 w-full items-center justify-between rounded-lg border border-border px-3 text-xs font-semibold transition-colors hover:border-primary/40 hover:bg-primary/[.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><span>View campaign details</span><ArrowUpRight className="h-4 w-4 text-primary transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" /></Link>
    </div>
  </article>;
}

export default function CampaignDashboard({ campaignId }: { campaignId?: string } = {}) {
  const searchString = useSearch();
  const searchParams = new URLSearchParams(searchString.replace(/^\?/, ''));
  const projectId = searchParams.get('projectId') ?? '';
  const officialRoute = searchParams.get('official') === '1';
  const legacyDetailRoute = Boolean(campaignId) && !projectId && !officialRoute;
  const projectsQuery = useListPublicProjects({
    query: {
      queryKey: getListPublicProjectsQueryKey(),
      enabled: !campaignId || legacyDetailRoute,
      staleTime: 60_000,
      refetchInterval: campaignId ? false : 60_000,
      refetchOnWindowFocus: true,
    },
  });
  const officialQuery = useGetOfficialCampaign({
    query: {
      queryKey: getGetOfficialCampaignQueryKey(),
      enabled: !campaignId || officialRoute || legacyDetailRoute,
      staleTime: 60_000,
      refetchInterval: campaignId ? false : 60_000,
      refetchOnWindowFocus: true,
    },
  });
  const projectDetailQuery = useGetPublicProjectDetail(projectId, {
    query: {
      queryKey: getGetPublicProjectDetailQueryKey(projectId),
      enabled: Boolean(campaignId && projectId && !officialRoute),
      staleTime: 60_000,
    },
  });
  const [, setLocation] = useLocation();
  const [now, setNow] = useState(() => Date.now());
  const [selectedTab, setSelectedTab] = useState<TabKey>('active');
  const [search, setSearch] = useState('');
  const [network, setNetwork] = useState('all');
  const goBack = useCallback(() => setLocation('/panel/user'), [setLocation]);

  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, []);

  const entries = useMemo(() => (projectsQuery.data?.items ?? [])
    .flatMap((project) => project.campaigns.map((campaign) => ({ project, campaign, status: classify(campaign, now) })))
    .sort((a, b) => a.campaign.displayOrder - b.campaign.displayOrder), [projectsQuery.data, now]);
  const official = officialQuery.data ? officialEntry(officialQuery.data, now) : null;
  const networks = useMemo(() => Array.from(new Set(entries.map(({ campaign }) => campaign.network).filter(Boolean))).sort((a, b) => a.localeCompare(b)), [entries]);
  const counts = useMemo(() => entries.reduce((result, entry) => { if (entry.status !== 'paused') result[entry.status] += 1; return result; }, { active: 0, upcoming: 0, completed: 0 }), [entries]);
  const filtered = useMemo(() => entries.filter(({ campaign, project, status }) => {
    const matchesTab = status === selectedTab;
    const query = search.trim().toLocaleLowerCase();
    const matchesSearch = !query || [campaign.name, campaign.description, project.name, campaign.tokenSymbol, campaign.network].some((value) => value.toLocaleLowerCase().includes(query));
    return matchesTab && matchesSearch && (network === 'all' || campaign.network === network);
  }), [entries, network, search, selectedTab]);

  if (campaignId) {
    if (officialRoute) {
      if (officialQuery.isLoading && !officialQuery.data) return <section className="mt-8" data-testid="page-official-campaign-loading"><div role="status" aria-label="Loading official campaign details" className="skeleton h-72 rounded-2xl" /></section>;
      if (officialQuery.isError && !officialQuery.data) return <section role="alert" className="mt-8 rounded-2xl border border-destructive/25 bg-card p-6" data-testid="page-official-campaign-error"><h2 className="text-sm font-bold">Campaign details are unavailable</h2><p className="mt-1 text-xs text-muted-foreground">The official campaign configuration could not be checked.</p><button type="button" onClick={() => officialQuery.refetch()} className="mt-3 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground">Retry</button></section>;
      if (official?.campaign.id === campaignId) return <section className="mt-8" data-testid="page-campaign"><CampaignDetail entry={official} now={now} onClose={goBack} isPage /></section>;
      return <section className="mt-8 rounded-2xl border border-dashed border-border bg-card p-8 text-center" data-testid="page-campaign-not-found"><h2 className="font-display text-xl font-bold">Campaign not found</h2><p className="mt-2 text-sm text-muted-foreground">This campaign is no longer publicly available.</p><button type="button" onClick={goBack} data-testid="button-back-missing-campaign" className="mt-4 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">Back to campaigns</button></section>;
    }
    if (projectId) {
      if (projectDetailQuery.isLoading) return <section className="mt-8 space-y-4" data-testid="page-campaign-loading"><div role="status" aria-label="Loading campaign details" className="skeleton h-72 rounded-2xl" /></section>;
      if (projectDetailQuery.isError) return <section role="alert" className="mt-8 rounded-2xl border border-destructive/25 bg-card p-6" data-testid="page-campaign-error"><h2 className="text-sm font-bold">Campaign details are unavailable</h2><p className="mt-1 text-xs text-muted-foreground">The approved campaign could not be loaded.</p><div className="mt-4 flex gap-3"><button type="button" onClick={() => projectDetailQuery.refetch()} data-testid="button-retry-campaign-page" className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground">Retry</button><button type="button" onClick={goBack} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold">Back to campaigns</button></div></section>;
      const detail = projectDetailQuery.data;
      const selected = detail?.campaigns.find((item) => item.campaign.id === campaignId);
      if (!detail || !selected) return <section className="mt-8 rounded-2xl border border-dashed border-border bg-card p-8 text-center" data-testid="page-campaign-not-found"><h2 className="font-display text-xl font-bold">Campaign not found</h2><p className="mt-2 text-sm text-muted-foreground">This campaign is no longer publicly available.</p><button type="button" onClick={goBack} data-testid="button-back-missing-campaign" className="mt-4 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">Back to campaigns</button></section>;
      const entry = projectCampaignEntry(detail.project, selected.campaign, now);
      return <section className="mt-8" data-testid="page-campaign"><CampaignDetail entry={entry} now={now} onClose={goBack} isPage /></section>;
    }
    if (officialQuery.isLoading && !officialQuery.data) return <section className="mt-8" data-testid="page-official-campaign-loading"><div role="status" aria-label="Loading official campaign details" className="skeleton h-72 rounded-2xl" /></section>;
    if (official?.campaign.id === campaignId) return <section className="mt-8" data-testid="page-campaign"><CampaignDetail entry={official} now={now} onClose={goBack} isPage /></section>;
    if (projectsQuery.isLoading) return <section className="mt-8 space-y-4" data-testid="page-campaign-loading"><div role="status" aria-label="Loading campaign details" className="skeleton h-72 rounded-2xl" /></section>;
    if (officialQuery.isError && !entries.some((entry) => entry.campaign.id === campaignId)) return <section role="alert" className="mt-8 rounded-2xl border border-destructive/25 bg-card p-6" data-testid="page-official-campaign-error"><h2 className="text-sm font-bold">Campaign details are unavailable</h2><p className="mt-1 text-xs text-muted-foreground">The official campaign configuration could not be checked.</p><button type="button" onClick={() => officialQuery.refetch()} className="mt-3 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground">Retry</button></section>;
    if (projectsQuery.isError) return <section role="alert" className="mt-8 rounded-2xl border border-destructive/25 bg-card p-6" data-testid="page-campaign-error"><h2 className="text-sm font-bold">Campaign details are unavailable</h2><p className="mt-1 text-xs text-muted-foreground">The approved campaign could not be loaded.</p><div className="mt-4 flex gap-3"><button type="button" onClick={() => projectsQuery.refetch()} data-testid="button-retry-campaign-page" className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground">Retry</button><button type="button" onClick={goBack} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold">Back to campaigns</button></div></section>;
    const focused = entries.find((entry) => entry.campaign.id === campaignId);
    if (!focused) return <section className="mt-8 rounded-2xl border border-dashed border-border bg-card p-8 text-center" data-testid="page-campaign-not-found"><h2 className="font-display text-xl font-bold">Campaign not found</h2><p className="mt-2 text-sm text-muted-foreground">This campaign is no longer publicly available.</p><button type="button" onClick={goBack} data-testid="button-back-missing-campaign" className="mt-4 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">Back to campaigns</button></section>;
    return <section className="mt-8" data-testid="page-campaign"><CampaignDetail entry={{ ...focused, status: classify(focused.campaign, now) }} now={now} onClose={goBack} isPage /></section>;
  }

  return <section className="mt-8 space-y-5" data-testid="section-campaign-directory">
    <header className="relative overflow-hidden rounded-2xl bg-[#173f45] px-5 py-6 text-[#f3f4e8] sm:px-7 sm:py-7">
      <div className="pointer-events-none absolute -right-6 -top-16 h-56 w-56 rounded-full border border-[#c5ddc9]/15 sm:right-8"><div className="absolute inset-6 rounded-full border border-[#c5ddc9]/15"><div className="absolute inset-6 rounded-full border border-[#c5ddc9]/15" /></div></div>
      <div className="relative max-w-2xl"><p className="font-mono text-[9px] uppercase tracking-[.2em] text-[#b5d7c8]">Airdrop Launchpad / approved campaigns</p><h2 className="font-display mt-2 text-2xl font-bold tracking-tight sm:text-3xl">Find your next drop.</h2><p className="mt-2 max-w-xl text-xs leading-5 text-[#d0e1d8] sm:text-sm">Clear campaign windows. Published requirements. No guesswork about what is configured.</p></div>
      <div className="relative mt-5 flex flex-wrap gap-2 text-[10px] text-[#d6e5dd]"><span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[.06] px-3 py-1.5"><ShieldCheck className="h-3.5 w-3.5 text-[#b7ddc8]" />Admin-approved listings</span><span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[.06] px-3 py-1.5"><Clock3 className="h-3.5 w-3.5 text-[#e5c66a]" />Windows update live</span></div>
    </header>
    {officialQuery.isLoading ? <div role="status" aria-label="Loading official campaign" className="skeleton h-40 rounded-2xl" data-testid="official-campaign-loading" /> :
      officialQuery.isError && !officialQuery.data ? <div role="alert" className="rounded-xl border border-destructive/25 bg-card p-4 text-xs text-destructive" data-testid="official-campaign-error">Official campaign details could not load. <button type="button" onClick={() => officialQuery.refetch()} className="font-semibold underline">Retry</button></div> :
      officialQuery.data && <OfficialCampaignRow data={officialQuery.data} now={now} />}
    {projectsQuery.isLoading ? <div role="status" aria-label="Loading campaigns" className="grid gap-4 sm:grid-cols-2"><div className="skeleton h-56 rounded-2xl" /><div className="skeleton h-56 rounded-2xl" /></div> :
      projectsQuery.isError ? <div role="alert" className="rounded-2xl border border-destructive/25 bg-card p-6"><div className="flex items-start gap-3"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-destructive/10 text-destructive"><AlertTriangle className="h-4 w-4" /></span><div><h3 className="text-sm font-bold">Campaign directory unavailable</h3><p className="mt-1 text-xs leading-5 text-muted-foreground">Approved listings could not be loaded. Try again in a moment.</p><button type="button" onClick={() => projectsQuery.refetch()} data-testid="button-retry-campaigns" className="mt-3 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Retry directory</button></div></div></div> :
      entries.length === 0 ? <div className="rounded-2xl border border-dashed border-border bg-card px-5 py-12 text-center" data-testid="empty-campaign-directory"><span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-secondary text-primary"><Filter className="h-5 w-5" /></span><h3 className="font-display mt-4 text-lg font-bold">No owner campaigns yet</h3><p className="mx-auto mt-1 max-w-sm text-xs leading-5 text-muted-foreground">Approved live owner listings will appear below the official campaign.</p></div> :
      <>
        <div className="grid grid-cols-3 gap-2 sm:gap-3" role="tablist" aria-label="Campaign status">
          {tabs.map(({ id, label, icon: Icon, hint }) => <button type="button" role="tab" aria-selected={selectedTab === id} aria-controls="campaign-results" onClick={() => setSelectedTab(id)} key={id} data-testid={`tab-campaign-${id}`} className={`rounded-xl border p-3 text-left transition-colors sm:flex sm:items-center sm:justify-between sm:px-4 ${selectedTab === id ? 'border-primary/35 bg-primary/[.055]' : 'border-border/80 bg-card hover:bg-secondary/40'}`}><span className="flex items-center gap-2"><span className={`grid h-7 w-7 place-items-center rounded-lg ${selectedTab === id ? 'bg-primary text-primary-foreground' : 'bg-secondary text-muted-foreground'}`}><Icon className="h-3.5 w-3.5" /></span><span><span className="block text-xs font-bold">{label}</span><span className="hidden text-[9px] text-muted-foreground sm:block">{hint}</span></span></span><span className="mt-2 block font-mono text-[10px] text-muted-foreground sm:mt-0">{counts[id]} <span className="hidden sm:inline">campaigns</span></span></button>)}
        </div>
        <div className="flex flex-col gap-2 rounded-xl border border-border/80 bg-card p-3 sm:flex-row sm:items-center">
          <label className="relative min-w-0 flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><span className="sr-only">Search campaigns</span><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search campaigns, projects, tokens…" data-testid="input-search-campaigns" className="h-10 w-full rounded-lg border border-input bg-background pl-9 pr-3 text-xs outline-none transition placeholder:text-muted-foreground/80 focus:border-primary focus:ring-2 focus:ring-primary/15" /></label>
          <label className="relative flex min-h-10 items-center gap-2 rounded-lg border border-input bg-background px-3 text-xs"><Network className="h-3.5 w-3.5 text-primary" /><span className="sr-only">Filter by blockchain network</span><select aria-label="Filter by blockchain network" value={network} onChange={(event) => setNetwork(event.target.value)} data-testid="select-campaign-network" className="min-w-0 flex-1 bg-transparent font-semibold outline-none sm:min-w-[145px]"><option value="all">All networks</option>{networks.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
        </div>
        <div id="campaign-results" role="tabpanel" aria-label={`${selectedTab} campaigns`} className="space-y-3">
          <div className="flex items-end justify-between gap-3"><div><p className="font-mono text-[9px] uppercase tracking-[.16em] text-primary">Campaign windows</p><h3 className="font-display mt-1 text-xl font-bold">{tabs.find((tab) => tab.id === selectedTab)?.label} campaigns</h3></div><span className="font-mono text-[10px] text-muted-foreground">{filtered.length} shown</span></div>
           {filtered.length ? <div className="grid gap-3 sm:grid-cols-2">{filtered.map((entry) => <CampaignCard key={entry.campaign.id} entry={entry} now={now} />)}</div> : <div className="rounded-xl border border-dashed border-border bg-card px-5 py-10 text-center" data-testid="empty-filtered-campaigns"><p className="text-sm font-semibold">No campaigns match this view</p><p className="mt-1 text-xs text-muted-foreground">Try another network or search term.</p><button type="button" onClick={() => { setSearch(''); setNetwork('all'); }} data-testid="button-clear-campaign-filters" className="mt-3 text-xs font-semibold text-primary underline-offset-4 hover:underline">Clear filters</button></div>}
        </div>
      </>}
  </section>;
}
