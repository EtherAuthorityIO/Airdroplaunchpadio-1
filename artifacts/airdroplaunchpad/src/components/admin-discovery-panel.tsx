import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Check, LoaderCircle, Plus, Save, ShieldCheck } from 'lucide-react';
import {
  getGetAdminDiscoveryAnalyticsQueryKey, getGetAdminDiscoveryOrderQueryKey, getGetAdminDiscoverySettingsQueryKey,
  getGetBlockchainNetworksQueryKey, getGetDiscoveryConfigQueryKey, getListAdminProjectCampaignsQueryKey, getListAdminProjectsQueryKey,
  getListDiscoveryCampaignsQueryKey, useGetAdminDiscoveryAnalytics, useGetAdminDiscoveryOrder,
  useGetAdminDiscoverySettings, useListAdminProjectCampaigns, useListAdminProjects,
  useUpdateAdminCampaignDiscoverySettings, useUpdateAdminDiscoveryOrder, useUpdateAdminDiscoverySettings,
  useUpdateAdminProjectDiscoverySettings,
} from '@workspace/api-client-react';
import type { AdminDiscoverySettingsInput, AdminDiscoveryOrderItem } from '@workspace/api-client-react';
import { safeErrorDetails } from '@/lib/error-feedback';
import { AdminGuidance } from '@/components/admin-guidance';

const box = 'rounded-2xl border border-card-border bg-card';
const input = 'min-h-9 rounded-lg border border-input bg-background px-3 py-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring';
const label = 'block text-[10px] font-semibold text-muted-foreground';
const addressFormatByFamily = {
  evm: 'evm_hex',
  solana: 'solana_base58',
  tron: 'tron_base58',
  hyperliquid: 'evm_hex',
  bitcoin_utxo: 'bitcoin_script',
  stellar: 'stellar_strkey',
  near: 'near_account',
} as const;

export type AdminDiscoveryView = 'overview' | 'settings' | 'ranking' | 'project-controls' | 'campaign-controls';

export default function AdminDiscoveryPanel({ view, projectId }: { view?: AdminDiscoveryView; projectId?: string } = {}) {
  const client = useQueryClient();
  const settings = useGetAdminDiscoverySettings({ query: { queryKey: getGetAdminDiscoverySettingsQueryKey() } });
  const analytics = useGetAdminDiscoveryAnalytics({ query: { queryKey: getGetAdminDiscoveryAnalyticsQueryKey() } });
  const order = useGetAdminDiscoveryOrder({ query: { queryKey: getGetAdminDiscoveryOrderQueryKey() } });
  const projects = useListAdminProjects({ query: { queryKey: getListAdminProjectsQueryKey() } });
  const campaigns = useListAdminProjectCampaigns({ query: { queryKey: getListAdminProjectCampaignsQueryKey() } });
  const [draft, setDraft] = useState<AdminDiscoverySettingsInput | null>(null);
  const [ordered, setOrdered] = useState<AdminDiscoveryOrderItem[] | null>(null);
  const [mode, setMode] = useState<'manual' | 'automatic' | 'hybrid' | null>(null);
  const [campaignOrder, setCampaignOrder] = useState<Record<string, string>>({});
  const [campaignLabels, setCampaignLabels] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const show = (section: AdminDiscoveryView) => view === undefined || view === section;
  const visibleProjects = (projects.data?.items ?? []).filter((project) => !projectId || project.id === projectId);
  useEffect(() => {
    if (settings.data && !draft) setDraft({
      categories: [...settings.data.categories],
      sections: settings.data.sections.map((item) => ({ ...item })),
      labels: settings.data.labels.map((item) => ({ ...item })),
      additionalNetworks: settings.data.additionalNetworks.map(({ id, name, family, chainId, addressFormat }) => ({ id, name, family, chainId, addressFormat })),
      rankingMode: settings.data.rankingMode,
      campaignSortMode: settings.data.campaignSortMode,
      rankingWeights: { ...settings.data.rankingWeights },
    });
  }, [settings.data, draft]);
  const saveSettings = useUpdateAdminDiscoverySettings({ mutation: {
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: getGetAdminDiscoverySettingsQueryKey() }),
        client.invalidateQueries({ queryKey: getGetDiscoveryConfigQueryKey() }),
        client.invalidateQueries({ queryKey: getGetBlockchainNetworksQueryKey() }),
        client.invalidateQueries({ queryKey: getListDiscoveryCampaignsQueryKey() }),
        client.invalidateQueries({ queryKey: getGetAdminDiscoveryAnalyticsQueryKey() }),
      ]);
      setDraft(null); setMessage('Discovery configuration saved.'); setError('');
    },
    onError: (error) => setError(`Discovery settings could not be saved. ${safeErrorDetails(error)}`),
  } });
  const saveOrder = useUpdateAdminDiscoveryOrder({ mutation: {
    onSuccess: async () => {
      await Promise.all([client.invalidateQueries({ queryKey: getGetAdminDiscoveryOrderQueryKey() }), client.invalidateQueries({ queryKey: getListDiscoveryCampaignsQueryKey() })]);
      setOrdered(null); setMode(null); setMessage('Project ranking saved.'); setError('');
    },
    onError: (error) => setError(`Project ranking could not be saved. ${safeErrorDetails(error)}`),
  } });
  const projectSettings = useUpdateAdminProjectDiscoverySettings({ mutation: {
    onSuccess: async () => { await Promise.all([client.invalidateQueries({ queryKey: getListAdminProjectsQueryKey() }), client.invalidateQueries({ queryKey: getGetAdminDiscoveryOrderQueryKey() }), client.invalidateQueries({ queryKey: getListDiscoveryCampaignsQueryKey() })]); setMessage('Project discovery controls saved.'); },
    onError: (error) => setError(`Project discovery controls could not be saved. ${safeErrorDetails(error)}`),
  } });
  const campaignSettings = useUpdateAdminCampaignDiscoverySettings({ mutation: {
    onSuccess: async () => { await Promise.all([client.invalidateQueries({ queryKey: getListAdminProjectCampaignsQueryKey() }), client.invalidateQueries({ queryKey: getGetAdminDiscoveryOrderQueryKey() }), client.invalidateQueries({ queryKey: getGetAdminDiscoverySettingsQueryKey() }), client.invalidateQueries({ queryKey: getGetDiscoveryConfigQueryKey() }), client.invalidateQueries({ queryKey: getListDiscoveryCampaignsQueryKey() })]); setMessage('Campaign discovery controls saved.'); },
    onError: (error) => setError(`Campaign discovery controls could not be saved. ${safeErrorDetails(error)}`),
  } });
  const currentOrder = ordered ?? order.data?.items ?? [];
  const currentMode = mode ?? order.data?.mode ?? 'automatic';
  const weightsTotal = draft ? Object.values(draft.rankingWeights).reduce((sum, weight) => sum + weight, 0) : 0;
  const sectionOrdersValid = draft ? new Set(draft.sections.map((item) => item.displayOrder)).size === draft.sections.length : false;
  const move = (index: number, amount: -1 | 1) => {
    const next = [...currentOrder];
    const target = index + amount;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    setOrdered(next); setMode('manual');
  };
  const saveRanking = () => {
    const pinnedProjectIds = currentOrder.filter((item) => item.isPinned).map((item) => item.projectId);
    saveOrder.mutate({ data: { mode: currentMode, orderedProjectIds: currentOrder.map((item) => item.projectId), pinnedProjectIds } });
  };
  const updateProject = (project: NonNullable<typeof projects.data>['items'][number], field: 'isPubliclyVisible' | 'isFeatured' | 'isVerified') => {
    projectSettings.mutate({ projectId: project.id, data: {
      isPubliclyVisible: field === 'isPubliclyVisible' ? !project.isPubliclyVisible : project.isPubliclyVisible,
      isFeatured: field === 'isFeatured' ? !project.isFeatured : project.isFeatured,
      isVerified: field === 'isVerified' ? !project.isVerified : project.isVerified,
      adminLabels: project.adminLabels,
    } });
  };
  const updateCampaign = (campaign: NonNullable<typeof campaigns.data>['items'][number], change: Partial<{ airdropType: 'testnet' | 'mainnet'; statusOverride: 'inactive' | 'complete' | null; isEnabled: boolean; isPinned: boolean; displayOrder: number; adminLabels: string[] }>) => {
    if (!campaign.airdropType && !change.airdropType) {
      setError('Choose a campaign type explicitly before changing its discovery controls. Existing unclassified campaigns are not assigned a network type automatically.');
      return;
    }
    const orderDraft = campaignOrder[campaign.id] ?? String(campaign.displayOrder + 1);
    const orderValue = change.displayOrder ?? (orderDraft.trim() ? Number(orderDraft) : null);
    if (orderValue === null || !Number.isInteger(orderValue) || orderValue < 1 || orderValue > 10000) {
      setError('Enter an explicit display position from 1 to 10000 before saving campaign discovery controls.');
      return;
    }
    const labels = change.adminLabels ?? (campaignLabels[campaign.id] ?? campaign.adminLabels.join(', ')).split(',').map((item) => item.trim()).filter(Boolean);
    if (labels.length > 20 || labels.some((item) => item.length > 40)) {
      setError('Campaigns can have at most 20 labels, each 40 characters or fewer.');
      return;
    }
    const { displayOrder: _displayOrder, adminLabels: _adminLabels, ...otherChange } = change;
    campaignSettings.mutate({ campaignId: campaign.id, data: {
      airdropType: change.airdropType ?? campaign.airdropType!, statusOverride: campaign.statusOverride, isEnabled: campaign.isEnabled,
      isPinned: campaign.isPinned, displayOrder: orderValue - 1, adminLabels: labels, ...otherChange,
    } });
  };
  const setSettings = (update: (current: AdminDiscoverySettingsInput) => AdminDiscoverySettingsInput) => setDraft((current) => current ? update(current) : current);

  return <div className="mt-8 space-y-6" data-testid="section-admin-discovery">
    <header className="overflow-hidden rounded-2xl bg-[#173f45] text-[#f3f4e8]">
      <div className="grid-field grid gap-4 p-6 sm:grid-cols-[1fr_auto] sm:items-end sm:p-8"><div><p className="font-mono text-[9px] uppercase tracking-[.18em] text-[#b5d7c8]">Airdrop Launchpad / public discovery</p><h2 className="font-display mt-2 text-3xl font-bold">Discovery control</h2><p className="mt-2 max-w-2xl text-xs leading-5 text-[#d1e1d9]">Manage the discovery vocabulary, ranking, visibility, campaign stages and network metadata that power public listings.</p></div><span className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-[10px]"><ShieldCheck className="h-4 w-4" />Admin controls are authoritative</span></div>
    </header>
     <AdminGuidance
       purpose={view === 'settings' ? 'Configure discovery sections, labels, sorting modes, ranking weights, and additional network metadata.' : view === 'ranking' ? 'Inspect project order and pin state used by the public discovery ranking.' : view === 'project-controls' ? 'Review each project’s public visibility, featured and verified flags, and Admin labels.' : view === 'campaign-controls' ? 'Review campaign discovery type, stage, visibility, order, and labels.' : view === 'overview' ? 'Review current public discovery inventory and its server-reported counts.' : 'Manage public discovery metrics, settings, ranking, and project or campaign controls.'}
       scope="Discovery settings and controls affect public discovery listings; ranking order is saved separately from the ranking algorithm."
       confirm={view === 'settings' || view === 'ranking' ? 'Edit the displayed draft and use its Save action; success is confirmed after the API update.' : view === 'project-controls' || view === 'campaign-controls' ? 'Use the relevant control or Save action; the affected project or campaign is updated after the API confirms it.' : view === 'overview' ? 'This view is read-only; retry its query if the metrics fail to load.' : 'Use each settings or ranking Save action; project and campaign controls confirm successful API changes.'}
       className="mb-5"
     />
    {message && <div role="status" className="rounded-lg border border-primary/20 bg-primary/5 px-4 py-3 text-xs text-primary" data-testid="status-admin-discovery-save">{message}<button type="button" className="float-right underline" onClick={() => setMessage('')} data-testid="button-dismiss-discovery-message">Dismiss</button></div>}
    {error && <div role="alert" className="rounded-lg border border-destructive/25 bg-destructive/5 px-4 py-3 text-xs text-destructive" data-testid="alert-admin-discovery">{error}<button type="button" className="ml-2 underline" onClick={() => setError('')} data-testid="button-dismiss-discovery-error">Dismiss</button></div>}
     {show('overview') && <section className={`${box} overflow-hidden`} data-testid="admin-discovery-analytics">
      <div className="border-b border-border/70 p-5"><p className="font-mono text-[9px] uppercase tracking-wider text-primary">Actual service metrics</p><h3 className="font-display mt-1 text-xl font-bold">Discovery overview</h3></div>
      {analytics.isLoading ? <div className="grid gap-3 p-5 sm:grid-cols-3 lg:grid-cols-5">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="skeleton h-20 rounded-lg" />)}</div> : analytics.isError ? <div role="alert" className="p-5 text-xs text-destructive">Analytics not available. <button type="button" onClick={() => void analytics.refetch()} className="underline" data-testid="button-retry-discovery-analytics">Retry</button></div> : analytics.data && <div className="grid grid-cols-2 gap-px bg-border/70 sm:grid-cols-3 lg:grid-cols-5">{[['Published projects', analytics.data.listedProjects], ['Pending approvals', analytics.data.pendingApprovals], ['Upcoming', analytics.data.upcomingAirdrops], ['Running', analytics.data.runningAirdrops], ['Inactive', analytics.data.inactiveAirdrops], ['Complete', analytics.data.completeAirdrops], ['Testnet', analytics.data.testnetAirdrops], ['Mainnet', analytics.data.mainnetAirdrops], ['Featured', analytics.data.featuredProjects], ['Claim activity', analytics.data.claimActivity]].map(([name, value]) => <div key={String(name)} className="bg-card px-4 py-3"><p className="text-[9px] text-muted-foreground">{name}</p><p className="mt-1 font-mono text-xl font-semibold" data-testid={`metric-discovery-${name}`}>{value}</p></div>)}</div>}
     </section>}
     {show('settings') && <section className={`${box} p-5 sm:p-6`} data-testid="admin-discovery-settings">
      <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-mono text-[9px] uppercase tracking-wider text-primary">Taxonomy and ranking</p><h3 className="font-display mt-1 text-xl font-bold">Discovery settings</h3><p className="mt-1 text-[10px] text-muted-foreground">Public sections use the campaign status order: Upcoming Airdrop, Running Airdrop, Inactive Airdrop, Complete Airdrop.</p></div>{settings.isError && <button type="button" onClick={() => void settings.refetch()} className="text-xs font-semibold text-primary underline" data-testid="button-retry-admin-settings">Retry settings</button>}</div>
      {settings.isLoading || !draft ? <div role="status" className="mt-5 space-y-3"><div className="skeleton h-24 rounded-xl" /><div className="skeleton h-24 rounded-xl" /></div> : <>
        <div className="mt-5 grid gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-border p-4"><label className={label}>Categories · comma separated<input value={draft.categories.join(', ')} onChange={(e) => setSettings((current) => ({ ...current, categories: e.target.value.split(',').map((v) => v.trim()).filter(Boolean).slice(0, 30) }))} className={`${input} mt-1.5 w-full`} data-testid="input-discovery-categories" /></label></div>
          <div className="rounded-xl border border-border p-4 space-y-3"><label className={label}>Project ranking mode<select value={draft.rankingMode} onChange={(e) => setSettings((current) => ({ ...current, rankingMode: e.target.value as AdminDiscoverySettingsInput['rankingMode'] }))} className={`${input} mt-1.5 w-full`} data-testid="select-discovery-ranking-mode"><option value="automatic">Automatic</option><option value="manual">Manual</option><option value="hybrid">Hybrid</option></select></label><label className={label}>Campaign sorting<select value={draft.campaignSortMode} onChange={(e) => setSettings((current) => ({ ...current, campaignSortMode: e.target.value as AdminDiscoverySettingsInput['campaignSortMode'] }))} className={`${input} mt-1.5 w-full`} data-testid="select-campaign-sort-mode"><option value="automatic">Automatic: earlier listing, then higher rewards</option><option value="manual">Manual: use campaign positions</option></select></label></div>
        </div>
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <section className="rounded-xl border border-border p-4"><h4 className="text-xs font-bold">Sections</h4><div className="mt-3 space-y-3">{draft.sections.map((section, index) => <article key={section.key} className="rounded-lg bg-background/70 p-3" data-testid={`admin-discovery-section-${section.key}`}><div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]"><label className={label}>Title<input value={section.title} onChange={(e) => setSettings((current) => ({ ...current, sections: current.sections.map((item, i) => i === index ? { ...item, title: e.target.value } : item) }))} className={`${input} mt-1 block w-full`} data-testid={`input-section-title-${section.key}`} /></label><label className={label}>Order<input type="number" min={0} max={100} value={section.displayOrder} onChange={(e) => setSettings((current) => ({ ...current, sections: current.sections.map((item, i) => i === index ? { ...item, displayOrder: Number(e.target.value) } : item) }))} className={`${input} mt-1 block w-20`} data-testid={`input-section-order-${section.key}`} /></label><label className={label}>Limit<input type="number" min={1} max={24} value={section.projectLimit} onChange={(e) => setSettings((current) => ({ ...current, sections: current.sections.map((item, i) => i === index ? { ...item, projectLimit: Number(e.target.value) } : item) }))} className={`${input} mt-1 block w-20`} data-testid={`input-section-limit-${section.key}`} /></label></div><div className="mt-2 flex flex-wrap items-center justify-between gap-2"><label className="flex items-center gap-2 text-[10px]"><input type="checkbox" checked={section.enabled} onChange={(e) => setSettings((current) => ({ ...current, sections: current.sections.map((item, i) => i === index ? { ...item, enabled: e.target.checked } : item) }))} data-testid={`toggle-section-enabled-${section.key}`} />Enabled</label><select value={section.sort} onChange={(e) => setSettings((current) => ({ ...current, sections: current.sections.map((item, i) => i === index ? { ...item, sort: e.target.value as typeof item.sort } : item) }))} className={input} data-testid={`select-section-sort-${section.key}`}>{['automatic','latest','recently_added','recently_updated','participants','completions','most_liked','popular','highest_rewards','lowest_rewards','hot','trending','featured'].map((sort) => <option key={sort} value={sort}>{sort.replaceAll('_', ' ')}</option>)}</select></div></article>)}</div></section>
          <section className="rounded-xl border border-border p-4"><h4 className="text-xs font-bold">Public labels</h4><div className="mt-3 space-y-2">{draft.labels.map((item, index) => <div key={item.key} className="grid grid-cols-[1fr_auto_auto] items-center gap-2 rounded-lg bg-background/70 p-2" data-testid={`admin-discovery-label-${item.key}`}><input value={item.title} onChange={(e) => setSettings((current) => ({ ...current, labels: current.labels.map((value, i) => i === index ? { ...value, title: e.target.value } : value) }))} className={input} data-testid={`input-label-title-${item.key}`} /><select value={item.assignment} onChange={(e) => setSettings((current) => ({ ...current, labels: current.labels.map((value, i) => i === index ? { ...value, assignment: e.target.value as typeof value.assignment } : value) }))} className={input} data-testid={`select-label-assignment-${item.key}`}><option value="automatic">Automatic</option><option value="manual">Manual</option></select><input type="checkbox" aria-label={`Enable ${item.title}`} checked={item.enabled} onChange={(e) => setSettings((current) => ({ ...current, labels: current.labels.map((value, i) => i === index ? { ...value, enabled: e.target.checked } : value) }))} data-testid={`toggle-label-${item.key}`} /></div>)}</div>
            <h4 className="mt-5 text-xs font-bold">Ranking weights</h4><div className="mt-2 grid grid-cols-2 gap-2">{(Object.keys(draft.rankingWeights) as (keyof AdminDiscoverySettingsInput['rankingWeights'])[]).map((key) => <label key={key} className={label}>{key.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`)}<input type="number" min={0} max={100} value={draft.rankingWeights[key]} onChange={(e) => setSettings((current) => ({ ...current, rankingWeights: { ...current.rankingWeights, [key]: Number(e.target.value) } }))} className={`${input} mt-1 block w-full`} data-testid={`input-ranking-weight-${key}`} /></label>)}</div>
            <p className={`mt-2 text-[10px] ${weightsTotal === 100 ? 'text-muted-foreground' : 'text-destructive'}`} role={weightsTotal === 100 ? undefined : 'alert'} data-testid="text-discovery-weight-total">Ranking weights total {weightsTotal}; they must total 100.</p>
          </section>
        </div>
        <section className="mt-4 rounded-xl border border-border p-4"><div className="flex items-center justify-between gap-2"><div><h4 className="text-xs font-bold">Additional networks</h4><p className="mt-1 text-[10px] text-muted-foreground">Only configured metadata is represented here; no network is inferred for existing campaigns.</p></div><button type="button" onClick={() => setSettings((current) => ({ ...current, additionalNetworks: [...current.additionalNetworks, { id: '', name: '', family: 'evm', chainId: null, addressFormat: 'evm_hex' }] }))} disabled={draft.additionalNetworks.length >= 85} className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-2 text-[10px] font-semibold" data-testid="button-add-discovery-network"><Plus className="h-3 w-3" />Add network</button></div>
          <div className="mt-3 grid gap-2 md:grid-cols-2">{draft.additionalNetworks.map((network, index) => <article key={`${network.id}-${index}`} className="rounded-lg bg-background/70 p-3" data-testid={`admin-additional-network-${index}`}><div className="mb-2 flex items-center justify-between"><span className="font-mono text-[9px] text-muted-foreground">Network {index + 1}</span><button type="button" onClick={() => setSettings((current) => ({ ...current, additionalNetworks: current.additionalNetworks.filter((_, i) => i !== index) }))} className="rounded-md border border-border px-2 py-1 text-[9px] font-semibold text-destructive" data-testid={`button-remove-network-${index}`}>Remove</button></div><div className="grid gap-2 sm:grid-cols-2">
            <label className={label}>ID<input value={network.id} onChange={(e) => setSettings((current) => ({ ...current, additionalNetworks: current.additionalNetworks.map((item, i) => i === index ? { ...item, id: e.target.value } : item) }))} className={`${input} mt-1 block w-full`} data-testid={`input-network-id-${index}`} /></label>
            <label className={label}>Name<input value={network.name} onChange={(e) => setSettings((current) => ({ ...current, additionalNetworks: current.additionalNetworks.map((item, i) => i === index ? { ...item, name: e.target.value } : item) }))} className={`${input} mt-1 block w-full`} data-testid={`input-network-name-${index}`} /></label>
            <label className={label}>Family<select value={network.family} onChange={(e) => setSettings((current) => ({ ...current, additionalNetworks: current.additionalNetworks.map((item, i) => i === index ? { ...item, family: e.target.value as typeof item.family, addressFormat: addressFormatByFamily[e.target.value as keyof typeof addressFormatByFamily] } : item) }))} className={`${input} mt-1 block w-full`} data-testid={`select-network-family-${index}`}>{['evm','solana','tron','hyperliquid','bitcoin_utxo','stellar','near'].map((v) => <option key={v}>{v}</option>)}</select></label>
            <label className={label}>Address format<select value={network.addressFormat} onChange={(e) => setSettings((current) => ({ ...current, additionalNetworks: current.additionalNetworks.map((item, i) => i === index ? { ...item, addressFormat: e.target.value as typeof item.addressFormat } : item) }))} className={`${input} mt-1 block w-full`} data-testid={`select-network-address-format-${index}`}>{['evm_hex','solana_base58','tron_base58','bitcoin_script','stellar_strkey','near_account','network_specific'].map((format) => <option key={format} value={format}>{format.replaceAll('_', ' ')}</option>)}</select></label>
            <label className={label}>Chain ID<input value={network.chainId ?? ''} onChange={(e) => setSettings((current) => ({ ...current, additionalNetworks: current.additionalNetworks.map((item, i) => i === index ? { ...item, chainId: e.target.value || null } : item) }))} className={`${input} mt-1 block w-full`} data-testid={`input-network-chain-${index}`} /></label>
          </div></article>)}</div>
        </section>
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3"><p className={`text-[10px] ${sectionOrdersValid ? 'text-muted-foreground' : 'text-destructive'}`} data-testid="text-discovery-section-order-status">{sectionOrdersValid ? 'Section order is unique.' : 'Each discovery section needs a unique order number.'}</p><button type="button" onClick={() => draft && saveSettings.mutate({ data: draft })} disabled={saveSettings.isPending || weightsTotal !== 100 || !sectionOrdersValid} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-xs font-bold text-primary-foreground disabled:opacity-50" data-testid="button-save-discovery-settings">{saveSettings.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}Save discovery settings</button></div>
      </>}
     </section>}
     {show('ranking') && <section className={`${box} overflow-hidden`} data-testid="admin-discovery-ranking">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 p-5"><div><p className="font-mono text-[9px] uppercase tracking-wider text-primary">Project order and pinning</p><h3 className="font-display mt-1 text-xl font-bold">Public ranking</h3></div>{order.isError && <button type="button" className="text-xs text-primary underline" onClick={() => void order.refetch()} data-testid="button-retry-discovery-order">Retry</button>}</div>
      {order.isLoading ? <div className="space-y-2 p-5"><div className="skeleton h-14 rounded-lg" /><div className="skeleton h-14 rounded-lg" /></div> : order.isError ? <p role="alert" className="p-5 text-xs text-destructive">Ranking order could not load.</p> : <>
        <div className="flex flex-wrap gap-2 p-4"><label className="text-[10px] font-semibold">Ranking mode<select value={currentMode} onChange={(e) => setMode(e.target.value as typeof currentMode)} className={`${input} ml-2`} data-testid="select-admin-project-ranking"><option value="automatic">Automatic</option><option value="manual">Manual</option><option value="hybrid">Hybrid</option></select></label></div>
        {!currentOrder.length ? <p className="p-6 text-center text-xs text-muted-foreground">No approved projects are currently available for ranking.</p> : <div className="grid gap-3 p-4 sm:grid-cols-2">{currentOrder.map((item, index) => <article key={item.projectId} className="rounded-xl border border-border bg-background/60 p-4" data-testid={`admin-discovery-project-${item.projectId}`}><div className="flex items-start justify-between gap-3"><div><p className="font-mono text-[9px] text-muted-foreground">Position {index + 1}{item.isPinned ? ' · pinned' : ''}</p><h4 className="mt-1 text-sm font-bold">{item.projectName}</h4><p className="mt-1 text-[10px] text-muted-foreground">{item.category ?? 'Category unclassified'} · {item.participants} participants · {item.likes} likes</p></div><div className="flex gap-1"><button type="button" onClick={() => move(index, -1)} disabled={!index} aria-label={`Move ${item.projectName} up`} className="grid h-8 w-8 place-items-center rounded-md border border-border disabled:opacity-30" data-testid={`button-project-up-${item.projectId}`}><ArrowUp className="h-3.5 w-3.5" /></button><button type="button" onClick={() => move(index, 1)} disabled={index === currentOrder.length - 1} aria-label={`Move ${item.projectName} down`} className="grid h-8 w-8 place-items-center rounded-md border border-border disabled:opacity-30" data-testid={`button-project-down-${item.projectId}`}><ArrowDown className="h-3.5 w-3.5" /></button></div></div><label className="mt-3 flex items-center gap-2 text-[10px]"><input type="checkbox" checked={item.isPinned} onChange={(e) => setOrdered(currentOrder.map((record, i) => i === index ? { ...record, isPinned: e.target.checked } : record))} data-testid={`toggle-project-pin-${item.projectId}`} />Pin to discovery</label></article>)}</div>}
        <div className="flex justify-end border-t border-border/70 p-4"><button type="button" onClick={saveRanking} disabled={saveOrder.isPending || !order.data} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-xs font-bold text-primary-foreground disabled:opacity-50" data-testid="button-save-discovery-order">{saveOrder.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}Save ranking and pins</button></div>
      </>}
     </section>}
     {show('project-controls') && <section className={`${box} overflow-hidden`} data-testid="admin-project-discovery-controls">
      <div className="border-b border-border/70 p-5"><p className="font-mono text-[9px] uppercase tracking-wider text-primary">Publication controls</p><h3 className="font-display mt-1 text-xl font-bold">Project visibility and labels</h3></div>
       {projects.isLoading ? <div className="space-y-2 p-5"><div className="skeleton h-20 rounded-lg" /><div className="skeleton h-20 rounded-lg" /></div> : projects.isError ? <p role="alert" className="p-5 text-xs text-destructive">Project controls could not load. <button type="button" onClick={() => void projects.refetch()} className="underline" data-testid="button-retry-admin-projects">Retry</button></p> : !visibleProjects.length ? <p className="p-6 text-center text-xs text-muted-foreground">{projectId ? 'This project is unavailable for discovery controls.' : 'No project records available.'}</p> : <div className="grid gap-3 p-4 sm:grid-cols-2">{visibleProjects.map((project) => <article key={project.id} className="rounded-xl border border-border p-4" data-testid={`admin-project-discovery-settings-${project.id}`}><div className="flex items-start justify-between gap-3"><div><h4 className="text-sm font-bold">{project.name}</h4><p className="mt-1 text-[10px] text-muted-foreground">{project.status} · {project.category ?? 'No category'}</p></div><span className={`rounded-full px-2 py-1 font-mono text-[9px] ${project.isPubliclyVisible ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'}`}>{project.isPubliclyVisible ? 'Public' : 'Hidden'}</span></div><div className="mt-3 flex flex-wrap gap-2">{(['isPubliclyVisible','isFeatured','isVerified'] as const).map((field) => <button key={field} type="button" disabled={projectSettings.isPending} onClick={() => updateProject(project, field)} className={`rounded-lg border px-2.5 py-2 text-[9px] font-semibold ${project[field] ? 'border-primary/20 bg-primary/5 text-primary' : 'border-border text-muted-foreground'}`} data-testid={`button-${field}-${project.id}`}>{field === 'isPubliclyVisible' ? project[field] ? 'Hide project' : 'Publish project' : `${project[field] ? 'Remove' : 'Set'} ${field === 'isFeatured' ? 'featured' : 'verified'}`}</button>)}</div><label className="mt-3 block text-[10px] font-semibold text-muted-foreground">Admin labels<input defaultValue={project.adminLabels.join(', ')} onBlur={(e) => { const next = e.target.value.split(',').map((value) => value.trim()).filter(Boolean).slice(0, 20); projectSettings.mutate({ projectId: project.id, data: { isPubliclyVisible: project.isPubliclyVisible, isFeatured: project.isFeatured, isVerified: project.isVerified, adminLabels: next } }); }} className={`${input} mt-1 w-full`} data-testid={`input-project-labels-${project.id}`} /></label></article>)}</div>}
     </section>}
      {show('campaign-controls') && <section className={`${box} overflow-hidden`} data-testid="admin-campaign-discovery-controls">
       <div className="border-b border-border/70 p-5"><p className="font-mono text-[9px] uppercase tracking-wider text-primary">Campaign stage and network type</p><h3 className="font-display mt-1 text-xl font-bold">Campaign discovery controls</h3><p className="mt-1 text-[10px] text-muted-foreground">Old campaigns stay unclassified until an Admin explicitly sets Testnet or Mainnet. Positions start at 1, so 1 is first, 2 is second, and so on.</p></div>
       {campaigns.isLoading ? <div className="space-y-2 p-5"><div className="skeleton h-20 rounded-lg" /></div>
         : campaigns.isError ? <p role="alert" className="p-5 text-xs text-destructive">Campaign controls could not load. <button type="button" onClick={() => void campaigns.refetch()} className="underline" data-testid="button-retry-admin-campaigns">Retry</button></p>
           : !campaigns.data?.items.length ? <p className="p-6 text-center text-xs text-muted-foreground">No campaign records available.</p>
             : <div className="grid gap-3 p-4 sm:grid-cols-2">{campaigns.data.items.map((campaign) => (
               <article key={campaign.id} className="rounded-xl border border-border p-4" data-testid={`admin-campaign-discovery-settings-${campaign.id}`}>
                 <h4 className="text-sm font-bold">{campaign.name}</h4>
                 <p className="mt-1 text-[10px] text-muted-foreground">{campaign.network} · {campaign.status}</p>
                 <div className="mt-3 grid gap-2 sm:grid-cols-2">
                   <label className={label}>Type<select value={campaign.airdropType ?? ''} onChange={(e) => updateCampaign(campaign, { airdropType: e.target.value as 'testnet' | 'mainnet' })} className={`${input} mt-1 w-full`} data-testid={`select-campaign-airdrop-type-${campaign.id}`}><option value="" disabled>Unclassified</option><option value="testnet">Testnet</option><option value="mainnet">Mainnet</option></select></label>
                   <label className={label}>Status override<select value={campaign.statusOverride ?? ''} onChange={(e) => updateCampaign(campaign, { statusOverride: (e.target.value || null) as 'inactive' | 'complete' | null })} className={`${input} mt-1 w-full`} data-testid={`select-campaign-status-${campaign.id}`}><option value="">Automatic</option><option value="inactive">Inactive</option><option value="complete">Complete</option></select></label>
                   <label className={label}>Position (1 = first)<input type="number" min={1} max={10000} value={campaignOrder[campaign.id] ?? String(campaign.displayOrder + 1)} onChange={(e) => setCampaignOrder((current) => ({ ...current, [campaign.id]: e.target.value }))} className={`${input} mt-1 w-full`} data-testid={`input-campaign-order-${campaign.id}`} /></label>
                   <label className={label}>Admin labels · comma separated<input value={campaignLabels[campaign.id] ?? campaign.adminLabels.join(', ')} onChange={(e) => setCampaignLabels((current) => ({ ...current, [campaign.id]: e.target.value }))} className={`${input} mt-1 w-full`} data-testid={`input-campaign-labels-${campaign.id}`} /></label>
                 </div>
                 <div className="mt-3 flex flex-wrap items-center gap-3 text-[10px]">
                   <label className="flex items-center gap-2"><input type="checkbox" checked={campaign.isPinned} onChange={(e) => updateCampaign(campaign, { isPinned: e.target.checked })} disabled={campaignSettings.isPending} data-testid={`toggle-campaign-pin-${campaign.id}`} />Pin campaign</label>
                   <span className="rounded-full bg-muted px-2.5 py-1.5 text-muted-foreground">{campaign.isEnabled ? 'Enabled' : 'Disabled'}</span>
                   <button type="button" onClick={() => updateCampaign(campaign, { isEnabled: !campaign.isEnabled })} disabled={campaignSettings.isPending} className="underline" data-testid={`button-campaign-enabled-${campaign.id}`}>{campaign.isEnabled ? 'Disable campaign' : 'Enable campaign'}</button>
                   <button type="button" onClick={() => updateCampaign(campaign, {
                     displayOrder: Number(campaignOrder[campaign.id] ?? (campaign.displayOrder + 1)),
                     adminLabels: (campaignLabels[campaign.id] ?? campaign.adminLabels.join(', ')).split(',').map((item) => item.trim()).filter(Boolean),
                   })} disabled={campaignSettings.isPending} className="ml-auto inline-flex min-h-8 items-center gap-1 rounded-lg bg-primary px-3 text-[10px] font-bold text-primary-foreground disabled:opacity-50" data-testid={`button-save-campaign-discovery-${campaign.id}`}>{campaignSettings.isPending ? <LoaderCircle className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}Save position and labels</button>
                 </div>
               </article>
             ))}</div>}
      </section>}
  </div>;
}
