import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, Menu, X } from 'lucide-react';
import type { AdminOperationsTab } from '@/components/admin-operations-panel';
import { AdminGuidance } from '@/components/admin-guidance';
import { ProjectCampaignTools, ProjectPublicationTools, ProjectRankingTools } from '@/components/admin-project-tools';

const AdminOperationsPanel = lazy(() => import('@/components/admin-operations-panel'));
const OfficialInformationAdmin = lazy(() => import('@/components/official-information-admin'));
const AdminBlockchainPanel = lazy(() => import('@/components/admin-blockchain-panel'));
const AdminCommunityActivityPanel = lazy(() => import('@/components/admin-community-activity-panel'));
const AdminEmailPanel = lazy(() => import('@/components/admin-email-panel'));
const AdminTelegramOnboardingPanel = lazy(() => import('@/components/admin-telegram-onboarding-panel'));

type AdminMenuId =
  | 'overview' | 'reporting'
  | 'project-overview' | 'project-listing-requests' | 'project-verification' | 'all-projects' | 'project-information' | 'project-campaign-management' | 'project-visibility' | 'public-ranking' | 'project-activity'
  | 'users' | 'telegram-onboarding' | 'support'
  | 'official-information' | 'official-content' | 'announcements' | 'running-news' | 'footer' | 'blog'
  | 'email' | 'newsletter' | 'browser-push' | 'community-activity'
  | 'safety-guide' | 'safety-reports'
  | 'blockchain' | 'activity' | 'community-voting';

type AdminMenuGroup = {
  id: string;
  title: string;
  items: { id: AdminMenuId; label: string }[];
};

const menuGroups: AdminMenuGroup[] = [
  {
    id: 'dashboard',
    title: 'Dashboard & Reporting',
    items: [
      { id: 'overview', label: 'Admin Overview' },
      { id: 'reporting', label: 'Platform Analytics' },
    ],
  },
  {
    id: 'project-management',
    title: 'Project Management',
    items: [
      { id: 'project-overview', label: 'Project Overview' },
      { id: 'project-listing-requests', label: 'Project Listing Requests' },
      { id: 'project-verification', label: 'Project Verification & Approval' },
      { id: 'all-projects', label: 'All Projects' },
      { id: 'project-information', label: 'Project Information & Documents' },
      { id: 'project-campaign-management', label: 'Campaign Management' },
      { id: 'project-visibility', label: 'Project Publication & Visibility' },
      { id: 'public-ranking', label: 'Project Ranking & Ordering' },
      { id: 'project-activity', label: 'Project Activity & History' },
    ],
  },
  {
    id: 'accounts',
    title: 'Accounts & Support',
    items: [
      { id: 'users', label: 'User Accounts & Roles' },
      { id: 'telegram-onboarding', label: 'Community & Onboarding' },
      { id: 'support', label: 'Support Queue' },
    ],
  },
  {
    id: 'content',
    title: 'Content & Publishing',
    items: [
      { id: 'official-information', label: 'Official Information CMS' },
      { id: 'official-content', label: 'Official Accounts & FAQs' },
      { id: 'announcements', label: 'Dashboard Announcements' },
      { id: 'running-news', label: 'Running News Bar' },
      { id: 'footer', label: 'Public Footer Settings' },
      { id: 'blog', label: 'Blog Management' },
    ],
  },
  {
    id: 'engagement',
    title: 'Messaging & Engagement',
    items: [
      { id: 'email', label: 'Email & Recipients' },
      { id: 'newsletter', label: 'Newsletter Management' },
      { id: 'browser-push', label: 'Browser Push Notifications' },
      { id: 'community-activity', label: 'Public Activity Pop-ups' },
    ],
  },
  {
    id: 'safety',
    title: 'Trust & Safety',
    items: [
      { id: 'safety-guide', label: 'Safety Guide' },
      { id: 'safety-reports', label: 'Safety Reports' },
    ],
  },
  {
    id: 'platform',
    title: 'Platform Configuration & Audit',
    items: [
      { id: 'blockchain', label: 'Supported Network Catalog' },
      { id: 'community-voting', label: 'Community Voting' },
      { id: 'activity', label: 'Administrator Activity' },
    ],
  },
];

const operationTabByMenuId: Partial<Record<AdminMenuId, AdminOperationsTab>> = {
  overview: 'overview',
  reporting: 'reporting',
  users: 'users',
  support: 'support',
  announcements: 'announcements',
  footer: 'footer',
  'official-content': 'official-content',
  'running-news': 'running-news',
  newsletter: 'newsletter',
  blog: 'blog',
  'browser-push': 'browser-push',
  'safety-guide': 'safety-guide',
  'safety-reports': 'safety-reports',
};

const allMenuIds = menuGroups.flatMap((group) => group.items.map((item) => item.id));
const legacyMenuAliases: Record<string, AdminMenuId> = {
  'project-desk': 'project-listing-requests',
  'discovery-overview': 'project-overview',
  'discovery-settings': 'project-visibility',
  'campaign-discovery': 'project-visibility',
  'campaign-order': 'public-ranking',
  'official-campaign': 'project-campaign-management',
  calendar: 'project-campaign-management',
  'campaign-report': 'project-campaign-management',
};
const operationMenuIds = Object.keys(operationTabByMenuId) as AdminMenuId[];
const standaloneMenuIds = allMenuIds.filter((id) => !operationMenuIds.includes(id));
const AdminProjectOverview = lazy(() => import('@/components/admin-project-overview'));
const AdminAllProjects = lazy(() => import('@/components/admin-all-projects'));
const AdminProjectDeskPanel = lazy(() => import('@/components/admin-project-desk-panel'));
const AdminActivityFeed = lazy(() => import('@/components/admin-activity-feed'));
const AdminCommunityVoting = lazy(() => import('@/components/admin-community-voting'));

function LoadingAdminSection() {
  return <div role="status" className="rounded-2xl border border-card-border bg-card p-6 text-sm text-muted-foreground">Loading Admin section…</div>;
}

function StandaloneAdminSection({ id }: { id: AdminMenuId }): ReactNode {
  switch (id) {
    case 'project-listing-requests':
      return <AdminProjectDeskPanel initialTab="projects" allowedTabs={['projects', 'access']} initialProjectStatus="review_pending" />;
    case 'project-verification':
      return <AdminAllProjects initialTab="documents" />;
    case 'project-overview':
      return <AdminProjectOverview />;
    case 'all-projects':
      return <AdminAllProjects />;
    case 'project-information':
      return <AdminAllProjects initialTab="information" />;
    case 'project-campaign-management':
      return <ProjectCampaignTools />;
    case 'project-visibility':
      return <ProjectPublicationTools />;
    case 'public-ranking':
      return <ProjectRankingTools />;
    case 'project-activity':
      return <AdminActivityFeed projectSelector />;
    case 'official-information':
      return <OfficialInformationAdmin />;
    case 'community-activity':
      return <AdminCommunityActivityPanel />;
    case 'telegram-onboarding':
      return <AdminTelegramOnboardingPanel />;
    case 'blockchain':
      return <AdminBlockchainPanel />;
    case 'email':
      return <AdminEmailPanel showActivityFeed={false} />;
    case 'activity':
      return <AdminActivityFeed />;
    case 'community-voting':
      return <AdminCommunityVoting />;
    default:
      return null;
  }
}

export default function AdminPanelNavigation() {
  const [selectedId, setSelectedId] = useState<AdminMenuId>('overview');
  const [operationsTab, setOperationsTab] = useState<AdminOperationsTab>('overview');
  const [operationsVisited, setOperationsVisited] = useState(true);
  const [visitedStandalone, setVisitedStandalone] = useState<Set<AdminMenuId>>(() => new Set());
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(() => new Set(menuGroups.map((group) => group.id)));
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const mobileMenuButton = useRef<HTMLButtonElement>(null);
  const mobileCloseButton = useRef<HTMLButtonElement>(null);
  const drawerWasOpen = useRef(false);

  const activeItem = useMemo(
    () => menuGroups.flatMap((group) => group.items).find((item) => item.id === selectedId),
    [selectedId],
  );
  const operationsSelected = operationMenuIds.includes(selectedId);

  useEffect(() => {
    if (!mobileMenuOpen) {
      if (drawerWasOpen.current) mobileMenuButton.current?.focus();
      drawerWasOpen.current = false;
      return;
    }

    drawerWasOpen.current = true;
    mobileCloseButton.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [mobileMenuOpen]);

  const selectMenuItem = (id: AdminMenuId) => {
    setSelectedId(id);
    if (id in operationTabByMenuId) {
      setOperationsVisited(true);
      setOperationsTab(operationTabByMenuId[id]!);
    } else {
      setVisitedStandalone((current) => new Set(current).add(id));
    }
    setMobileMenuOpen(false);
  };

  useEffect(() => {
    const selectSection = (event: Event) => {
      const requestedId = (event as CustomEvent<string>).detail;
      const id = legacyMenuAliases[requestedId] ?? requestedId as AdminMenuId;
      if (allMenuIds.includes(id)) selectMenuItem(id);
    };
    window.addEventListener('admin:select-section', selectSection);
    return () => window.removeEventListener('admin:select-section', selectSection);
  }, []);

  const toggleGroup = (id: string) => {
    setExpandedGroups((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const renderNavigation = (layout: 'desktop' | 'mobile') => (
    <nav aria-label="Admin sections" className="space-y-2" data-testid={`admin-navigation-${layout}`}>
      {menuGroups.map((group) => {
        const expanded = expandedGroups.has(group.id);
        return (
          <section key={group.id} className="overflow-hidden rounded-xl border border-border/70 bg-card" data-testid={`admin-menu-group-${group.id}-${layout}`}>
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => toggleGroup(group.id)}
              className="flex min-h-11 w-full items-center justify-between gap-3 px-3 text-left text-xs font-bold text-foreground hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              data-testid={`admin-menu-toggle-${group.id}-${layout}`}
            >
              <span>{group.title}</span>
              <ChevronDown className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${expanded ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>
            {expanded && (
              <div className="space-y-1 border-t border-border/60 p-2">
                {group.items.map((item) => {
                  const selected = selectedId === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-current={selected ? 'page' : undefined}
                      onClick={() => selectMenuItem(item.id)}
                      className={`flex min-h-10 w-full items-center rounded-lg px-3 py-2 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${selected ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-secondary hover:text-foreground'}`}
                      data-testid={`admin-menu-item-${item.id}-${layout}`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}
    </nav>
  );

  return (
    <section className="mt-8" data-testid="admin-panel-navigation">
      <AdminGuidance
        purpose="Choose a workspace area to open its existing Admin tools."
        scope="Project management groups existing project, campaign, publication and reporting controls; owner-access requests remain separate from listing approval."
        confirm="Selection opens that module. On mobile, the drawer closes after selection."
        className="mb-4"
      />
      <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-border/70 bg-background/60 p-3 lg:hidden">
        <div className="min-w-0">
          <p className="font-mono text-[9px] uppercase tracking-[.14em] text-muted-foreground">Current section</p>
          <p className="truncate text-sm font-semibold">{activeItem?.label ?? 'Admin Overview'}</p>
        </div>
        <button
          ref={mobileMenuButton}
          type="button"
          aria-expanded={mobileMenuOpen}
          aria-controls="admin-mobile-navigation-drawer"
          onClick={() => setMobileMenuOpen(true)}
          className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground"
          data-testid="button-open-admin-menu"
        >
          <Menu className="h-4 w-4" aria-hidden="true" />
          Menu
        </button>
      </div>

      <div className="grid gap-5 lg:grid-cols-[16rem_minmax(0,1fr)]">
        <aside className="hidden self-start lg:sticky lg:top-5 lg:block lg:max-h-[calc(100dvh-2.5rem)] lg:overflow-y-auto" aria-label="Admin sidebar">
          <div className="mb-3 rounded-xl border border-border/70 bg-background/60 px-3 py-3">
            <p className="font-mono text-[9px] uppercase tracking-[.14em] text-primary">Airdrop Launchpad</p>
            <p className="mt-1 text-sm font-bold">Admin Center</p>
          </div>
          {renderNavigation('desktop')}
        </aside>

        <div className="min-w-0" data-testid="admin-section-content">
          {operationsVisited && (
            <div hidden={!operationsSelected} data-testid="admin-visited-operations">
              <Suspense fallback={<LoadingAdminSection />}>
                <AdminOperationsPanel activeTab={operationsTab} />
              </Suspense>
            </div>
          )}
        {standaloneMenuIds.map((id) => visitedStandalone.has(id) && (
            <div key={id} hidden={selectedId !== id} data-testid={`admin-visited-${id}`}>
              <Suspense fallback={<LoadingAdminSection />}>
                <StandaloneAdminSection id={id} />
              </Suspense>
            </div>
          ))}
        </div>
      </div>

      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/45 lg:hidden"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <div
            id="admin-mobile-navigation-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Admin navigation"
            className="absolute inset-y-0 left-0 flex w-[min(22rem,88vw)] flex-col overflow-hidden border-r border-card-border bg-background shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3 border-b border-border/70 p-4">
              <div>
                <p className="font-mono text-[9px] uppercase tracking-[.14em] text-primary">Airdrop Launchpad</p>
                <p className="mt-1 text-sm font-bold">Admin Center</p>
              </div>
              <button
                ref={mobileCloseButton}
                type="button"
                aria-label="Close Admin menu"
                onClick={() => setMobileMenuOpen(false)}
                className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-border hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                data-testid="button-close-admin-menu"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3">
              {renderNavigation('mobile')}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
