import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, Check, Heart, Layers3, Search, ShieldCheck, SlidersHorizontal } from 'lucide-react';
import {
  getGetDiscoveryConfigQueryKey, getGetPublicProjectDetailQueryKey, getListDiscoveryCampaignsQueryKey,
  getGetOfficialCampaignQueryKey, useGetDiscoveryConfig, useGetOfficialCampaign, useGetPublicProjectDetail, useListDiscoveryCampaigns, useRecordProjectView,
  useSetProjectLike,
} from '@workspace/api-client-react';
import type { DiscoveryCampaignItem, ListDiscoveryCampaignsParams } from '@workspace/api-client-react';
import { BrandLogo } from '@/components/brand-mark';

const stages = [
  ['upcoming', 'Upcoming Airdrop', 'Opens soon'],
  ['running', 'Running Airdrop', 'Live now'],
  ['inactive', 'Inactive Airdrop', 'Temporarily inactive'],
  ['complete', 'Complete Airdrop', 'Campaign window ended'],
] as const;
const date = (value: string) => new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(value));
const amount = (value: string | null | undefined, symbol: string) => value ? `${value} ${symbol}` : null;

function BrandHeader() {
  return <header className="mx-auto flex max-w-7xl items-center justify-between px-5 py-5 sm:px-8" data-testid="discovery-header">
    <Link href="/" className="rounded-md" data-testid="link-discovery-logo"><BrandLogo /></Link>
    <nav className="flex items-center gap-2" aria-label="Site navigation">
      <Link href="/discover" className="rounded-lg px-3 py-2 text-xs font-bold text-primary hover:bg-primary/5" data-testid="link-nav-discover">Discover</Link>
      <Link href="/community" className="rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary" data-testid="link-community-activity">Community activity</Link>
      <Link href="/login?panel=project_desk" className="hidden rounded-lg bg-primary px-3.5 py-2.5 text-xs font-bold text-primary-foreground sm:inline-flex" data-testid="link-owner-desk">Project Desk</Link>
    </nav>
  </header>;
}

function CampaignTile({ item }: { item: DiscoveryCampaignItem }) {
  const queryClient = useQueryClient();
  const like = useSetProjectLike();
  const project = item.project;
  const campaign = item.campaign;
  const reward = amount(campaign.totalRewardPerParticipant, campaign.tokenSymbol);
  return <article className="group relative flex min-h-[245px] flex-col overflow-hidden rounded-2xl border border-card-border bg-card p-4 transition duration-200 hover:-translate-y-1 hover:border-primary/35 hover:shadow-[0_16px_35px_-26px_rgba(22,79,70,.45)] sm:p-5" data-testid={`card-discovery-campaign-${campaign.id}`}>
    <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-primary/75 via-primary/20 to-transparent" />
    <div className="flex items-start justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <div className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-xl border border-border bg-secondary font-display text-lg font-bold text-primary" data-testid={`project-mark-${project.id}`}>
          {project.logoPath ? <img src={`${import.meta.env.BASE_URL.replace(/\/$/, '')}/api/projects/${project.id}/assets/logo`} alt={`${project.name} logo`} className="h-full w-full object-cover" /> : project.name.slice(0, 1).toUpperCase()}
        </div>
        <div className="min-w-0"><p className="truncate text-[10px] font-semibold uppercase tracking-[.13em] text-muted-foreground" data-testid={`text-project-name-${project.id}`}>{project.companyName || project.name}</p><p className="mt-1 truncate font-mono text-[10px] text-muted-foreground">{campaign.network}{campaign.airdropType ? ` · ${campaign.airdropType === 'testnet' ? 'Testnet' : 'Mainnet'}` : ''}</p></div>
      </div>
      <button type="button" onClick={() => like.mutate({ projectId: project.id, data: { liked: !project.likedByViewer } }, { onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: getListDiscoveryCampaignsQueryKey() }); } })} disabled={like.isPending} aria-label={project.likedByViewer ? 'Remove project from saved' : 'Save project'} className={`grid h-9 w-9 shrink-0 place-items-center rounded-full border transition hover:border-primary/40 ${project.likedByViewer ? 'border-primary/25 bg-primary/10 text-primary' : 'border-border text-muted-foreground'}`} data-testid={`button-like-project-${project.id}`}><Heart className={`h-4 w-4 ${project.likedByViewer ? 'fill-current' : ''}`} /></button>
    </div>
    <div className="mt-5 flex flex-wrap gap-1.5">
      <span className="rounded-full bg-secondary px-2.5 py-1 font-mono text-[9px] uppercase text-secondary-foreground" data-testid={`status-discovery-${campaign.id}`}>{campaign.discoveryStatus}</span>
      {project.isVerified && <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 font-mono text-[9px] text-primary" data-testid={`badge-verified-${project.id}`}><ShieldCheck className="h-3 w-3" />Verified</span>}
      {campaign.adminLabels.map((label) => <span key={label} className="rounded-full border border-border px-2.5 py-1 font-mono text-[9px] text-muted-foreground" data-testid={`label-${campaign.id}-${label}`}>{label}</span>)}
    </div>
    <h3 className="font-display mt-3 text-lg font-bold leading-tight" data-testid={`text-campaign-title-${campaign.id}`}>{campaign.name}</h3>
    <p className="mt-2 line-clamp-2 text-xs leading-5 text-muted-foreground">{campaign.description}</p>
    <div className="mt-auto grid grid-cols-2 gap-2 pt-4">
      <div className="rounded-lg bg-background/75 px-3 py-2"><p className="font-mono text-[8px] uppercase tracking-wide text-muted-foreground">Participant reward</p><p className="mt-1 truncate font-mono text-xs font-bold text-primary">{reward ?? 'Not specified'}</p></div>
      <div className="rounded-lg bg-background/75 px-3 py-2"><p className="font-mono text-[8px] uppercase tracking-wide text-muted-foreground">Campaign dates</p><p className="mt-1 truncate text-[10px] font-semibold">{date(campaign.startsAt)} – {date(campaign.endsAt)}</p></div>
    </div>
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
  const query = useListDiscoveryCampaigns({ page: 1, pageSize: 6, sort: 'automatic' }, { query: { queryKey: getListDiscoveryCampaignsQueryKey({ page: 1, pageSize: 6, sort: 'automatic' }) } });
  const official = useGetOfficialCampaign({ query: { queryKey: getGetOfficialCampaignQueryKey() } });
  const featured = query.data?.items ?? [];
  return <div className="space-y-7" data-testid="home-discovery">
    <section className="relative overflow-hidden rounded-2xl border border-primary/20 bg-[#edf4ed] p-5 sm:p-7" data-testid="official-campaign-home">
      <div className="absolute -right-10 -top-14 h-52 w-52 rounded-full border border-primary/15"><div className="absolute inset-8 rounded-full border border-primary/15" /></div>
      <p className="font-mono text-[9px] uppercase tracking-[.18em] text-primary">Airdrop Launchpad / official campaign</p>
      <div className="relative mt-3 flex flex-wrap items-end justify-between gap-4">
        <div><h2 className="font-display text-2xl font-bold">{official.data?.name ?? 'The launch campaign'}</h2><p className="mt-2 max-w-xl text-xs leading-5 text-muted-foreground">{official.data?.campaign?.description ?? 'The official Airdrop Launchpad campaign is kept ahead of owner listings.'}</p>
          {official.data?.campaign && <div className="mt-3 flex flex-wrap gap-2 text-[10px]"><span className="rounded-full bg-card px-2.5 py-1 font-mono">{official.data.campaign.network}</span><span className="rounded-full bg-card px-2.5 py-1 font-mono">{official.data.campaign.tokenSymbol}</span><span className="rounded-full bg-card px-2.5 py-1 font-mono">{date(official.data.campaign.startsAt)} – {date(official.data.campaign.endsAt)}</span></div>}
          {official.isError && <p role="alert" className="mt-2 text-[10px] text-amber-900" data-testid="alert-official-campaign">Official campaign status could not load. <button type="button" onClick={() => void official.refetch()} className="underline" data-testid="button-retry-official">Retry</button></p>}
        </div>
        {official.data?.campaign && <Link href={`/panel/user/campaign/${official.data.campaign.id}`} className="rounded-lg border border-primary/20 bg-card px-3.5 py-2.5 text-xs font-semibold text-primary" data-testid="link-official-campaign-details">Official campaign details <ArrowUpRight className="ml-1 inline h-3.5 w-3.5" /></Link>}
      </div>
    </section>
    <section>
      <div className="mb-4 flex items-end justify-between gap-3"><div><p className="font-mono text-[9px] uppercase tracking-[.16em] text-primary">Published by project owners</p><h2 className="font-display mt-1 text-2xl font-bold">Campaigns to explore</h2></div><Link href="/discover" className="text-xs font-bold text-primary hover:underline" data-testid="link-view-all-discover">Browse all</Link></div>
      <CampaignGrid items={featured} loading={query.isLoading} error={query.isError} retry={() => void query.refetch()} empty="Approved campaigns will appear here when discovery is configured." />
    </section>
  </div>;
}

export function DiscoveryPage() {
  const config = useGetDiscoveryConfig({ query: { queryKey: getGetDiscoveryConfigQueryKey() } });
  const [search, setSearch] = useState('');
  const [network, setNetwork] = useState('');
  const [kind, setKind] = useState('');
  const [category, setCategory] = useState('');
  const params = useMemo<ListDiscoveryCampaignsParams>(() => ({ q: search.trim() || undefined, networks: network ? [network] : undefined, airdropTypes: kind ? [kind as 'testnet' | 'mainnet'] : undefined, categories: category ? [category] : undefined, page: 1, pageSize: 50, sort: 'automatic' }), [search, network, kind, category]);
  const query = useListDiscoveryCampaigns(params, { query: { queryKey: getListDiscoveryCampaignsQueryKey(params) } });
  const campaigns = query.data?.items ?? [];
  const networks = [...new Set(campaigns.map(({ campaign }) => campaign.network).filter(Boolean))];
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
        <div className="grid gap-3 md:grid-cols-[minmax(220px,1fr)_repeat(3,minmax(140px,.45fr))]">
          <label className="relative block"><span className="sr-only">Search campaigns</span><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Project, campaign, token or network" className="h-10 w-full rounded-lg border border-input bg-background pl-9 pr-3 text-xs outline-none focus:ring-2 focus:ring-ring" data-testid="input-discovery-search" /></label>
          <label><span className="sr-only">Network</span><select value={network} onChange={(e) => setNetwork(e.target.value)} className="h-10 w-full rounded-lg border border-input bg-background px-3 text-xs" data-testid="select-discovery-network"><option value="">All networks</option>{networks.map((value) => <option key={value}>{value}</option>)}</select></label>
          <label><span className="sr-only">Network type</span><select value={kind} onChange={(e) => setKind(e.target.value)} className="h-10 w-full rounded-lg border border-input bg-background px-3 text-xs" data-testid="select-discovery-type"><option value="">Testnet + Mainnet</option><option value="testnet">Testnet</option><option value="mainnet">Mainnet</option></select></label>
          <label><span className="sr-only">Category</span><select value={category} onChange={(e) => setCategory(e.target.value)} className="h-10 w-full rounded-lg border border-input bg-background px-3 text-xs" data-testid="select-discovery-category"><option value="">All categories</option>{(config.data?.categories ?? []).map((value) => <option key={value}>{value}</option>)}</select></label>
        </div>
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
      {query.data && query.data.total > query.data.items.length && <p className="mt-8 text-center text-xs text-muted-foreground" data-testid="notice-discovery-page-limit">Showing {query.data.items.length} of {query.data.total}. Refine your search to narrow the results.</p>}
    </main>
  </div>;
}

export function PublicProjectPage() {
  const { projectId = '' } = useParams<{ projectId: string }>();
  const query = useGetPublicProjectDetail(projectId, { query: { enabled: Boolean(projectId), queryKey: getGetPublicProjectDetailQueryKey(projectId) } });
  const view = useRecordProjectView();
  const recordViewRef = useRef(view.mutate);
  recordViewRef.current = view.mutate;
  const project = query.data?.project;
  useEffect(() => {
    if (!project || !projectId) return;
    try {
      const key = `airdrop-launchpad-view:${projectId}`;
      if (window.sessionStorage.getItem(key)) return;
      window.sessionStorage.setItem(key, '1');
      recordViewRef.current({ projectId });
    } catch { /* View tracking is optional. */ }
  }, [project, projectId]);
  return <div className="min-h-[100dvh] bg-background"><BrandHeader /><main className="mx-auto max-w-6xl px-5 pb-16 sm:px-8">
    {query.isLoading ? <div role="status" className="space-y-4" data-testid="status-project-detail-loading"><div className="skeleton h-64 rounded-2xl" /><div className="skeleton h-40 rounded-2xl" /></div>
      : query.isError || !project ? <section role="alert" className="rounded-2xl border border-border bg-card p-7 text-center" data-testid="alert-project-detail"><h1 className="font-display text-xl font-bold">Project detail unavailable</h1><p className="mt-2 text-sm text-muted-foreground">This listing may be unpublished, or the detail service could not load it.</p><button type="button" onClick={() => void query.refetch()} className="mt-4 rounded-lg bg-primary px-4 py-2 text-xs font-bold text-primary-foreground" data-testid="button-retry-project-detail">Retry</button><Link href="/discover" className="ml-3 text-xs font-semibold text-primary" data-testid="link-back-discover">Back to discovery</Link></section>
      : <>
        <Link href="/discover" className="mb-4 inline-flex items-center gap-2 text-xs font-semibold text-primary" data-testid="link-project-back">← Back to discovery</Link>
        <section className="overflow-hidden rounded-2xl border border-card-border bg-card" data-testid={`project-detail-${project.id}`}>
          <div className="relative min-h-44 overflow-hidden bg-[#173f45] sm:min-h-60">
            {project.bannerPath && <img src={`${import.meta.env.BASE_URL.replace(/\/$/, '')}/api/projects/${project.id}/assets/banner`} alt={`${project.name} banner`} className="absolute inset-0 h-full w-full object-cover opacity-65" />}
            <div className="absolute inset-0 bg-gradient-to-t from-[#173f45] via-[#173f45]/60 to-transparent" />
            <div className="relative flex h-full min-h-44 items-end gap-4 px-5 py-6 text-white sm:min-h-60 sm:px-8">
              <div className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-2xl border border-white/25 bg-white/10 font-display text-2xl font-bold">{project.logoPath ? <img src={`${import.meta.env.BASE_URL.replace(/\/$/, '')}/api/projects/${project.id}/assets/logo`} alt={`${project.name} logo`} className="h-full w-full object-cover" /> : project.name.slice(0, 1)}</div>
              <div className="min-w-0"><div className="mb-2 flex flex-wrap gap-1.5">{project.isVerified && <span className="rounded-full bg-white/15 px-2.5 py-1 font-mono text-[9px]">Verified project</span>}{project.isFeatured && <span className="rounded-full bg-white/15 px-2.5 py-1 font-mono text-[9px]">Featured</span>}{project.adminLabels.map((label) => <span key={label} className="rounded-full bg-white/15 px-2.5 py-1 font-mono text-[9px]">{label}</span>)}</div><h1 className="font-display text-2xl font-bold sm:text-4xl" data-testid="heading-project-name">{project.name}</h1><p className="mt-1 text-xs text-white/75">{project.companyName || 'Project information'}{project.category ? ` · ${project.category}` : ''}</p></div>
            </div>
          </div>
          <div className="grid gap-6 p-5 sm:p-8 lg:grid-cols-[1fr_260px]">
            <div><h2 className="font-display text-lg font-bold">About the project</h2><p className="mt-3 whitespace-pre-wrap text-sm leading-7 text-muted-foreground" data-testid="text-project-description">{project.description}</p>
              <div className="mt-6 grid gap-3 sm:grid-cols-2"><div className="rounded-xl border border-border p-4"><p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Token</p><p className="mt-2 text-sm font-bold">{project.tokenName} <span className="font-mono text-primary">{project.tokenSymbol}</span></p><p className="mt-1 break-all font-mono text-[10px] text-muted-foreground">{project.tokenContractAddress}</p></div><div className="rounded-xl border border-border p-4"><p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Project network</p><p className="mt-2 text-sm font-bold">{project.network}</p></div></div>
              {project.projectImages.length > 0 && <section className="mt-6"><h2 className="font-display text-lg font-bold">Project gallery</h2><div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">{project.projectImages.map((image, index) => <img key={`${image}-${index}`} src={image.startsWith('http') ? image : `${import.meta.env.BASE_URL.replace(/\/$/, '')}/api/storage${image}`} alt={`${project.name} gallery ${index + 1}`} className="aspect-[4/3] w-full rounded-xl border border-border object-cover" data-testid={`img-project-gallery-${index}`} />)}</div></section>}
              <section className="mt-7"><div className="mb-3 flex items-end justify-between"><div><p className="font-mono text-[9px] uppercase tracking-wider text-primary">Approved campaign configuration</p><h2 className="font-display mt-1 text-xl font-bold">Campaigns</h2></div><span className="text-[10px] text-muted-foreground">{query.data.campaigns.length} published</span></div>
                {!query.data.campaigns.length ? <p className="rounded-xl border border-dashed border-border p-5 text-sm text-muted-foreground">No public campaign details are currently available.</p> : <div className="space-y-4">{query.data.campaigns.map(({ campaign, metrics }) => <article key={campaign.id} className="rounded-2xl border border-border bg-background/60 p-4 sm:p-5" data-testid={`detail-campaign-${campaign.id}`}>
                  <div className="flex flex-wrap items-start justify-between gap-3"><div><div className="flex flex-wrap gap-1.5"><span className="rounded-full bg-secondary px-2.5 py-1 font-mono text-[9px] uppercase">{campaign.discoveryStatus}</span>{campaign.airdropType && <span className="rounded-full bg-primary/10 px-2.5 py-1 font-mono text-[9px] uppercase text-primary">{campaign.airdropType}</span>}{campaign.adminLabels.map((label) => <span key={label} className="rounded-full border border-border px-2.5 py-1 font-mono text-[9px]">{label}</span>)}</div><h3 className="font-display mt-2 text-lg font-bold">{campaign.name}</h3></div><span className="rounded-lg bg-primary/10 px-3 py-2 font-mono text-xs font-bold text-primary">{campaign.tokenSymbol}</span></div>
                  <p className="mt-2 text-xs leading-5 text-muted-foreground">{campaign.description}</p>
                  <div className="mt-4 grid gap-2 sm:grid-cols-3"><div className="rounded-lg bg-card p-3"><p className="text-[9px] text-muted-foreground">Network</p><p className="mt-1 text-xs font-semibold">{campaign.network}{campaign.airdropType ? ` · ${campaign.airdropType}` : ''}</p></div><div className="rounded-lg bg-card p-3"><p className="text-[9px] text-muted-foreground">Starts</p><p className="mt-1 text-xs font-semibold">{date(campaign.startsAt)}</p></div><div className="rounded-lg bg-card p-3"><p className="text-[9px] text-muted-foreground">Ends</p><p className="mt-1 text-xs font-semibold">{date(campaign.endsAt)}</p></div></div>
                  <div className="mt-3 flex flex-wrap gap-2">{campaign.claimAvailability === 'available' && <span className="rounded-full bg-primary/10 px-2.5 py-1.5 text-[10px] font-semibold text-primary" data-testid={`claim-live-${campaign.id}`}>Claim availability: available</span>}{campaign.fundingExhausted && <span className="rounded-full bg-muted px-2.5 py-1.5 text-[10px] font-semibold text-muted-foreground" data-testid={`funding-exhausted-${campaign.id}`}>Campaign funding exhausted</span>}{campaign.availableRewards !== null && <span className="rounded-full bg-muted px-2.5 py-1.5 font-mono text-[10px]" data-testid={`available-rewards-${campaign.id}`}>Available rewards: {campaign.availableRewards} {campaign.tokenSymbol}</span>}</div>
                  <div className="mt-5"><h4 className="text-xs font-bold">Tasks and rewards</h4>{campaign.tasks.length ? <div className="mt-2 grid gap-2 sm:grid-cols-2">{campaign.tasks.map((task) => <div key={task.id} className="rounded-lg border border-border/70 bg-card p-3" data-testid={`detail-task-${task.id}`}><div className="flex justify-between gap-2"><p className="text-xs font-semibold">{task.name}</p><span className="shrink-0 font-mono text-[10px] text-primary">{task.rewardAmount} {campaign.tokenSymbol}</span></div><p className="mt-1 text-[10px] leading-4 text-muted-foreground">{task.instructions}</p>{task.url && <a href={task.url} target="_blank" rel="noreferrer" className="mt-2 inline-flex text-[10px] font-semibold text-primary underline" data-testid={`link-task-${task.id}`}>Open official task</a>}</div>)}</div> : <p className="mt-2 text-xs text-muted-foreground">No tasks configured.</p>}</div>
                  <div className="mt-4 grid gap-2 sm:grid-cols-2"><div className="rounded-lg bg-card p-3"><p className="text-[9px] text-muted-foreground">Referral reward details</p><p className="mt-1 text-xs">{campaign.referralRewardDetails || 'Not specified'}</p></div><div className="rounded-lg bg-card p-3"><p className="text-[9px] text-muted-foreground">Token distribution</p><p className="mt-1 text-xs">{campaign.tokenDistributionDetails || 'Not specified'}</p></div></div>
                  <p className="mt-3 text-[10px] text-muted-foreground">Gas paid by {campaign.gasPayer === 'user' ? 'participant' : 'project owner'} · {metrics.participants} participants recorded</p>
                </article>)}</div>}
              </section>
            </div>
            <aside className="space-y-3">
              <div className="rounded-xl border border-border bg-background/60 p-4"><h2 className="font-display text-base font-bold">Project links</h2><a href={project.website} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-2 text-xs font-semibold text-primary" data-testid="link-project-website"><ArrowUpRight className="h-4 w-4" />Official website</a>{project.documentationUrl && <a href={project.documentationUrl} target="_blank" rel="noreferrer" className="mt-2 flex items-center gap-2 text-xs font-semibold text-primary" data-testid="link-project-docs"><ArrowUpRight className="h-4 w-4" />Documentation</a>}{project.socialLinks.map((link, i) => <a key={`${link.url}-${i}`} href={link.url} target="_blank" rel="noreferrer" className="mt-2 flex items-center gap-2 text-xs text-muted-foreground hover:text-primary" data-testid={`link-project-social-${i}`}><ArrowUpRight className="h-3.5 w-3.5" />{link.label}</a>)}</div>
              <div className="rounded-xl border border-border bg-background/60 p-4"><p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Project metrics</p><div className="mt-3 space-y-3 text-xs"><p className="flex justify-between"><span>Unique visits</span><b>{query.data.metrics.uniqueVisitors}</b></p><p className="flex justify-between"><span>Likes</span><b>{query.data.metrics.likes}</b></p><p className="flex justify-between"><span>Task completions</span><b>{query.data.metrics.taskCompletions}</b></p></div><p className="mt-3 text-[9px] text-muted-foreground">Reported by the platform · {date(query.data.metrics.generatedAt)}</p></div>
            </aside>
          </div>
        </section>
      </>}
  </main></div>;
}
