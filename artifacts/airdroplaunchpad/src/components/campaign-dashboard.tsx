import { BrandMark } from '@/components/brand-mark';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { useUser } from '@/lib/app-auth';
import {
  getGetCampaignClaimStatusQueryKey,
  getGetCampaignTaskProgressQueryKey,
  getGetOfficialCampaignQueryKey,
  getGetPublicProjectDetailQueryKey,
  getListPublicProjectsQueryKey,
  useCompleteCampaignTask,
  useGetCampaignClaimStatus,
  useGetOfficialCampaign,
  useGetPublicProjectDetail,
  useGetCampaignTaskProgress,
  useListPublicProjects,
} from '@workspace/api-client-react';
import type { CampaignTaskPublic, DiscoveryCampaignSummary, OfficialCampaignPublicResponse, ProjectCampaignPublic, PublicProject } from '@workspace/api-client-react';
import { AlertTriangle, ArrowDownRight, ArrowUpRight, CalendarDays, CheckCircle2, Clock3, Copy, ExternalLink, Filter, Gift, LoaderCircle, Network, QrCode, Search, ShieldCheck, X, Megaphone } from 'lucide-react';
import { SiDiscord, SiFacebook, SiInstagram, SiMedium, SiTelegram, SiTiktok, SiX, SiYoutube } from 'react-icons/si';
import type { IconType } from 'react-icons';
import { isValidTokenAmount, splitTokenAmountIntoFive, sumTokenAmounts } from '@/lib/token-amount';
import WalletManagementPanel from '@/components/wallet-management-panel';
import CampaignClaimPanel from '@/components/campaign-claim-panel';
import { TaskQrModal } from '@/components/task-qr-modal';
import { safeErrorDetails } from '@/lib/error-feedback';
import { LiveCountdown } from '@/components/live-countdown';
import { PublishedProjectsSection } from '@/components/published-projects';

type CampaignStatus = 'upcoming' | 'running' | 'inactive' | 'completed';
type CampaignProject = Pick<PublicProject, 'id' | 'name' | 'logoPath' | 'website' | 'socialLinks'>;
export type CampaignEntry = { project: CampaignProject; campaign: ProjectCampaignPublic; status: CampaignStatus };
type TabKey = CampaignStatus;

const tabs: { id: TabKey; label: string; icon: typeof CheckCircle2; hint: string }[] = [
  { id: 'upcoming', label: 'Upcoming', icon: ArrowUpRight, hint: 'On the horizon' },
  { id: 'running', label: 'Running', icon: CheckCircle2, hint: 'Open now' },
  { id: 'inactive', label: 'Inactive', icon: Clock3, hint: 'Not accepting participation' },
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
  const start = new Date(campaign.startsAt).getTime();
  const end = new Date(campaign.endsAt).getTime();
  if (campaign.discoveryStatus === 'complete' || campaign.status === 'completed' || now >= end) return 'completed';
  if (now < start) return 'upcoming';
  if (campaign.discoveryStatus === 'inactive' || campaign.fundingExhausted) return 'inactive';
  return 'running';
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
  const status: CampaignStatus = data.status === 'completed' ? 'completed' : !data.isEnabled || data.status === 'paused' ? 'inactive' : data.status === 'active' ? 'running' : data.status === 'upcoming' ? 'upcoming' : classify(data.campaign, now);
  return { project, campaign: data.campaign, status };
}

export function projectCampaignEntry(
  project: CampaignProject,
  summary: DiscoveryCampaignSummary,
  now: number,
): CampaignEntry {
  const campaign: ProjectCampaignPublic = {
    id: summary.id,
    name: summary.name,
    description: summary.description,
    startsAt: summary.startsAt,
    endsAt: summary.endsAt,
    timezone: summary.timezone,
    campaignInstructions: summary.campaignInstructions,
    eligibilityConditions: summary.eligibilityConditions,
    participationLimit: summary.participationLimit,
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
  const { user } = useUser();
  const officialCampaignId = entry?.campaign.id ?? '';
  const claimStatus = useGetCampaignClaimStatus(officialCampaignId, {
    query: {
      enabled: Boolean(user?.id && officialCampaignId),
      queryKey: [...getGetCampaignClaimStatusQueryKey(officialCampaignId), user?.id ?? 'signed-out'],
      staleTime: 30_000,
    },
  });
  const status = data.status === 'unconfigured' ? 'setup required' : data.status === 'completed' ? 'completed' : !data.isEnabled || data.status === 'paused' ? 'inactive' : data.status === 'active' ? 'running' : data.status;
  const statusStyle = status === 'running' ? 'border border-[#70a992]/35 bg-[#24483f] text-[#b9e2c7]' : status === 'upcoming' ? 'border border-[#bfdcc9]/35 bg-[#2d4948] text-[#d5eadb]' : status === 'inactive' ? 'border border-[#a7bbb2]/20 bg-[#304345] text-[#d1ddd6]' : status === 'completed' ? 'border border-[#a7bbb2]/20 bg-[#304345] text-[#d1ddd6]' : 'border border-[#a7bbb2]/25 bg-[#304345] text-[#d1ddd6]';
  return <article id="official-campaign" className="relative overflow-hidden rounded-2xl border border-[#5e8278] bg-[#223e44] text-[#edf2e9] shadow-[0_16px_38px_-28px_rgba(10,31,31,.55)]" data-testid="row-official-campaign">
    <div className="absolute inset-y-0 left-0 w-1 bg-[#bfdcc9]" />
    <div className="grid gap-4 p-4 pl-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start sm:p-5 sm:pl-6">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2"><span className="rounded-full border border-[#bfdcc9]/25 bg-[#29464a] px-2.5 py-1 font-mono text-[9px] font-bold uppercase tracking-[.12em] text-[#d5eadb]">Official · Airdrop Launchpad</span><span className={`rounded-full px-2.5 py-1 font-mono text-[9px] uppercase ${statusStyle}`} data-testid="status-official-campaign">{status}</span></div>
        <div className="mt-3 flex items-center gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-[#d6e2c9]/70 bg-[#dfeae1]"><BrandMark className="h-9 w-9" /></span><div className="min-w-0"><p className="font-mono text-[9px] uppercase tracking-[.14em] text-[#a8bdb1]">Permanent launch campaign</p><h3 className="font-display text-xl font-bold leading-tight text-[#f2f4e9] sm:text-2xl">{data.name}<span className="ml-2 font-mono text-sm text-[#bfdcc9]">/{data.tokenSymbol}</span></h3></div></div>
        {entry ? <>
          <p className="mt-3 max-w-3xl text-xs leading-5 text-[#c4d1c8]">{entry.campaign.description}</p>
         <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[10px] text-[#b2c4b8]"><span className="inline-flex items-center gap-1.5"><CalendarDays className="h-3.5 w-3.5 text-[#bfdcc9]" />{dateTime(entry.campaign.startsAt).split(',')[0]} – {dateTime(entry.campaign.endsAt).split(',')[0]}</span><span className="font-mono">{entry.campaign.network}</span>{entry.status !== 'completed' && entry.status !== 'inactive' && <LiveCountdown endsAt={entry.campaign.endsAt} compact testId={`countdown-campaign-${entry.campaign.id}`} />}</div>
           <div className="mt-3 flex flex-wrap gap-2 text-[10px]" data-testid="official-campaign-configuration-summary">
             <span className="rounded-lg border border-white/10 bg-white/[.05] px-3 py-2"><span className="font-mono text-[#a8bdb1]">TASKS</span><strong className="ml-2">{entry.campaign.tasks.length} configured</strong></span>
             <span className="rounded-lg border border-white/10 bg-white/[.05] px-3 py-2"><span className="font-mono text-[#a8bdb1]">TASK REWARDS</span><strong className="ml-2">{sumTokenAmounts(entry.campaign.tasks.map((task) => task.rewardAmount))} {entry.campaign.tokenSymbol}</strong></span>
           </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-2" data-testid="official-campaign-personal-status">
            <div className="rounded-lg border border-white/10 bg-white/[.05] px-3 py-2.5">
              <p className="font-mono text-[9px] font-semibold uppercase tracking-wide text-[#a8bdb1]">Verified task progress</p>
              {claimStatus.isLoading ? <p role="status" className="mt-1 text-xs text-[#d0ded5]">Checking your progress…</p>
                : claimStatus.data ? <><p className="mt-1 text-sm font-bold text-[#f2f4e9]" data-testid="official-campaign-verified-progress">{claimStatus.data.completedCount} of {entry.campaign.tasks.length} tasks verified</p><p className="mt-1 text-[10px] text-[#a8bdb1]">Only verified completion counts toward rewards.</p></>
                  : claimStatus.isError ? <p role="status" className="mt-1 text-xs text-[#d0ded5]">Progress could not load. Open the campaign to retry.</p>
                    : <p className="mt-1 text-xs text-[#d0ded5]">Sign in to view your verified progress.</p>}
            </div>
            <div className="rounded-lg border border-white/10 bg-white/[.05] px-3 py-2.5">
              <p className="font-mono text-[9px] font-semibold uppercase tracking-wide text-[#a8bdb1]">Reward claim status</p>
              {claimStatus.isLoading ? <p role="status" className="mt-1 text-xs text-[#d0ded5]">Checking eligibility…</p>
                : claimStatus.data ? <>
                  <p className="mt-1 text-sm font-bold text-[#f2f4e9]" data-testid="official-campaign-claim-status">
                    {claimStatus.data.eligibleCount > 0
                      ? `${claimStatus.data.eligibleReward} ${claimStatus.data.tokenSymbol} eligible`
                      : claimStatus.data.claimedCount > 0
                        ? `${claimStatus.data.claimedReward} ${claimStatus.data.tokenSymbol} verified`
                        : 'No rewards eligible yet'}
                  </p>
                  <p className="mt-1 text-[10px] leading-4 text-[#a8bdb1]">
                    {claimStatus.data.transactionReady
                      ? 'Claim transaction is ready.'
                      : claimStatus.data.blockReason}
                  </p>
                </> : claimStatus.isError
                  ? <p role="status" className="mt-1 text-xs text-[#d0ded5]">Claim status could not load. Open the campaign to retry.</p>
                  : <p className="mt-1 text-xs text-[#d0ded5]">Sign in to view reward eligibility.</p>}
            </div>
          </div>
          <p className="mt-2 text-[10px] leading-5 text-[#a8bdb1]">Participation does not guarantee a reward.</p>
        </> : <p className="mt-3 max-w-3xl rounded-lg border border-white/10 bg-white/[.05] px-3 py-2.5 text-xs leading-5 text-[#d0ded5]" data-testid="text-official-setup-required"><strong>Admin setup required.</strong> Campaign dates, network, tasks, and rewards will appear here after configuration.</p>}
        {data.announcements.length > 0 && <section className="mt-4 border-t border-[#49615a] pt-3" aria-label="Official campaign announcements" data-testid="official-announcements">
          <div className="mb-2 flex items-center gap-2 font-mono text-[9px] uppercase tracking-[.13em] text-[#c2cf9a]"><Megaphone className="h-3.5 w-3.5" />Announcements</div>
          <div className="space-y-2">{data.announcements.map((announcement) => <article key={announcement.id} className="rounded-lg border border-[#45605a] bg-[#203b39] px-3 py-2" data-testid={`official-announcement-${announcement.id}`}><h4 className="text-xs font-semibold text-[#f0f2e8]">{announcement.title}</h4><p className="mt-1 whitespace-pre-wrap text-[11px] leading-5 text-[#c0cec5]">{announcement.body}</p></article>)}</div>
        </section>}
      </div>
      <div className="flex flex-wrap items-center gap-2 sm:justify-end">
        <span className="rounded-md border border-[#bfdcc9]/25 bg-[#263e39] px-2.5 py-1.5 font-mono text-[10px] font-semibold text-[#d5eadb]">{data.tokenSymbol}</span>
        {entry ? <Link href={`/panel/user/campaign/${entry.campaign.id}`} data-testid="link-official-campaign-detail" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-[#bfdcc9] bg-[#bfdcc9] px-3.5 text-xs font-bold text-[#223e44] transition hover:bg-[#a9cfb7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#dfeae1]">View campaign<ArrowUpRight className="h-4 w-4" /></Link> : <span className="rounded-lg border border-[#49615a] bg-[#203b39] px-3 py-2 text-[11px] font-semibold text-[#bdcbc2]">Configuration pending</span>}
      </div>
    </div>
  </article>;
}

export function CampaignDetail({ entry, now, onClose, isPage = false, embeddedTasksOnly = false }: {
  entry: CampaignEntry;
  now: number;
  onClose: () => void;
  isPage?: boolean;
  embeddedTasksOnly?: boolean;
}) {
  const { campaign, project, status } = entry;
  const totalConfiguredRewards = sumTokenAmounts(campaign.tasks.map((task) => task.rewardAmount));
  const { user } = useUser();
  const dialogRef = useRef<HTMLElement | null>(null);
  const queryClient = useQueryClient();
  const progressQueryKey = [...getGetCampaignTaskProgressQueryKey(campaign.id), user?.id ?? 'signed-out'];
  const claimStatusQueryKey = [...getGetCampaignClaimStatusQueryKey(campaign.id), user?.id ?? 'signed-out'];
  const progress = useGetCampaignTaskProgress(campaign.id, {
    query: { enabled: isPage && Boolean(user?.id) && !campaign.fundingExhausted && status !== 'inactive', queryKey: progressQueryKey },
  });
  const completeTask = useCompleteCampaignTask();
  const [taskFeedback, setTaskFeedback] = useState<{ kind: 'success' | 'error'; text: string; taskId?: string } | null>(null);
  const [copiedError, setCopiedError] = useState(false);
  const [copyErrorFeedback, setCopyErrorFeedback] = useState('');
  const [activeQrTask, setActiveQrTask] = useState<CampaignTaskPublic | null>(null);

  const recordTaskAction = useCallback((taskId: string) => {
    setTaskFeedback(null);
    setCopiedError(false);
    setCopyErrorFeedback('');
    completeTask.mutate({ campaignId: campaign.id, taskId }, {
      onSuccess: async (result) => {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: progressQueryKey }),
          queryClient.invalidateQueries({ queryKey: claimStatusQueryKey }),
        ]);
        setTaskFeedback({
          kind: 'success',
          taskId,
          text: result.newlyRecorded
            ? 'Task action recorded. This click does not complete the task or earn a reward; verification is required.'
            : result.verificationStatus === 'verified'
              ? 'This task already has verified completion.'
              : 'This task action was already recorded. Repeated clicks do not create duplicate records or rewards.',
        });
      },
      onError: (error) => setTaskFeedback({
        kind: 'error',
        taskId,
        text: taskErrorText(error),
      }),
    });
  }, [campaign.id, claimStatusQueryKey, completeTask, progressQueryKey, queryClient]);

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
      <section ref={dialogRef} role={isPage ? undefined : 'dialog'} aria-modal={isPage ? undefined : true} aria-labelledby={embeddedTasksOnly ? undefined : `detail-title-${campaign.id}`} tabIndex={isPage ? undefined : -1} className={`${embeddedTasksOnly ? 'w-full' : isPage ? 'w-full rounded-2xl border border-card-border bg-card' : 'max-h-[94dvh] w-full max-w-3xl overflow-y-auto rounded-t-[1.4rem] border border-card-border bg-card shadow-[0_26px_90px_-34px_rgba(11,48,47,.48)] sm:rounded-[1.4rem]'}`}>
        {!embeddedTasksOnly && <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-border/80 bg-card/95 px-5 py-4 backdrop-blur sm:px-7">
          <div className="flex min-w-0 items-center gap-3">
            <ProjectMark project={project} size="large" />
            <div className="min-w-0"><p className="truncate font-mono text-[10px] uppercase tracking-[.15em] text-primary">{project.name} / {campaign.network}</p><h2 id={`detail-title-${campaign.id}`} className="font-display mt-1 text-xl font-bold sm:text-2xl">{campaign.name}</h2></div>
          </div>
          {isPage ? <Link href="/panel/user" data-testid={`button-back-campaign-${campaign.id}`} className="shrink-0 rounded-lg border border-border px-3 py-2 text-xs font-semibold transition hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Back to campaigns</Link> : <button type="button" aria-label="Close campaign details" onClick={onClose} data-testid={`button-close-campaign-${campaign.id}`} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-border text-muted-foreground transition hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><X className="h-4 w-4" /></button>}
        </div>}
        <div className="space-y-6 px-5 py-5 sm:px-7 sm:py-7">
          {!embeddedTasksOnly && <>
          <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-center">
            <p className="max-w-2xl text-sm leading-6 text-muted-foreground">{campaign.description}</p>
            <div className="rounded-xl border border-border/80 bg-background/70 px-3 py-2.5">
              {status === 'completed'
                ? <span className="inline-flex items-center gap-2 text-xs font-semibold text-muted-foreground"><CheckCircle2 className="h-4 w-4" />Campaign ended</span>
                 : status === 'inactive'
                  ? <span className="text-xs font-semibold text-muted-foreground" data-testid="status-official-campaign-inactive">Official campaign is inactive</span>
                   : <LiveCountdown endsAt={campaign.endsAt} testId={`countdown-campaign-${campaign.id}`} />}
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-border/80 bg-background/60 p-4"><p className="font-mono text-[9px] uppercase tracking-[.14em] text-muted-foreground">Campaign window</p><p className="mt-2 flex items-center gap-2 text-xs font-semibold"><CalendarDays className="h-3.5 w-3.5 text-primary" />{dateTime(campaign.startsAt)}</p><p className="mt-1 pl-[22px] text-xs text-muted-foreground">through {dateTime(campaign.endsAt)}</p></div>
            <div className="rounded-xl border border-border/80 bg-background/60 p-4"><p className="font-mono text-[9px] uppercase tracking-[.14em] text-muted-foreground">Campaign rails</p><div className="mt-2 flex flex-wrap gap-2"><span className="rounded-full bg-secondary px-2.5 py-1 font-mono text-[10px] font-semibold text-secondary-foreground">{campaign.network}</span><span className="rounded-full bg-primary/10 px-2.5 py-1 font-mono text-[10px] font-semibold text-primary">{campaign.tokenSymbol}</span></div><p className="mt-2 text-xs text-muted-foreground">{campaign.gasPayer === 'user' ? <>Claim signed by participant; network gas paid by <span className="font-semibold text-foreground">you</span>.</> : <span className="font-semibold text-amber-800">Legacy owner-sponsored gas setting is unavailable.</span>}</p></div>
          </div>
          </>}
          {isPage && !campaign.fundingExhausted && !embeddedTasksOnly && <WalletManagementPanel initialNetworkName={campaign.network} compact />}
          <section aria-labelledby={`tasks-title-${campaign.id}`}>
            <div className="mb-3 flex items-end justify-between gap-3">
              <div><p className="font-mono text-[11px] uppercase tracking-[.15em] text-primary">Campaign configuration</p><h3 id={`tasks-title-${campaign.id}`} className="font-display mt-1 text-lg font-bold">Complete Your Tasks &amp; Earn Rewards!</h3><p className="mt-1 text-xs leading-5 text-muted-foreground">Follow the instructions, complete each task, and verify your participation to become eligible for the configured rewards.</p></div>
              <span className="shrink-0 font-mono text-xs text-muted-foreground">{campaign.tasks.length} configured</span>
            </div>
            {isPage && !user?.id && <p className="mb-3 rounded-lg border border-border bg-background/60 p-3 text-xs leading-5 text-muted-foreground">Sign in to save task progress and check reward eligibility. <Link href="/sign-in" className="font-semibold text-primary underline-offset-2 hover:underline">Sign in</Link></p>}
            {status === 'inactive' && <p role="status" className="mb-3 rounded-xl border border-border bg-muted/60 px-4 py-3 text-xs leading-5 text-muted-foreground" data-testid="notice-official-campaign-inactive">This campaign is inactive. You can review its configured tasks, but progress and claims are unavailable while it is inactive.</p>}
            {campaign.fundingExhausted && <p role="status" className="mb-3 rounded-xl border border-border bg-muted/60 px-4 py-3 text-xs leading-5 text-muted-foreground" data-testid={`notice-campaign-completed-${campaign.id}`}>Campaign funding is exhausted. New task progress and claims are unavailable.</p>}
            {isPage && progress.data && <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/15 bg-primary/[.035] px-4 py-3" data-testid={`task-reward-summary-${campaign.id}`}>
              <div><p className="text-xs font-semibold">Your verified task rewards</p><p className="mt-1 font-mono text-lg font-bold text-primary">{progress.data.earnedReward} {progress.data.tokenSymbol}</p><p className="mt-1 text-[11px] text-muted-foreground">{totalConfiguredRewards} {campaign.tokenSymbol} total task rewards configured</p><p className="mt-1 text-[11px] text-muted-foreground">Opening a task link or scanning a QR code does not count as completion. Rewards require verified task evidence.</p></div>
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
            {campaign.tasks.length ? <div className="grid gap-3 sm:grid-cols-2">{campaign.tasks.map((task, index) => <TaskCard
              key={task.id}
              task={task}
              index={index}
              campaignId={campaign.id}
              tokenSymbol={campaign.tokenSymbol}
              completedAt={progress.data?.tasks.find((item) => item.taskId === task.id)?.completedAt ?? null}
              actionOpenedAt={progress.data?.tasks.find((item) => item.taskId === task.id)?.actionOpenedAt ?? null}
              showStatus={isPage && Boolean(progress.data)}
              statusFallback={isPage && !user?.id ? 'Sign in to view status' : undefined}
              canRecord={isPage && Boolean(user?.id) && status === 'running'}
              pending={completeTask.isPending}
              onRecord={recordTaskAction}
              onOpenQr={setActiveQrTask}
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
          {isPage && !campaign.fundingExhausted && status !== 'inactive' && <CampaignClaimPanel campaignId={campaign.id} />}
          {isPage && !campaign.fundingExhausted && embeddedTasksOnly && <WalletManagementPanel initialNetworkName={campaign.network} compact />}
          {!embeddedTasksOnly && <>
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
          </>}
        </div>
      </section>
      <TaskQrModal
        open={Boolean(activeQrTask?.url)}
        title={activeQrTask?.name ?? ''}
        url={activeQrTask?.url ?? ''}
        rewardText={activeQrTask ? `${activeQrTask.rewardAmount} ${campaign.tokenSymbol}` : undefined}
        onClose={() => setActiveQrTask(null)}
      />
    </div>
  );
}

function TaskCard({
  task,
  index,
  campaignId,
  tokenSymbol,
  completedAt,
  actionOpenedAt,
  showStatus,
  statusFallback,
  canRecord,
  pending,
  onRecord,
  onOpenQr,
}: {
  task: CampaignTaskPublic;
  index: number;
  campaignId: string;
  tokenSymbol: string;
  completedAt: string | null;
  actionOpenedAt: string | null;
  showStatus: boolean;
  statusFallback?: string;
  canRecord: boolean;
  pending: boolean;
  onRecord: (taskId: string) => void;
  onOpenQr: (task: CampaignTaskPublic) => void;
}) {
  const actionLabels: Record<string, string> = {
    telegram_channel: 'Open Telegram channel',
    telegram_group: 'Open Telegram group',
    x: 'Open X task',
    instagram: 'Open Instagram task',
    facebook: 'Open Facebook task',
    medium: 'Open Medium task',
    youtube: 'Open YouTube task',
    daily_tapping: 'Open daily task',
    discord: 'Open Discord task',
    tiktok: 'Open TikTok task',
    website_visit: 'Visit official website',
    other: 'Open official task',
  };
  return <article className="flex gap-3 rounded-xl border border-border/80 bg-background/65 p-4 transition-colors hover:border-primary/30" data-testid={`task-campaign-${campaignId}-${index}`}>
    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-secondary font-mono text-xs font-bold text-secondary-foreground" aria-label={`Task ${index + 1}`}>{String(index + 1).padStart(2, '0')}</span>
    <div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-start justify-between gap-2">
       <div><h4 className="text-sm font-semibold">{task.name}</h4><p className="mt-0.5 font-mono text-[11px] uppercase tracking-wide text-muted-foreground">{task.type.replaceAll('_', ' ')} · {task.required ? 'Required' : 'Optional'}</p></div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="shrink-0 rounded-md bg-[#e5f2ec] px-2 py-1 font-mono text-xs font-semibold text-[#176b64]">{task.rewardAmount} {tokenSymbol}</span>
          {showStatus ? <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${completedAt ? 'bg-[#e5f2ec] text-[#176b64]' : 'bg-muted text-muted-foreground'}`} data-testid={`status-task-${task.id}`}>{completedAt ? 'Verified complete' : actionOpenedAt ? 'Action opened · not verified' : 'Not started'}</span> : statusFallback && <span className="rounded-full bg-muted px-2.5 py-1 text-[11px] font-semibold text-muted-foreground">{statusFallback}</span>}
        </div>
      </div>
      <p className="mt-2 whitespace-pre-wrap text-xs leading-5 text-muted-foreground">{task.instructions}</p>
      <p className="mt-2 text-xs leading-5 text-muted-foreground">Completion is counted only after server verification. Opening this link or scanning its QR code does not complete the task or grant a reward.</p>
      {task.url
        ? <div className="mt-3 flex flex-wrap items-center gap-2">
            <a href={task.url} target="_blank" rel="noreferrer" onClick={() => { if (canRecord) onRecord(task.id); }} data-testid={`link-task-reference-${campaignId}-${index}`} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-primary-foreground transition-colors hover:bg-primary/90">{actionLabels[task.type] ?? 'Open official task'} <ExternalLink className="h-3.5 w-3.5" /></a>
            <button type="button" onClick={() => onOpenQr(task)} aria-label={`Show QR code for ${task.name}`} title="Scan QR code on another device" data-testid={`button-task-qr-${campaignId}-${index}`} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-xs font-semibold text-foreground transition-colors hover:border-primary/40 hover:bg-primary/[.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><QrCode className="h-4 w-4 text-primary" aria-hidden="true" /><span>QR</span></button>
          </div>
        : canRecord && <button type="button" onClick={() => onRecord(task.id)} disabled={pending} data-testid={`button-complete-task-${task.id}`} className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50">{pending ? 'Saving action…' : `Record ${actionLabels[task.type] ?? 'task action'}`}<CheckCircle2 className="h-3.5 w-3.5" /></button>}
      {completedAt && <p className="mt-1 text-xs text-muted-foreground" data-testid={`text-task-completed-at-${task.id}`}>Recorded {dateTime(completedAt)}</p>}
      {actionOpenedAt && !completedAt && <p className="mt-1 text-xs text-muted-foreground" data-testid={`text-task-action-opened-${task.id}`}>Action opened {dateTime(actionOpenedAt)}. This is not completion evidence.</p>}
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
    <div className={`absolute inset-y-0 left-0 w-[3px] ${status === 'running' ? 'bg-[#176b64]' : status === 'upcoming' ? 'bg-[#d3a83c]' : 'bg-[#a9bbb6]'}`} />
    <div className="p-4 pl-5 sm:p-5 sm:pl-6">
       <div className="flex items-start justify-between gap-3"><div className="flex min-w-0 items-center gap-3"><ProjectMark project={project} /><div className="min-w-0"><p className="truncate font-mono text-[9px] uppercase tracking-[.14em] text-muted-foreground">{project.name}</p><span className="mt-1 inline-flex rounded-full bg-secondary px-2 py-0.5 font-mono text-[9px] font-semibold text-secondary-foreground">{campaign.network}</span></div></div><span className={`shrink-0 rounded-full px-2.5 py-1 font-mono text-[9px] uppercase tracking-wide ${status === 'running' ? 'bg-[#e4f2ec] text-[#176b64]' : status === 'upcoming' ? 'bg-[#dfeae1] text-[#223e44]' : 'bg-muted text-muted-foreground'}`}>{status}</span></div>
      <h3 className="font-display mt-4 line-clamp-2 text-lg font-bold leading-tight">{campaign.name}</h3>
      <p className="mt-2 line-clamp-2 min-h-10 text-xs leading-5 text-muted-foreground">{campaign.description}</p>
       <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-3"><div className="flex flex-wrap gap-2"><span className="inline-flex items-center gap-1 rounded-md bg-background px-2 py-1 font-mono text-[9px] text-muted-foreground"><CalendarDays className="h-3 w-3" />{dateTime(campaign.startsAt).split(',')[0]}</span><span className="rounded-md bg-primary/10 px-2 py-1 font-mono text-[9px] font-semibold text-primary">{campaign.tokenSymbol}</span></div>{status === 'running' || status === 'upcoming' ? <LiveCountdown endsAt={campaign.endsAt} compact testId={`countdown-campaign-${campaign.id}`} /> : status === 'completed' ? <span className="font-mono text-[10px] text-muted-foreground">Ended {dateTime(campaign.endsAt).split(',')[0]}</span> : <span className="font-mono text-[10px] text-muted-foreground">Not currently accepting participation</span>}</div>
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          <Link href={`/panel/user/campaign/${campaign.id}?projectId=${encodeURIComponent(project.id)}`} aria-label={`View details for ${campaign.name}`} data-testid={`button-view-campaign-${campaign.id}`} className="flex min-h-10 items-center justify-between rounded-lg border border-border px-3 text-xs font-semibold transition-colors hover:border-primary/40 hover:bg-primary/[.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><span>View campaign details</span><ArrowUpRight className="h-4 w-4 text-primary" /></Link>
          <Link href={`/project/${project.id}`} aria-label={`View project details for ${project.name}`} data-testid={`link-project-details-${campaign.id}`} className="flex min-h-10 items-center justify-between rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><span>Project details</span><ArrowUpRight className="h-4 w-4" /></Link>
        </div>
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
  const [selectedTab, setSelectedTab] = useState<TabKey>('running');
  const [search, setSearch] = useState('');
  const [network, setNetwork] = useState('all');
  const goBack = useCallback(() => setLocation('/panel/user'), [setLocation]);

  const campaignBoundaries = useMemo(() => {
    const campaigns = (projectsQuery.data?.items ?? []).flatMap((project) => project.campaigns);
    if (officialQuery.data?.campaign) campaigns.push(officialQuery.data.campaign);
    return campaigns
      .flatMap((campaign) => [Date.parse(campaign.startsAt), Date.parse(campaign.endsAt)])
      .filter(Number.isFinite)
      .sort((a, b) => a - b);
  }, [projectsQuery.data, officialQuery.data]);

  useEffect(() => {
    const currentTime = Date.now();
    const nextBoundary = campaignBoundaries.find((timestamp) => timestamp > currentTime);
    if (nextBoundary === undefined) return;
    const timeout = window.setTimeout(() => setNow(Date.now()), Math.min(2_147_483_647, Math.max(0, nextBoundary - currentTime)));
    return () => window.clearTimeout(timeout);
  }, [campaignBoundaries, now]);

  const entries = useMemo(() => (projectsQuery.data?.items ?? [])
    .flatMap((project) => project.campaigns.map((campaign) => ({ project, campaign, status: classify(campaign, now) })))
    .sort((a, b) => a.campaign.displayOrder - b.campaign.displayOrder), [projectsQuery.data, now]);
  const official = officialQuery.data ? officialEntry(officialQuery.data, now) : null;
  const networks = useMemo(() => Array.from(new Set(entries.map(({ campaign }) => campaign.network).filter(Boolean))).sort((a, b) => a.localeCompare(b)), [entries]);
  const counts = useMemo(() => entries.reduce((result, entry) => { result[entry.status] += 1; return result; }, { upcoming: 0, running: 0, inactive: 0, completed: 0 }), [entries]);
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
    {officialQuery.isLoading ? <div role="status" aria-label="Loading official campaign" className="skeleton h-40 rounded-2xl" data-testid="official-campaign-loading" /> :
      officialQuery.isError && !officialQuery.data ? <div role="alert" className="rounded-xl border border-destructive/25 bg-card p-4 text-xs text-destructive" data-testid="official-campaign-error">Official campaign details could not load. <button type="button" onClick={() => officialQuery.refetch()} className="font-semibold underline">Retry</button></div> :
      officialQuery.data && <OfficialCampaignRow data={officialQuery.data} now={now} />}
    <header className="relative overflow-hidden rounded-2xl bg-[#173f45] px-5 py-6 text-[#f3f4e8] sm:px-7 sm:py-7">
      <div className="pointer-events-none absolute -right-6 -top-16 h-56 w-56 rounded-full border border-[#c5ddc9]/15 sm:right-8"><div className="absolute inset-6 rounded-full border border-[#c5ddc9]/15"><div className="absolute inset-6 rounded-full border border-[#c5ddc9]/15" /></div></div>
      <div className="relative flex flex-wrap items-end justify-between gap-4"><div className="max-w-2xl"><p className="font-mono text-[9px] uppercase tracking-[.2em] text-[#bfdcc9]">Approved owner projects / discovery</p><h2 className="font-display mt-2 text-2xl font-bold tracking-tight sm:text-3xl">Explore More Airdrop Projects</h2><p className="mt-2 max-w-xl text-xs leading-5 text-[#d0e1d8] sm:text-sm">Browse approved project campaigns by status. The official Airdrop Launchpad campaign is shown separately above.</p></div><Link href="/discover" data-testid="link-user-view-all-projects" className="inline-flex min-h-10 items-center rounded-lg border border-white/20 bg-white/[.06] px-3.5 text-xs font-bold text-white hover:bg-white/10">View All Projects <ArrowUpRight className="ml-1 h-3.5 w-3.5" /></Link></div>
      <div className="relative mt-5 flex flex-wrap gap-2 text-[10px] text-[#d6e5dd]"><span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[.06] px-3 py-1.5"><ShieldCheck className="h-3.5 w-3.5 text-[#bfdcc9]" />Admin-approved listings</span></div>
    </header>
    {projectsQuery.isLoading ? <div role="status" aria-label="Loading campaigns" className="grid gap-4 sm:grid-cols-2"><div className="skeleton h-56 rounded-2xl" /><div className="skeleton h-56 rounded-2xl" /></div> :
      projectsQuery.isError ? <div role="alert" className="rounded-2xl border border-destructive/25 bg-card p-6"><div className="flex items-start gap-3"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-destructive/10 text-destructive"><AlertTriangle className="h-4 w-4" /></span><div><h3 className="text-sm font-bold">Campaign directory unavailable</h3><p className="mt-1 text-xs leading-5 text-muted-foreground">Approved listings could not be loaded. Try again in a moment.</p><button type="button" onClick={() => projectsQuery.refetch()} data-testid="button-retry-campaigns" className="mt-3 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Retry directory</button></div></div></div> :
      entries.length === 0 ? <div className="rounded-2xl border border-dashed border-border bg-card px-5 py-12 text-center" data-testid="empty-campaign-directory"><span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-secondary text-primary"><Filter className="h-5 w-5" /></span><h3 className="font-display mt-4 text-lg font-bold">No owner campaigns yet</h3><p className="mx-auto mt-1 max-w-sm text-xs leading-5 text-muted-foreground">Approved live owner listings will appear below the official campaign.</p></div> :
      <>
         <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3" role="tablist" aria-label="Campaign status">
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
      <PublishedProjectsSection items={projectsQuery.data?.items} isLoading={projectsQuery.isLoading} isError={projectsQuery.isError} onRetry={() => void projectsQuery.refetch()} testId="user-published-projects" />
  </section>;
}
