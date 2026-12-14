import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearch } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { useUser } from '@/lib/app-auth';
import { ArrowUpRight, Check, Heart, Layers3, Search, SlidersHorizontal } from 'lucide-react';
import { useLocation } from 'wouter';
import {
  getGetDiscoveryConfigQueryKey, getGetPublicProjectDetailQueryKey, getListDiscoveryCampaignsQueryKey, getListPublicProjectsQueryKey,
  getGetOfficialCampaignQueryKey, getGetBlockchainNetworksQueryKey, useGetBlockchainNetworks, useGetDiscoveryConfig, useGetOfficialCampaign, useGetPublicProjectDetail, useListDiscoveryCampaigns, useRecordProjectView,
  useListPublicProjects, useSetProjectLike, useListPublicCommunityVotingCampaigns,
} from '@workspace/api-client-react';
import type { DiscoveryCampaignItem, ListDiscoveryCampaignsParams } from '@workspace/api-client-react';
import { BrandLogo } from '@/components/brand-mark';
import { useToast } from '@/hooks/use-toast';
import { LiveCountdown } from '@/components/live-countdown';
import { PublishedProjectsSection } from '@/components/published-projects';
import { sumTokenAmounts } from '@/lib/token-amount';
import { CampaignDetail, projectCampaignEntry } from '@/components/campaign-dashboard';

const stages = [
  ['upcoming', 'Upcoming Airdrop', 'Opens soon'],
  ['running', 'Running Airdrop', 'Live now'],
  ['inactive', 'Inactive Airdrop', 'Temporarily inactive'],
  ['complete', 'Complete Airdrop', 'Campaign window ended'],
] as const;
const date = (value: string) => new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(value));
const campaignDate = (value: string, timezone: string | null) => {
  try {
    return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: timezone || 'UTC' }).format(new Date(value));
  } catch {
    return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(new Date(value));
  }
};
const campaignTimezoneLabel = (timezone: string | null) => {
  if (!timezone) return 'Timezone not specified · timestamps shown in UTC';
  try {
    new Intl.DateTimeFormat(undefined, { timeZone: timezone });
    return `Times shown in ${timezone}`;
  } catch {
    return 'Saved timezone is invalid · timestamps shown in UTC';
  }
};
const amount = (value: string | null | undefined, symbol: string) => value ? `${value} ${symbol}` : null;

export function BrandHeader() {
  return <header className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-5 py-5 sm:px-8" data-testid="discovery-header">
    <Link href="/" className="rounded-md" data-testid="link-discovery-logo"><BrandLogo /></Link>
    <nav className="flex min-w-0 flex-wrap items-center justify-end gap-2" aria-label="Site navigation">
      <Link href="/discover" className="rounded-lg px-3 py-2 text-xs font-bold text-primary hover:bg-primary/5" data-testid="link-nav-discover">Discover</Link>
      <Link href="/community-voting" className="rounded-lg px-3 py-2 text-xs font-bold text-primary hover:bg-primary/5" data-testid="link-nav-community-voting">Community E-Voting</Link>
      <Link href="/calendar" className="rounded-lg px-3 py-2 text-xs font-bold text-primary hover:bg-primary/5" data-testid="link-nav-calendar">Airdrop Calendar</Link>
      <Link href="/community" className="rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary" data-testid="link-community-activity">Community activity</Link>
      <Link href="/login?panel=project_desk" className="hidden rounded-lg bg-primary px-3.5 py-2.5 text-xs font-bold text-primary-foreground sm:inline-flex" data-testid="link-owner-desk">Project Desk</Link>
    </nav>
  </header>;
}

function CampaignTile({ item }: { item: DiscoveryCampaignItem }) {
  const queryClient = useQueryClient();
  const { user } = useUser();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const like = useSetProjectLike();
  const project = item.project;
  const campaign = item.campaign;
  const reward = amount(campaign.totalRewardPerParticipant, campaign.tokenSymbol);
  return <article className="group relative flex min-h-[245px] flex-col overflow-hidden rounded-2xl border border-card-border bg-card p-4 transition duration-200 hover:-translate-y-1 hover:border-primary/35 hover:shadow-[0_16px_35px_-26px_rgba(22,79,70,.45)] sm:p-5" data-testid={`card-discovery-campaign-${campaign.id}`}>
    <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-primary/75 via-primary/20 to-transparent" />
    <div className="flex items-start justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <div className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-xl border border-border bg-secondary font-display text-lg font-bold text-primary" data-testid={`project-mark-${project.id}`}>
          {project.logoPath ? <img src={`${import.meta.env.BASE_URL.replace(/\/$/, '')}/api/projects/${project.id}/assets/logo`} alt={`${project.name} logo`} loading="lazy" decoding="async" className="h-full w-full object-cover" /> : project.name.slice(0, 1).toUpperCase()}
        </div>
         <div className="min-w-0"><p className="truncate text-[10px] font-semibold uppercase tracking-[.13em] text-muted-foreground" data-testid={`text-project-company-${project.id}`}>{project.companyName || project.name}</p>{project.companyName && <p className="mt-0.5 truncate text-xs font-semibold" data-testid={`text-project-name-${project.id}`}>{project.name}</p>}<p className="mt-1 truncate font-mono text-[10px] text-muted-foreground">{project.tokenName} · {project.tokenSymbol} · {campaign.network}{campaign.airdropType ? ` · ${campaign.airdropType === 'testnet' ? 'Testnet' : 'Mainnet'}` : ''}</p></div>
      </div>
       <div className="flex shrink-0 items-center gap-1.5">
         <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground" aria-label={`${project.likeCount} likes`}><Heart className="h-3.5 w-3.5" />{project.likeCount}</span>
         <button type="button" onClick={() => {
           if (!user) {
             setLocation('/login');
             return;
           }
           if (user.primaryEmailAddress?.verification.status !== 'verified') {
             toast({ title: 'Verify your email first', description: 'A verified account is required to save a project.' });
             return;
           }
           like.mutate({ projectId: project.id, data: { liked: !project.likedByViewer } }, {
             onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: getListDiscoveryCampaignsQueryKey() }); },
             onError: (error) => toast({ title: 'Could not update saved project', description: error instanceof Error ? error.message : 'Try again after signing in.' }),
           });
         }} disabled={like.isPending} aria-label={project.likedByViewer ? 'Remove project from saved' : 'Save project'} className={`grid h-9 w-9 shrink-0 place-items-center rounded-full border transition hover:border-primary/40 ${project.likedByViewer ? 'border-primary/25 bg-primary/10 text-primary' : 'border-border text-muted-foreground'}`} data-testid={`button-like-project-${project.id}`}><Heart className={`h-4 w-4 ${project.likedByViewer ? 'fill-current' : ''}`} /></button>
       </div>
    </div>
     <div className="mt-5 flex flex-wrap gap-1.5">
       {project.category && <span className="rounded-full border border-border px-2.5 py-1 font-mono text-[9px] text-muted-foreground" data-testid={`badge-category-${project.id}`}>{project.category}</span>}
      <span className="rounded-full bg-secondary px-2.5 py-1 font-mono text-[9px] uppercase text-secondary-foreground" data-testid={`status-discovery-${campaign.id}`}>{campaign.discoveryStatus}</span>
      {campaign.adminLabels.map((label) => <span key={label} className="rounded-full border border-border px-2.5 py-1 font-mono text-[9px] text-muted-foreground" data-testid={`label-${campaign.id}-${label}`}>{label}</span>)}
    </div>
     <h3 className="font-display mt-3 text-lg font-bold leading-tight" data-testid={`text-campaign-title-${campaign.id}`}><Link href={`/project/${project.id}`} className="hover:text-primary">{campaign.name}</Link></h3>
    <p className="mt-2 line-clamp-2 text-xs leading-5 text-muted-foreground">{campaign.description}</p>
     <div className="mt-auto space-y-2 pt-4">
        <div className="rounded-lg bg-background/75 px-3 py-2"><p className="font-mono text-[8px] uppercase tracking-wide text-muted-foreground">Potential rewards per participant</p><p className="mt-1 truncate font-mono text-xs font-bold text-primary">{reward ?? 'Not specified'}</p></div>
        {['upcoming', 'running'].includes(campaign.discoveryStatus)
          ? <LiveCountdown endsAt={campaign.endsAt} compact testId={`countdown-discovery-${campaign.id}`} />
          : <p className="rounded-lg bg-background/75 px-3 py-2 text-[10px] font-semibold capitalize text-muted-foreground">{campaign.discoveryStatus}</p>}
    </div>
     <div className="mt-2 grid grid-cols-3 gap-1.5 text-center">
       {[['Participants', item.metrics.participants], ['Tasks done', item.metrics.taskCompletions], ['Claims', item.metrics.successfulClaims]].map(([label, value]) => <div key={String(label)} className="rounded-lg border border-border/70 px-2 py-1.5" data-testid={`metric-${String(label).toLowerCase().replaceAll(' ', '-')}-${campaign.id}`}><p className="font-mono text-[8px] uppercase text-muted-foreground">{label}</p><p className="mt-0.5 text-[10px] font-semibold">{new Intl.NumberFormat().format(Number(value))}</p></div>)}
     </div>
     {campaign.availableRewards !== null && <p className="mt-2 rounded-lg bg-primary/5 px-3 py-2 font-mono text-[9px] text-primary" data-testid={`text-available-rewards-${campaign.id}`}>Available rewards: {campaign.availableRewards} {campaign.tokenSymbol}</p>}
    <div className="mt-3 flex items-center justify-between gap-2 border-t border-border/70 pt-3">
      {campaign.claimAvailability === 'available' ? <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold text-primary" data-testid={`claim-availability-${campaign.id}`}><Check className="h-3.5 w-3.5" />Claim available</span> : <span className="text-[10px] text-muted-foreground">{campaign.claimAvailability === 'not_available' ? 'Claim unavailable' : campaign.claimAvailability === 'contract_not_configured' ? 'Claim setup incomplete' : campaign.claimAvailability === 'network_integration_required' ? 'Network integration required' : 'Claim status not provided'}</span>}
      <Link href={`/project/${project.id}`} className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-2 text-[10px] font-bold text-primary-foreground transition hover:bg-primary/90" data-testid={`link-project-detail-${project.id}`}>Project details <ArrowUpRight className="h-3.5 w-3.5" /></Link>
    </div>
  </article>;
}

function CampaignGrid({ items, loading, error, retry, empty }: { items: DiscoveryCampaignItem[]; loading?: boolean; error?: boolean; retry?: () => void; empty: string }) {
  if (loading) return <div role="status" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" data-testid="status-discovery-loading">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-[245px] rounded-2xl" />)}</div>;
  if (error) return <div role="alert" className="rounded-xl border border-destructive/25 bg-card p-5 text-sm text-destructive" data-testid="alert-discovery-load">Campaign discovery could not load. <button type="button" className="ml-2 underline" onClick={retry} data-testid="button-retry-discovery">Retry</button></div>;
  if (!items.length) return <div className="rounded-2xl border border-dashed border-border bg-card/70 px-5 py-9 text-center" data-testid="empty-discovery-results"><Layers3 className="mx-auto h-6 w-6 text-primary/70" /><p className="mt-3 text-sm font-semibold">Nothing in this view yet</p><p className="mt-1 text-xs text-muted-foreground">{empty}</p></div>;
  return <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{items.map((item) => <CampaignTile item={item} key={item.campaign.id} />)}</div>;
}

export function HomeDiscovery() {
  const discoveryRef = useRef<HTMLDivElement | null>(null);
  const [inView, setInView] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const element = discoveryRef.current;
    if (!element || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { rootMargin: '180px 0px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const config = useGetDiscoveryConfig({ query: { enabled: inView, staleTime: 300_000, queryKey: getGetDiscoveryConfigQueryKey() } });
  const official = useGetOfficialCampaign({ query: { enabled: inView, staleTime: 60_000, refetchInterval: inView ? 60_000 : false, queryKey: getGetOfficialCampaignQueryKey() } });
  const publishedProjects = useListPublicProjects({ query: { enabled: inView, staleTime: 60_000, refetchInterval: inView ? 60_000 : false, queryKey: getListPublicProjectsQueryKey() } });
  const officialCampaign = official.data?.campaign;
  return <div ref={discoveryRef} className="space-y-7" data-testid="home-discovery">
    <section id="official-campaign-home" className="relative overflow-hidden rounded-2xl border border-primary/20 bg-[#edf4ed] p-5 sm:p-7" data-testid="official-campaign-home">
      <div className="absolute -right-10 -top-14 h-52 w-52 rounded-full border border-primary/15"><div className="absolute inset-8 rounded-full border border-primary/15" /></div>
      <p className="font-mono text-[9px] uppercase tracking-[.18em] text-primary">Airdrop Launchpad / official campaign</p>
      <div className="relative mt-3 flex flex-wrap items-end justify-between gap-4">
         <div><h2 className="font-display text-2xl font-bold">{official.data?.name ?? 'The launch campaign'}</h2><p className="mt-2 max-w-xl text-xs leading-5 text-muted-foreground">{official.data?.campaign?.description ?? 'The official Airdrop Launchpad campaign is kept ahead of owner listings.'}</p>
            {officialCampaign && <>
              <div className="mt-3 flex flex-wrap gap-2 text-[10px]"><span className="rounded-full bg-card px-2.5 py-1 font-mono">{officialCampaign.network}</span><span className="rounded-full bg-card px-2.5 py-1 font-mono">{officialCampaign.tokenSymbol}</span></div>
              <LiveCountdown endsAt={officialCampaign.endsAt} className="mt-3 max-w-sm" testId="countdown-official-discovery" />
              <div className="mt-4 flex flex-wrap gap-2 text-xs" data-testid="official-campaign-summary">
                <span className="rounded-lg border border-primary/15 bg-white/70 px-3 py-2"><strong>{officialCampaign.tasks.length}</strong> configured tasks</span>
                <span className="rounded-lg border border-primary/15 bg-white/70 px-3 py-2"><strong>{sumTokenAmounts(officialCampaign.tasks.map((task) => task.rewardAmount))}</strong> {officialCampaign.tokenSymbol} task rewards</span>
              </div>
              <details className="mt-4 rounded-xl border border-primary/15 bg-white/55 p-3" data-testid="official-campaign-public-details">
                <summary className="cursor-pointer text-xs font-bold text-primary">View official campaign tasks and requirements</summary>
                <div className="mt-3 space-y-3">
                  <ul className="space-y-2">
                    {officialCampaign.tasks.map((task) => <li key={task.id} className="rounded-lg border border-primary/10 bg-white/70 p-3" data-testid={`official-public-task-${task.id}`}>
                      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">{task.name}</h3><span className="rounded-full bg-secondary px-2.5 py-1 font-mono text-[10px] font-semibold">{task.rewardAmount} {officialCampaign.tokenSymbol}</span></div>
                      <p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-muted-foreground">{task.instructions}</p>
                      <p className="mt-1 text-[10px] font-semibold text-primary">{task.required ? 'Required task' : 'Optional task'}</p>
                    </li>)}
                  </ul>
                  {officialCampaign.referralRewardDetails && <p className="rounded-lg bg-secondary/70 p-3 text-xs leading-5"><strong>Referral rewards:</strong> {officialCampaign.referralRewardDetails}</p>}
                  {officialCampaign.tokenDistributionDetails && <p className="rounded-lg bg-secondary/70 p-3 text-xs leading-5"><strong>Distribution details:</strong> {officialCampaign.tokenDistributionDetails}</p>}
                </div>
              </details>
           </>}
          {official.isError && <p role="alert" className="mt-2 text-[10px] text-amber-900" data-testid="alert-official-campaign">Official campaign status could not load. <button type="button" onClick={() => void official.refetch()} className="underline" data-testid="button-retry-official">Retry</button></p>}
        </div>
         {officialCampaign && <Link href={`/panel/user/campaign/${officialCampaign.id}?official=1`} className="rounded-lg border border-primary/20 bg-card px-3.5 py-2.5 text-xs font-semibold text-primary" data-testid="link-official-campaign-details">Open participation dashboard <ArrowUpRight className="ml-1 inline h-3.5 w-3.5" /></Link>}
      </div>
    </section>
    <section>
      <div className="mb-4 flex items-end justify-between gap-3"><div><p className="font-mono text-[11px] font-semibold uppercase tracking-[.12em] text-primary">Published by project owners</p><h2 className="font-display mt-1 text-2xl font-bold">Explore More Airdrop Projects</h2></div><Link href="/discover" className="text-xs font-bold text-primary hover:underline" data-testid="link-view-all-discover">View All</Link></div>
      {!inView && !config.data ? <div role="status" className="rounded-xl border border-dashed border-border bg-card/50 px-4 py-5 text-xs text-muted-foreground" data-testid="status-home-discovery-deferred">Campaign lists load as you browse to this section.</div>
        : config.isLoading ? <div role="status" className="grid gap-4 sm:grid-cols-2"><div className="skeleton h-52 rounded-2xl" /><div className="skeleton h-52 rounded-2xl" /></div>
        : config.isError || !config.data ? <div role="alert" className="rounded-xl border border-destructive/25 bg-card p-5 text-xs text-destructive">Discovery sections could not load. <button type="button" onClick={() => void config.refetch()} className="underline" data-testid="button-retry-home-discovery">Retry</button></div>
          : <div className="space-y-7">{config.data.sections.filter((section) => section.enabled).map((section) => <HomeDiscoverySection key={section.key} section={section} />)}</div>}
    </section>
    <PublishedProjectsSection items={publishedProjects.data?.items} isLoading={publishedProjects.isLoading} isError={publishedProjects.isError} onRetry={() => void publishedProjects.refetch()} testId="home-published-projects" />
  </div>;
}

type HomeDiscoverySectionConfig = {
  key: NonNullable<ListDiscoveryCampaignsParams['section']>;
  title: string;
  enabled: boolean;
  displayOrder: number;
  projectLimit: number;
  sort: NonNullable<ListDiscoveryCampaignsParams['sort']>;
};

function HomeDiscoverySection({ section }: { section: HomeDiscoverySectionConfig }) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const [inView, setInView] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const element = sectionRef.current;
    if (!element || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { rootMargin: '180px 0px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const params: ListDiscoveryCampaignsParams = {
    section: section.key,
    page: 1,
    pageSize: section.projectLimit,
  };
  const query = useListDiscoveryCampaigns(params, {
    query: { queryKey: getListDiscoveryCampaignsQueryKey(params), enabled: inView, staleTime: 60_000, refetchInterval: inView ? 30_000 : false },
  });
  const items = query.data?.items ?? [];
  return <section ref={sectionRef} data-testid={`home-discovery-section-${section.key}`}>
    <div className="mb-3 flex items-end justify-between gap-3">
      <div><h3 className="font-display text-lg font-bold">{section.title}</h3><p className="mt-1 text-[10px] text-muted-foreground">{query.data?.total ?? '—'} campaigns</p></div>
      <Link href="/discover" className="text-[10px] font-bold text-primary hover:underline">View all</Link>
    </div>
      {!inView && !query.data ? <div className="rounded-xl border border-dashed border-border bg-card/50 px-4 py-5 text-xs text-muted-foreground" data-testid={`status-home-discovery-deferred-${section.key}`}>Campaign listings load as you browse to this section.</div>
        : <CampaignGrid items={items} loading={query.isLoading} error={query.isError} retry={() => void query.refetch()} empty="No published campaigns currently match this section." />}
  </section>;
}

export function DiscoveryPage() {
  const searchString = useSearch();
  const config = useGetDiscoveryConfig({ query: { queryKey: getGetDiscoveryConfigQueryKey() } });
  const networkList = useGetBlockchainNetworks({ query: { queryKey: getGetBlockchainNetworksQueryKey() } });
  const [search, setSearch] = useState('');
  const [network, setNetwork] = useState('');
  const [kind, setKind] = useState('');
  const [category, setCategory] = useState('');
  const [company, setCompany] = useState('');
  const [projectName, setProjectName] = useState('');
  const [token, setToken] = useState('');
  const [verified, setVerified] = useState(false);
  const [featured, setFeatured] = useState(false);
  const [claimLive, setClaimLive] = useState(false);
  const [activeTasks, setActiveTasks] = useState(false);
  const [tokenRewards, setTokenRewards] = useState(false);
  const [availableRewards, setAvailableRewards] = useState(false);
  const [minimumReward, setMinimumReward] = useState('');
  const [maximumReward, setMaximumReward] = useState('');
  const [startPreset, setStartPreset] = useState('');
  const [endPreset, setEndPreset] = useState('');
  const [startFrom, setStartFrom] = useState('');
  const [startTo, setStartTo] = useState('');
  const [endFrom, setEndFrom] = useState('');
  const [endTo, setEndTo] = useState('');
  const [sort, setSort] = useState<ListDiscoveryCampaignsParams['sort']>(() => {
    const requested = new URLSearchParams(window.location.search).get('sort');
    const options = ['automatic', 'latest', 'recently_updated', 'participants', 'completions', 'popular', 'most_liked', 'highest_rewards', 'lowest_rewards', 'hot', 'trending', 'featured'];
    return options.includes(requested ?? '') ? requested as ListDiscoveryCampaignsParams['sort'] : 'automatic';
  });
  const [status, setStatus] = useState<ListDiscoveryCampaignsParams['status']>(() => {
    const requested = new URLSearchParams(window.location.search).get('status');
    return ['upcoming', 'running', 'inactive', 'complete'].includes(requested ?? '') ? requested as ListDiscoveryCampaignsParams['status'] : undefined;
  });
  const [page, setPage] = useState(1);
  useEffect(() => {
    const params = new URLSearchParams(searchString);
    const requestedStatus = params.get('status');
    const requestedSort = params.get('sort');
    const options = ['automatic', 'latest', 'recently_updated', 'participants', 'completions', 'popular', 'most_liked', 'highest_rewards', 'lowest_rewards', 'hot', 'trending', 'featured'];
    setStatus(['upcoming', 'running', 'inactive', 'complete'].includes(requestedStatus ?? '') ? requestedStatus as ListDiscoveryCampaignsParams['status'] : undefined);
    if (options.includes(requestedSort ?? '')) setSort(requestedSort as ListDiscoveryCampaignsParams['sort']);
  }, [searchString]);
  useEffect(() => {
    setPage(1);
  }, [search, network, kind, category, company, projectName, token, verified, featured, claimLive, activeTasks, tokenRewards, availableRewards, minimumReward, maximumReward, startPreset, endPreset, startFrom, startTo, endFrom, endTo, sort, status]);
  const params = useMemo<ListDiscoveryCampaignsParams>(() => ({
    q: search.trim() || undefined,
    networks: network ? [network] : undefined,
    airdropTypes: kind ? [kind as 'testnet' | 'mainnet'] : undefined,
    categories: category ? [category] : undefined,
    company: company.trim() || undefined,
    projectName: projectName.trim() || undefined,
    token: token.trim() || undefined,
    status,
    verified: verified || undefined,
    featured: featured || undefined,
    claimLive: claimLive || undefined,
    activeTasks: activeTasks || undefined,
    tokenRewards: tokenRewards || undefined,
    availableRewards: availableRewards || undefined,
    minimumReward: minimumReward || undefined,
    maximumReward: maximumReward || undefined,
    startPreset: startPreset ? startPreset as ListDiscoveryCampaignsParams['startPreset'] : undefined,
    endPreset: endPreset ? endPreset as ListDiscoveryCampaignsParams['endPreset'] : undefined,
    startFrom: startFrom ? new Date(startFrom).toISOString() : undefined,
    startTo: startTo ? new Date(startTo).toISOString() : undefined,
    endFrom: endFrom ? new Date(endFrom).toISOString() : undefined,
    endTo: endTo ? new Date(endTo).toISOString() : undefined,
    page,
    pageSize: 12,
    sort,
  }), [search, network, kind, category, company, projectName, token, status, verified, featured, claimLive, activeTasks, tokenRewards, availableRewards, minimumReward, maximumReward, startPreset, endPreset, startFrom, startTo, endFrom, endTo, page, sort]);
  const query = useListDiscoveryCampaigns(params, { query: { queryKey: getListDiscoveryCampaignsQueryKey(params), refetchInterval: 30000 } });
  const publishedProjects = useListPublicProjects({ query: { queryKey: getListPublicProjectsQueryKey(), staleTime: 60_000, refetchInterval: 60_000 } });
  const campaigns = query.data?.items ?? [];
  const networkOptions = networkList.data?.items ?? [];
  const totalPages = Math.max(1, Math.ceil((query.data?.total ?? 0) / 12));
  const resetFilters = () => {
    setSearch(''); setNetwork(''); setKind(''); setCategory(''); setCompany(''); setProjectName(''); setToken('');
    setVerified(false); setFeatured(false); setClaimLive(false); setActiveTasks(false); setTokenRewards(false); setAvailableRewards(false);
    setMinimumReward(''); setMaximumReward(''); setStartPreset(''); setEndPreset(''); setStatus(undefined);
    setStartFrom(''); setStartTo(''); setEndFrom(''); setEndTo(''); setSort('automatic');
  };
  return <div className="min-h-[100dvh] bg-background">
    <BrandHeader />
    <main className="mx-auto max-w-7xl px-5 pb-16 sm:px-8">
      <header className="relative mb-7 overflow-hidden rounded-[1.5rem] bg-[#173f45] px-5 py-8 text-[#f3f4e8] sm:px-9 sm:py-11" data-testid="discover-intro">
        <div className="pointer-events-none absolute -right-4 -top-20 h-64 w-64 rounded-full border border-white/10"><div className="absolute inset-8 rounded-full border border-white/10"><div className="absolute inset-8 rounded-full border border-white/10" /></div></div>
        <p className="font-mono text-[9px] uppercase tracking-[.2em] text-[#b5d7c8]">Airdrop discovery / approved data</p>
        <h1 className="font-display mt-3 max-w-2xl text-3xl font-bold leading-tight sm:text-5xl">A clearer view of what’s live.</h1>
        <p className="mt-3 max-w-xl text-xs leading-6 text-[#d1e1d9] sm:text-sm">Search published campaigns, compare their configured rewards and check the network and campaign window before you take part.</p>
      </header>
      <section className="mb-7 rounded-2xl border border-border bg-card p-4 sm:p-5" aria-label="Campaign filters" data-testid="discovery-filters">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <label className="relative block"><span className="sr-only">Search campaigns</span><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Project, campaign, token or network" className="h-10 w-full rounded-lg border border-input bg-background pl-9 pr-3 text-xs outline-none focus:ring-2 focus:ring-ring" data-testid="input-discovery-search" /></label>
          <label><span className="sr-only">Network</span><select value={network} onChange={(e) => setNetwork(e.target.value)} className="h-10 w-full rounded-lg border border-input bg-background px-3 text-xs" data-testid="select-discovery-network"><option value="">All networks</option>{networkOptions.map((value) => <option key={value.id} value={value.id}>{value.name}</option>)}</select></label>
          <label><span className="sr-only">Network type</span><select value={kind} onChange={(e) => setKind(e.target.value)} className="h-10 w-full rounded-lg border border-input bg-background px-3 text-xs" data-testid="select-discovery-type"><option value="">Testnet + Mainnet</option><option value="testnet">Testnet</option><option value="mainnet">Mainnet</option></select></label>
          <label><span className="sr-only">Category</span><select value={category} onChange={(e) => setCategory(e.target.value)} className="h-10 w-full rounded-lg border border-input bg-background px-3 text-xs" data-testid="select-discovery-category"><option value="">All categories</option>{(config.data?.categories ?? []).map((value) => <option key={value}>{value}</option>)}</select></label>
          <label><span className="sr-only">Company</span><input value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Company" className="h-10 w-full rounded-lg border border-input bg-background px-3 text-xs" data-testid="input-discovery-company" /></label>
          <label><span className="sr-only">Project name</span><input value={projectName} onChange={(e) => setProjectName(e.target.value)} placeholder="Project name" className="h-10 w-full rounded-lg border border-input bg-background px-3 text-xs" data-testid="input-discovery-project" /></label>
          <label><span className="sr-only">Token name or symbol</span><input value={token} onChange={(e) => setToken(e.target.value)} placeholder="Token name or symbol" className="h-10 w-full rounded-lg border border-input bg-background px-3 text-xs" data-testid="input-discovery-token" /></label>
          <label><span className="sr-only">Sort campaigns</span><select value={sort} onChange={(e) => setSort(e.target.value as ListDiscoveryCampaignsParams['sort'])} className="h-10 w-full rounded-lg border border-input bg-background px-3 text-xs" data-testid="select-discovery-sort"><option value="automatic">Admin's current order</option><option value="latest">Recently listed</option><option value="recently_updated">Recently updated</option><option value="participants">Most participants</option><option value="completions">Most task completions</option><option value="popular">Most popular</option><option value="most_liked">Most liked</option><option value="highest_rewards">Highest rewards</option><option value="lowest_rewards">Lowest rewards</option><option value="hot">Recent activity</option><option value="trending">Trending</option><option value="featured">Featured first</option></select></label>
        </div>
        <details className="mt-4 rounded-xl border border-border/70 bg-background/50 p-3">
          <summary className="cursor-pointer text-xs font-bold">More filters</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[['Verified project', verified, setVerified], ['Featured project', featured, setFeatured], ['Claim-ready campaign', claimLive, setClaimLive], ['Active tasks', activeTasks, setActiveTasks], ['Has token rewards', tokenRewards, setTokenRewards], ['Rewards available', availableRewards, setAvailableRewards]].map(([label, checked, setter]) => <label key={String(label)} className="flex items-center gap-2 text-[11px]"><input type="checkbox" checked={Boolean(checked)} onChange={(event) => (setter as (value: boolean) => void)(event.target.checked)} className="accent-primary" />{String(label)}</label>)}
            <label className="text-[10px] text-muted-foreground">Minimum reward<input inputMode="decimal" value={minimumReward} onChange={(event) => setMinimumReward(event.target.value)} className="mt-1 h-9 w-full rounded-lg border border-input bg-background px-3 text-xs text-foreground" data-testid="input-discovery-minimum-reward" /></label>
            <label className="text-[10px] text-muted-foreground">Maximum reward<input inputMode="decimal" value={maximumReward} onChange={(event) => setMaximumReward(event.target.value)} className="mt-1 h-9 w-full rounded-lg border border-input bg-background px-3 text-xs text-foreground" data-testid="input-discovery-maximum-reward" /></label>
            <label className="text-[10px] text-muted-foreground">Start window<select value={startPreset} onChange={(event) => setStartPreset(event.target.value)} className="mt-1 h-9 w-full rounded-lg border border-input bg-background px-3 text-xs text-foreground" data-testid="select-discovery-start-preset"><option value="">Any start date</option><option value="starting_soon">Starting soon</option><option value="just_started">Just started</option><option value="recently_started">Started this week</option></select></label>
            <label className="text-[10px] text-muted-foreground">End window<select value={endPreset} onChange={(event) => setEndPreset(event.target.value)} className="mt-1 h-9 w-full rounded-lg border border-input bg-background px-3 text-xs text-foreground" data-testid="select-discovery-end-preset"><option value="">Any end date</option><option value="ending_soon">Ending in 24 hours</option><option value="near_to_close">Ending in 3 days</option><option value="ending_today">Ending today</option></select></label>
            <label className="text-[10px] text-muted-foreground">Starts from<input type="datetime-local" value={startFrom} onChange={(event) => setStartFrom(event.target.value)} className="mt-1 h-9 w-full rounded-lg border border-input bg-background px-2 text-xs text-foreground" data-testid="input-discovery-start-from" /></label>
            <label className="text-[10px] text-muted-foreground">Starts before<input type="datetime-local" value={startTo} onChange={(event) => setStartTo(event.target.value)} className="mt-1 h-9 w-full rounded-lg border border-input bg-background px-2 text-xs text-foreground" data-testid="input-discovery-start-to" /></label>
            <label className="text-[10px] text-muted-foreground">Ends from<input type="datetime-local" value={endFrom} onChange={(event) => setEndFrom(event.target.value)} className="mt-1 h-9 w-full rounded-lg border border-input bg-background px-2 text-xs text-foreground" data-testid="input-discovery-end-from" /></label>
            <label className="text-[10px] text-muted-foreground">Ends before<input type="datetime-local" value={endTo} onChange={(event) => setEndTo(event.target.value)} className="mt-1 h-9 w-full rounded-lg border border-input bg-background px-2 text-xs text-foreground" data-testid="input-discovery-end-to" /></label>
          </div>
          <button type="button" onClick={resetFilters} className="mt-3 text-[10px] font-bold text-primary underline" data-testid="button-reset-discovery-filters">Clear all filters</button>
        </details>
        {networkList.isError && <div role="alert" className="mt-3 text-[11px] text-amber-900" data-testid="notice-discovery-networks-unavailable">Network options could not load. <button type="button" onClick={() => void networkList.refetch()} className="underline">Retry</button></div>}
        {config.isError && <div role="alert" className="mt-3 text-[11px] text-amber-900" data-testid="notice-discovery-config-unavailable">Discovery settings are unavailable. Campaign data can still be searched. <button type="button" onClick={() => void config.refetch()} className="underline" data-testid="button-retry-discovery-config">Retry settings</button></div>}
      </section>
      <div className="mb-5 flex items-center gap-2 text-[10px] text-muted-foreground"><SlidersHorizontal className="h-3.5 w-3.5" /><span data-testid="text-discovery-result-count">{query.data ? `${query.data.total} campaign${query.data.total === 1 ? '' : 's'} found` : 'Campaign count unavailable'}</span></div>
      {query.isError ? <CampaignGrid items={[]} error retry={() => void query.refetch()} empty="" /> : <div className="space-y-9">
        {stages.map(([key, title, note]) => {
          const items = campaigns.filter(({ campaign }) => campaign.discoveryStatus === key);
          return <section key={key} aria-labelledby={`heading-section-${key}`} data-testid={`section-discovery-${key}`}>
            <header className="mb-4 flex items-end justify-between border-b border-border/80 pb-3"><div><h2 id={`heading-section-${key}`} className="font-display text-xl font-bold">{title}</h2><p className="mt-1 text-[10px] text-muted-foreground">{note}</p></div><span className="rounded-full bg-secondary px-2.5 py-1 font-mono text-[10px]" data-testid={`count-discovery-${key}`}>{items.length}</span></header>
            <CampaignGrid items={items} loading={query.isLoading} empty="No published campaigns match this section and your current filters." />
          </section>;
        })}
      </div>}
      {query.data && query.data.total > 0 && <nav className="mt-8 flex items-center justify-center gap-3" aria-label="Campaign result pages" data-testid="pagination-discovery">
        <button type="button" onClick={() => setPage((current) => Math.max(1, current - 1))} disabled={page <= 1 || query.isFetching} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold disabled:opacity-40" data-testid="button-discovery-previous">Previous</button>
        <span className="text-xs text-muted-foreground" data-testid="text-discovery-pagination">Page {page} of {totalPages}</span>
        <button type="button" onClick={() => setPage((current) => Math.min(totalPages, current + 1))} disabled={page >= totalPages || query.isFetching} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold disabled:opacity-40" data-testid="button-discovery-next">Next</button>
      </nav>}
      <PublishedProjectsSection items={publishedProjects.data?.items} isLoading={publishedProjects.isLoading} isError={publishedProjects.isError} onRetry={() => void publishedProjects.refetch()} testId="discovery-published-projects" />
    </main>
  </div>;
}

export function PublicProjectPage() {
  const { projectId = '' } = useParams<{ projectId: string }>();
  const { user } = useUser();
  const query = useGetPublicProjectDetail(projectId, { query: { enabled: Boolean(projectId), queryKey: getGetPublicProjectDetailQueryKey(projectId), staleTime: 60_000 } });
  const votingCampaigns = useListPublicCommunityVotingCampaigns({ query: { staleTime: 30_000 } });
  const detail = query.data;
  const view = useRecordProjectView();
  const recordViewRef = useRef(view.mutate);
  recordViewRef.current = view.mutate;
  const project = detail?.project;
  useEffect(() => {
    if (!project || !projectId || user?.primaryEmailAddress?.verification.status !== 'verified') return;
    try {
      const key = `airdrop-launchpad-view:${projectId}`;
      if (window.sessionStorage.getItem(key)) return;
      window.sessionStorage.setItem(key, '1');
      recordViewRef.current({ projectId });
    } catch { /* View tracking is optional. */ }
  }, [project, projectId, user]);
  return <div className="min-h-[100dvh] bg-background"><BrandHeader /><main className="mx-auto max-w-6xl px-5 pb-16 sm:px-8">
    <div className="mb-4"><Link href="/discover" className="inline-flex items-center gap-2 text-xs font-semibold text-primary" data-testid="link-project-back">← Back to discovery</Link></div>
    {query.isLoading ? <div role="status" className="space-y-4" data-testid="status-project-detail-loading"><div className="skeleton h-64 rounded-2xl" /><div className="skeleton h-40 rounded-2xl" /></div>
      : query.isError || !project || !detail ? <section role="alert" className="rounded-2xl border border-border bg-card p-7 text-center" data-testid="alert-project-detail"><h1 className="font-display text-xl font-bold">Project detail unavailable</h1><p className="mt-2 text-sm text-muted-foreground">This listing may be unpublished, or the detail service could not load it.</p><button type="button" onClick={() => void query.refetch()} className="mt-4 rounded-lg bg-primary px-4 py-2 text-xs font-bold text-primary-foreground" data-testid="button-retry-project-detail">Retry</button><Link href="/discover" className="ml-3 text-xs font-semibold text-primary" data-testid="link-back-discover">Back to discovery</Link></section>
      : <>
        <section className="overflow-hidden rounded-2xl border border-card-border bg-card" data-testid={`project-detail-${project.id}`}>
          <header className="relative min-h-44 overflow-hidden bg-[#173f45] sm:min-h-60">
            {project.bannerPath && <img src={`${import.meta.env.BASE_URL.replace(/\/$/, '')}/api/projects/${project.id}/assets/banner`} alt={`${project.name} banner`} fetchPriority="high" decoding="async" className="absolute inset-0 h-full w-full object-cover opacity-65" />}
            <div className="absolute inset-0 bg-gradient-to-t from-[#173f45] via-[#173f45]/60 to-transparent" />
            <div className="relative flex h-full min-h-44 items-end gap-4 px-5 py-6 text-white sm:min-h-60 sm:px-8">
              <div className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-2xl border border-white/25 bg-white/10 font-display text-2xl font-bold">{project.logoPath ? <img src={`${import.meta.env.BASE_URL.replace(/\/$/, '')}/api/projects/${project.id}/assets/logo`} alt={`${project.name} logo`} loading="lazy" decoding="async" className="h-full w-full object-cover" /> : project.name.slice(0, 1)}</div>
              <div className="min-w-0"><div className="mb-2 flex flex-wrap gap-1.5"><span className="rounded-full bg-white/15 px-2.5 py-1 font-mono text-[9px] capitalize" data-testid="badge-project-public-status">{project.projectStatus}</span></div><h1 className="font-display text-2xl font-bold sm:text-4xl" data-testid="heading-project-name">{project.name}</h1><p className="mt-1 text-xs text-white/75">{project.companyName || 'Project information'}{project.category ? ` · ${project.category}` : ''}</p></div>
            </div>
          </header>
          <div className="space-y-7 p-5 sm:p-8">
            {project.projectStatus === 'inactive' && project.inactiveReason && <p className="rounded-xl border border-amber-300/50 bg-amber-50 px-4 py-3 text-sm text-amber-950" data-testid="text-project-inactive-reason">{project.inactiveReason}</p>}
            <section className="rounded-2xl border border-primary/20 bg-[#edf4ed] p-5 sm:p-7" data-testid="section-project-tasks">
              <p className="font-mono text-[11px] uppercase tracking-[.18em] text-primary">Campaign actions · verified progress</p>
              <h2 className="font-display mt-2 text-2xl font-bold sm:text-3xl">COMPLETE YOUR TASKS &amp; GET REWARDS!</h2>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">Follow the instructions, complete each task, and verify your participation to become eligible for the configured rewards.</p>
              {!detail.campaigns.length ? <p className="mt-5 rounded-xl border border-dashed border-primary/25 bg-card/70 p-5 text-sm text-muted-foreground" data-testid="empty-project-campaigns">No public campaign details are currently available.</p>
                : <div className="mt-5 space-y-5">{detail.campaigns.map(({ project: campaignProject, campaign, metrics }) => {
                  const entry = projectCampaignEntry(campaignProject, campaign, Date.now());
                  return <article key={campaign.id} className="overflow-hidden rounded-2xl border border-border bg-card" data-testid={`detail-campaign-${campaign.id}`}>
                    <div className="border-b border-border bg-background/70 p-4 sm:p-5">
                      <div className="flex flex-wrap items-start justify-between gap-3"><div><div className="flex flex-wrap gap-1.5"><span className="rounded-full bg-secondary px-2.5 py-1 font-mono text-[11px] uppercase">{campaign.discoveryStatus}</span>{campaign.airdropType && <span className="rounded-full bg-primary/10 px-2.5 py-1 font-mono text-[11px] uppercase text-primary">{campaign.airdropType}</span>}{campaign.adminLabels.map((label) => <span key={label} className="rounded-full border border-border px-2.5 py-1 font-mono text-[11px]">{label}</span>)}</div><h3 className="font-display mt-2 text-lg font-bold">{campaign.name}</h3></div><span className="rounded-lg bg-primary/10 px-3 py-2 font-mono text-sm font-bold text-primary">{campaign.tokenSymbol}</span></div>
                      <p className="mt-2 text-xs leading-5 text-muted-foreground">{campaign.description}</p>
                      <div className="mt-3 grid gap-2 sm:grid-cols-3"><div className="rounded-lg bg-card p-3"><p className="text-xs text-muted-foreground">Network</p><p className="mt-1 text-sm font-semibold">{campaign.network}{campaign.airdropType ? ` · ${campaign.airdropType}` : ''}</p></div><div className="rounded-lg bg-card p-3"><p className="text-xs text-muted-foreground">Campaign window</p><p className="mt-1 text-sm font-semibold">{campaignDate(campaign.startsAt, campaign.timezone)} – {campaignDate(campaign.endsAt, campaign.timezone)}</p><p className="mt-1 text-xs text-muted-foreground">{campaignTimezoneLabel(campaign.timezone)}</p>{['upcoming', 'running'].includes(campaign.discoveryStatus) && <LiveCountdown endsAt={campaign.endsAt} compact className="mt-2" testId={`countdown-project-detail-${campaign.id}`} />}</div><div className="rounded-lg bg-card p-3"><p className="text-xs text-muted-foreground">Potential task rewards</p><p className="mt-1 font-mono text-sm font-semibold text-primary">{sumTokenAmounts(campaign.tasks.map((task) => task.rewardAmount))} {campaign.tokenSymbol}</p>{project.tokenSymbol === campaign.tokenSymbol && <p className="mt-1 text-xs text-muted-foreground">{project.tokenName}</p>}</div></div>
                      {(campaign.campaignInstructions || campaign.eligibilityConditions || campaign.participationLimit !== null) && <dl className="mt-3 grid gap-3 sm:grid-cols-2">
                        {campaign.campaignInstructions && <div className="rounded-lg border border-border/70 bg-card p-3"><dt className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Campaign instructions</dt><dd className="mt-1 whitespace-pre-wrap text-xs leading-5">{campaign.campaignInstructions}</dd></div>}
                        {campaign.eligibilityConditions && <div className="rounded-lg border border-border/70 bg-card p-3"><dt className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Eligibility</dt><dd className="mt-1 whitespace-pre-wrap text-xs leading-5">{campaign.eligibilityConditions}</dd></div>}
                        {campaign.participationLimit !== null && <div className="rounded-lg border border-border/70 bg-card p-3"><dt className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Participation limit</dt><dd className="mt-1 text-xs leading-5">{campaign.participationLimit.toLocaleString()} participants</dd></div>}
                      </dl>}
                    </div>
                    <div className="p-3 sm:p-5"><CampaignDetail entry={entry} now={Date.now()} onClose={() => undefined} isPage embeddedTasksOnly /></div>
                    <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-background/60 px-4 py-3 text-[10px] text-muted-foreground"><span>{new Intl.NumberFormat().format(Number(metrics.participants))} participants · {new Intl.NumberFormat().format(Number(metrics.taskCompletions))} task completions · {new Intl.NumberFormat().format(Number(metrics.successfulClaims))} verified claims</span><Link href={`/panel/user/campaign/${campaign.id}?projectId=${encodeURIComponent(project.id)}`} className="inline-flex items-center gap-1 font-bold text-primary hover:underline" data-testid={`link-campaign-participation-${campaign.id}`}>Open participation dashboard <ArrowUpRight className="h-3.5 w-3.5" /></Link></footer>
                  </article>;
                })}</div>}
            </section>
             {votingCampaigns.isError ? <p role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950" data-testid="notice-project-voting-unavailable">Community E-Voting details could not be loaded right now.</p>
               : votingCampaigns.data?.items.filter((campaign) => campaign.projectId === project.id).map((campaign) => <section key={campaign.id} className="rounded-2xl border border-[#c5d9c8] bg-[#edf4ed] p-5 sm:p-6" data-testid={`section-project-community-voting-${campaign.id}`}>
                 <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-mono text-[10px] uppercase tracking-[.15em] text-primary">Separate Community E-Voting reward</p><h2 className="font-display mt-1 text-xl font-bold">Community ballot</h2><p className="mt-1 text-xs leading-5 text-muted-foreground">Owner allocation: {campaign.rewardAllocation} {campaign.projectTokenSymbol} · {campaign.rewardPerVote} per confirmed vote · up to {campaign.maxRewardedVotes.toLocaleString()} votes.</p><p className="mt-1 text-xs text-muted-foreground">{campaign.finalResult ? `Final result: ${campaign.finalResult}` : campaign.isVotingOpen ? `Voting ends ${new Date(campaign.endsAt).toLocaleString()}` : `Ballot ${campaign.status}`}</p></div><Link href={`/community-voting/${campaign.id}`} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-3.5 text-xs font-bold text-primary-foreground" data-testid={`link-project-community-voting-${campaign.id}`}>View ballot <ArrowUpRight className="h-4 w-4" /></Link></div>
               </section>)}
            <div className="grid gap-6 lg:grid-cols-[1fr_260px]">
              <section>
                <h2 className="font-display text-lg font-bold">About the project</h2><p className="mt-3 whitespace-pre-wrap text-sm leading-7 text-muted-foreground" data-testid="text-project-description">{project.description}</p>
                {project.companyProfile && <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-muted-foreground">{project.companyProfile}</p>}
                {project.aboutProject && <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-muted-foreground">{project.aboutProject}</p>}
                <dl className="mt-5 grid gap-3 sm:grid-cols-2">{[
                  ['Project type', project.projectType], ['Launch information', project.projectLaunchInfo],
                  ['Vision', project.projectVision], ['Mission', project.projectMission],
                  ['Problem being solved', project.problemBeingSolved], ['Project solution', project.projectSolution],
                  ['Main features', project.mainFeatures], ['Product utility', project.productUtility],
                  ['Ecosystem', project.ecosystemInformation], ['Development stage', project.developmentStage],
                  ['Target audience', project.targetAudience],
                ].filter((item): item is [string, string] => Boolean(item[1])).map(([title, value]) => <div key={title} className="rounded-xl border border-border/70 bg-background/50 p-4"><dt className="font-mono text-[9px] uppercase tracking-wide text-muted-foreground">{title}</dt><dd className="mt-2 whitespace-pre-wrap text-xs leading-5">{value}</dd></div>)}</dl>
                <div className="mt-6 grid gap-3 sm:grid-cols-2"><div className="rounded-xl border border-border p-4"><p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Token</p><div className="mt-2 flex items-center gap-3">{project.tokenLogoPath && <img src={`${import.meta.env.BASE_URL.replace(/\/$/, '')}/api/projects/${project.id}/assets/token-logo`} alt={`${project.tokenName} token logo`} loading="lazy" decoding="async" className="h-10 w-10 rounded-full border border-border object-cover" />}<p className="text-sm font-bold">{project.tokenName} <span className="font-mono text-primary">{project.tokenSymbol}</span></p></div><p className="mt-1 break-all font-mono text-[10px] text-muted-foreground">{project.tokenDeployed ? project.tokenContractAddress || 'Not provided' : 'Not deployed'}</p><p className="mt-3 text-xs leading-5 text-muted-foreground">{project.tokenDetails}</p>{project.tokenTotalSupply && <p className="mt-3 text-xs"><strong>Total supply:</strong> {project.tokenTotalSupply}</p>}{project.tokenUtility && <p className="mt-2 whitespace-pre-wrap text-xs leading-5"><strong>Utility:</strong> {project.tokenUtility}</p>}{project.tokenDistribution && <p className="mt-2 whitespace-pre-wrap text-xs leading-5"><strong>Distribution:</strong> {project.tokenDistribution}</p>}{project.tokenLaunchInfo && <p className="mt-2 whitespace-pre-wrap text-xs leading-5"><strong>Launch:</strong> {project.tokenLaunchInfo}</p>}</div><div className="rounded-xl border border-border p-4"><p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Project network and contract</p><p className="mt-2 text-sm font-bold">{project.network}</p><p className="mt-3 text-xs leading-5 text-muted-foreground">{project.smartContractDetails}</p></div></div>
                {project.projectImages.length > 0 && <section className="mt-6"><h2 className="font-display text-lg font-bold">Project gallery</h2><div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">{project.projectImages.map((image, index) => <img key={`${image}-${index}`} src={`${import.meta.env.BASE_URL.replace(/\/$/, '')}/api/projects/${project.id}/gallery/${index}`} alt={`${project.name} gallery ${index + 1}`} loading="lazy" decoding="async" className="aspect-[4/3] w-full rounded-xl border border-border object-cover" data-testid={`img-project-gallery-${index}`} />)}</div></section>}
              </section>
              <aside className="space-y-3">
                <div className="rounded-xl border border-border bg-background/60 p-4"><h2 className="font-display text-base font-bold">Project links</h2><a href={project.website} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-2 text-xs font-semibold text-primary" data-testid="link-project-website"><ArrowUpRight className="h-4 w-4" />Official website</a>{project.companyWebsite && <a href={project.companyWebsite} target="_blank" rel="noreferrer" className="mt-2 flex items-center gap-2 text-xs font-semibold text-primary"><ArrowUpRight className="h-4 w-4" />Company website</a>}{project.documentationUrl && <a href={project.documentationUrl} target="_blank" rel="noreferrer" className="mt-2 flex items-center gap-2 text-xs font-semibold text-primary" data-testid="link-project-docs"><ArrowUpRight className="h-4 w-4" />Documentation</a>}{project.socialLinks.map((link, i) => <a key={`${link.url}-${i}`} href={link.url} target="_blank" rel="noreferrer" className="mt-2 flex items-center gap-2 text-xs text-muted-foreground hover:text-primary" data-testid={`link-project-social-${i}`}><ArrowUpRight className="h-3.5 w-3.5" />{link.label}</a>)}</div>
                {!!project.projectDocuments?.length && <div className="rounded-xl border border-border bg-background/60 p-4" data-testid="section-project-documents"><h2 className="font-display text-base font-bold">Project documents</h2><div className="mt-3 space-y-2">{project.projectDocuments.map((document, index) => <a key={document.id} href={`${import.meta.env.BASE_URL.replace(/\/$/, '')}/api/projects/${project.id}/documents/${index}`} target="_blank" rel="noreferrer" className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-card px-3 py-2.5 text-xs font-semibold text-primary hover:border-primary/40" data-testid={`link-project-document-${index}`}><span className="truncate">{document.fileName}</span><ArrowUpRight className="h-4 w-4 shrink-0" /></a>)}</div></div>}
                <div className="rounded-xl border border-border bg-background/60 p-4"><p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Project metrics</p><div className="mt-3 space-y-3 text-xs"><p className="flex justify-between"><span>Unique verified visitors</span><b>{detail.metrics.uniqueVisitors}</b></p><p className="flex justify-between"><span>Likes</span><b>{detail.metrics.likes}</b></p><p className="flex justify-between"><span>Task completions</span><b>{detail.metrics.taskCompletions}</b></p></div><p className="mt-3 text-[9px] text-muted-foreground">Verified account views · {date(detail.metrics.generatedAt)}</p></div>
              </aside>
            </div>
          </div>
        </section>
      </>}
  </main></div>;
}
