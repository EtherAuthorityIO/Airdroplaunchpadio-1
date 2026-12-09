import { lazy, Suspense, useState } from 'react';
import type { ReactNode } from 'react';

const AdminProjectDeskPanel = lazy(() => import('@/components/admin-project-desk-panel'));
const OfficialCampaignAdmin = lazy(() => import('@/components/official-campaign-admin'));
const AdminCalendarPanel = lazy(() => import('@/components/admin-calendar-panel'));
const AdminCampaignReport = lazy(() => import('@/components/admin-campaign-report'));
const AdminDiscoveryPanel = lazy(() => import('@/components/admin-discovery-panel'));
const AdminOperationsPanel = lazy(() => import('@/components/admin-operations-panel'));

function ToolsFrame({ title, labels, children }: { title: string; labels: string[]; children: (key: string) => ReactNode }) {
  const [active, setActive] = useState(labels[0]);
  return <div className="mt-8 space-y-5">
    <header className="overflow-hidden rounded-2xl bg-[#173f45] text-[#f3f4e8]"><div className="grid-field p-6 sm:p-8"><p className="font-mono text-[10px] uppercase tracking-[.18em] text-[#b5d7c8]">Project Management / existing Admin tools</p><h2 className="font-display mt-2 text-3xl font-bold">{title}</h2></div></header>
    <nav aria-label={`${title} tools`} className="flex gap-2 overflow-x-auto border-b border-border/70 pb-3">{labels.map((label) => <button type="button" key={label} aria-pressed={active === label} onClick={() => setActive(label)} className={`min-h-10 shrink-0 rounded-lg px-3 text-xs font-semibold ${active === label ? 'bg-primary text-primary-foreground' : 'border border-border bg-card text-muted-foreground hover:bg-secondary'}`} data-testid={`project-tool-tab-${label.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-')}`}>{label}</button>)}</nav>
    <Suspense fallback={<div role="status" className="skeleton h-48 rounded-2xl" />}>{children(active)}</Suspense>
  </div>;
}

export function ProjectCampaignTools() {
  return <ToolsFrame title="Campaign Management" labels={['Campaign setup & review', 'Official Airdrop Launchpad', 'Airdrop Calendar', 'Campaign Performance Report']}>{(active) => {
    if (active === 'Campaign setup & review') return <AdminProjectDeskPanel initialTab="campaigns" allowedTabs={['campaigns']} />;
    if (active === 'Official Airdrop Launchpad') return <OfficialCampaignAdmin showOfficialInformation={false} />;
    if (active === 'Airdrop Calendar') return <AdminCalendarPanel />;
    return <AdminCampaignReport />;
  }}</ToolsFrame>;
}

export function ProjectPublicationTools() {
  return <ToolsFrame title="Project Publication & Visibility" labels={['Visibility controls', 'Campaign discovery controls', 'Discovery settings']}>{(active) => {
    if (active === 'Visibility controls') return <AdminDiscoveryPanel view="project-controls" />;
    if (active === 'Campaign discovery controls') return <AdminDiscoveryPanel view="campaign-controls" />;
    return <AdminDiscoveryPanel view="settings" />;
  }}</ToolsFrame>;
}

export function ProjectRankingTools() {
  return <ToolsFrame title="Project Ranking & Ordering" labels={['Project ranking', 'Campaign order']}>{(active) => active === 'Project ranking' ? <AdminDiscoveryPanel view="ranking" /> : <AdminOperationsPanel activeTab="campaigns" />}</ToolsFrame>;
}
