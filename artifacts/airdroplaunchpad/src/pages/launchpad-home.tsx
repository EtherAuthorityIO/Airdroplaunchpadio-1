import { useState } from 'react';
import { Activity, ArrowRight, ArrowUpRight, BellRing, CalendarDays, Compass, FileSearch, ListChecks, Menu, Radar, ShieldCheck, X } from 'lucide-react';
import { Link } from 'wouter';
import { useUser } from '@/lib/app-auth';
import { BrandLogo } from '@/components/brand-mark';
import { HomeDiscovery } from '@/components/discovery';
import CommunityActivityStream from '@/components/community-activity-stream';
import DeferredAirdropCalendar from '@/components/deferred-airdrop-calendar';
import HomeAnalyticsSection, { HomeAnalyticsDetails } from '@/components/home-analytics-section';
import RunningNewsBar from '@/components/running-news-bar';
import TelegramLinks from '@/components/telegram-links';
import UserPanelHeaderActions from '@/components/user-panel-header-actions';
import UserAccountMenu from '@/components/user-account-menu';
import PublicFaqSection from '@/components/public-faq-section';
import type { RangeDays } from '@/components/platform-analytics';

const NAV = [
  { href: '/', label: 'Home', id: 'home' },
  { href: '/discover', label: 'Discover', id: 'discover' },
  { href: '/calendar', label: 'Calendar', id: 'calendar' },
  { href: '/#official-campaign-home', label: 'Official Campaign', id: 'official-campaign' },
  { href: '/community', label: 'Community', id: 'community' },
  { href: '/community-voting', label: 'Community Voting', id: 'community-voting' },
  { href: '/official-info', label: 'Official Info', id: 'official-info' },
  { href: '/about', label: 'About', id: 'about' },
  { href: '/stay-safe', label: 'Stay Safe', id: 'stay-safe' },
  { href: '/login?panel=project_desk', label: 'Project Desk', id: 'project-desk' },
];

function HomeHeader() {
  const [open, setOpen] = useState(false);
  const { user } = useUser();
  return <header className="home-header sticky top-0 z-40 border-b border-border/70 bg-background/85 backdrop-blur-md" data-testid="home-header">
    <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-5 py-3 sm:px-8">
      <Link href="/" className="flex shrink-0 items-center gap-3 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid="link-home-brand">
        <BrandLogo />
        <span className="sr-only">Airdrop Launchpad</span>
      </Link>
      <nav aria-label="Main navigation" className="hidden items-center gap-0.5 2xl:flex">
        {NAV.map((item) => <Link key={item.id} href={item.href} className="nav-link whitespace-nowrap rounded-lg px-2 py-2 text-xs font-semibold text-foreground/80 transition-colors hover:text-primary" data-testid={`link-header-${item.id}`}>{item.label}</Link>)}
        <Link href="/community" className="nav-link whitespace-nowrap rounded-lg px-2 py-2 text-xs font-semibold text-foreground/80 transition-colors hover:text-primary" data-testid="link-header-blog">Blog / Updates</Link>
      </nav>
      <div className="flex items-center gap-2">
        {user ? <><UserPanelHeaderActions pollWhileClosed={false} /><UserAccountMenu /></> : <>
          <TelegramLinks scope="home-header" />
          <Link href="/login" className="hidden min-h-10 items-center rounded-lg px-3 text-[13px] font-bold text-foreground hover:bg-secondary sm:inline-flex" data-testid="link-login">Log in</Link>
          <Link href="/sign-up" className="hidden min-h-10 items-center gap-1.5 rounded-lg bg-primary px-4 text-[13px] font-bold text-primary-foreground transition hover:bg-primary/90 sm:inline-flex" data-testid="link-register">Register<ArrowUpRight className="h-3.5 w-3.5" /></Link>
        </>}
        <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-controls="home-mobile-nav" aria-label={open ? 'Close menu' : 'Open menu'} className="grid h-10 w-10 place-items-center rounded-lg border border-border bg-card 2xl:hidden" data-testid="button-home-menu">{open ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}</button>
      </div>
    </div>
    {open && <nav id="home-mobile-nav" aria-label="Mobile navigation" className="mobile-nav border-t border-border/70 bg-background px-5 pb-4 pt-2 2xl:hidden">
      {NAV.map((item) => <Link key={item.id} href={item.href} onClick={() => setOpen(false)} className="flex min-h-11 items-center justify-between border-b border-border/50 text-sm font-semibold" data-testid={`link-mobile-${item.id}`}>{item.label}<ArrowRight className="h-4 w-4 text-muted-foreground" /></Link>)}
      <Link href="/community" onClick={() => setOpen(false)} className="flex min-h-11 items-center justify-between border-b border-border/50 text-sm font-semibold" data-testid="link-mobile-blog">Blog / Updates<ArrowRight className="h-4 w-4 text-muted-foreground" /></Link>
      {user ? <Link href="/panel/user" onClick={() => setOpen(false)} className="mt-3 flex min-h-11 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground" data-testid="link-mobile-user-dashboard">User Dashboard</Link>
        : <div className="mt-3 grid grid-cols-2 gap-2">
          <Link href="/login" onClick={() => setOpen(false)} className="flex min-h-11 items-center justify-center rounded-lg border border-border text-sm font-bold" data-testid="link-mobile-login">Log in</Link>
          <Link href="/sign-up" onClick={() => setOpen(false)} className="flex min-h-11 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground" data-testid="link-mobile-register">Register</Link>
        </div>}
    </nav>}
  </header>;
}

const STEPS = [
  { icon: Compass, title: 'Discover Projects', body: 'Explore upcoming, running, inactive, and completed airdrop campaigns.', href: '/discover', cta: 'Open discovery' },
  { icon: FileSearch, title: 'Explore Project Details', body: 'View project information, official websites, campaign dates, networks, and available opportunities.', href: '/discover', cta: 'Browse projects' },
  { icon: ListChecks, title: 'Participate in Tasks', body: 'Explore the tasks and participation requirements configured by each project.', href: '/login', cta: 'Log in to participate' },
  { icon: CalendarDays, title: 'Track Campaigns', body: 'Follow starting dates, ending dates, campaign status, and claim availability.', href: '/calendar', cta: 'View calendar' },
  { icon: BellRing, title: 'Stay Updated', body: 'Follow project announcements, platform news, and important updates.', href: '/community', cta: 'Community activity' },
];

const BENEFITS = [
  { icon: ShieldCheck, text: 'Explore project details, official links, networks, and available campaign information in one place.' },
  { icon: CalendarDays, text: 'Stay updated with upcoming, running, inactive, and completed airdrop campaigns.' },
  { icon: ListChecks, text: 'Find available campaign tasks, participation details, and project-specific opportunities.' },
  { icon: Activity, text: 'Discover community activity, project updates, and platform insights.' },
];

export default function LaunchpadHome() {
  const [days, setDays] = useState<RangeDays>(7);
  const [analyticsOpen, setAnalyticsOpen] = useState(false);
  return <div className="relative min-h-[100dvh] bg-background">
    <HomeHeader />
    <div className="mx-auto max-w-7xl px-5 sm:px-8" data-testid="home-running-news"><RunningNewsBar /></div>

    <main>
      <section className="hero-band relative mx-auto mt-4 max-w-[88rem] overflow-hidden text-[#eef3e4] sm:mx-4 sm:rounded-[2rem] xl:mx-auto" aria-labelledby="home-hero-title">
        <div className="hero-mesh pointer-events-none absolute inset-0" aria-hidden="true" />
        <div className="hero-grid pointer-events-none absolute inset-0" aria-hidden="true" />
        <div className="relative mx-auto grid max-w-7xl gap-10 px-5 pb-10 pt-10 sm:px-8 sm:pt-14 lg:grid-cols-[minmax(0,.92fr)_minmax(0,1.08fr)] lg:items-center lg:gap-12 lg:pb-14">
          <div className="rise">
            <p className="inline-flex max-w-full flex-wrap items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1.5 font-mono text-[10px] tracking-[.06em] text-[#bfdcc9]"><Radar className="h-3.5 w-3.5 shrink-0" /><span>By the crypto community, for the crypto community.</span></p>
            <h1 id="home-hero-title" className="font-display mt-5 max-w-[14ch] text-[2.6rem] font-bold leading-[1.02] tracking-[-.045em] sm:text-6xl xl:text-[4.25rem]">Discover Airdrops. Unlock Opportunities. Stay Ahead.</h1>
            <p className="mt-5 max-w-xl text-[15px] leading-7 text-[#c9dbd5]">Find promising crypto projects, explore airdrop opportunities, and stay informed at every stage.</p>
            <div className="mt-7 flex flex-wrap items-start gap-3">
              <Link href="/discover" className="cta-primary group inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#bfdcc9] px-5 text-sm font-bold text-[#223e44] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white" data-testid="link-hero-explore">Explore Airdrops<ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" /></Link>
              <Link href="/calendar" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/20 bg-white/5 px-5 text-sm font-bold transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white" data-testid="link-hero-calendar"><CalendarDays className="h-4 w-4" />View Airdrop Calendar</Link>
              <TelegramLinks variant="button" scope="hero" tone="dark" />
            </div>
            <ul className="mt-8 grid max-w-xl gap-2.5 text-[13px] leading-5 text-[#c9dbd5]">
              {BENEFITS.map(({ icon: Icon, text }) => <li key={text} className="flex items-start gap-3"><span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-lg border border-[#9fc0bb]/35 bg-white/[.04] text-[#bfdcc9]"><Icon className="h-3.5 w-3.5" aria-hidden="true" /></span><span>{text}</span></li>)}
            </ul>
          </div>
          <div className="rise" style={{ animationDelay: '120ms' }}><HomeAnalyticsSection open={analyticsOpen} onToggle={() => setAnalyticsOpen((value) => !value)} /></div>
        </div>
      </section>
      <div data-testid="home-analytics-details-region">
        <HomeAnalyticsDetails open={analyticsOpen} days={days} onDaysChange={setDays} />
      </div>

      <section className="mx-auto max-w-7xl px-5 pt-10 sm:px-8 sm:pt-14" aria-label="Official campaign and approved project discovery" data-testid="home-campaign-discovery">
        <HomeDiscovery />
      </section>

      <section className="mx-auto max-w-7xl px-5 py-14 sm:px-8 sm:py-20" aria-labelledby="how-title" data-testid="section-how-it-works">
        <div className="grid gap-4 lg:grid-cols-[minmax(0,.7fr)_minmax(0,1.3fr)] lg:items-end">
          <div><p className="font-mono text-[10px] uppercase tracking-[.18em] text-primary">How Airdrop Launchpad works</p><h2 id="how-title" className="font-display mt-3 text-3xl font-bold leading-tight sm:text-4xl">Five steps from first look to final claim check.</h2></div>
          <p className="max-w-xl text-sm leading-6 text-muted-foreground lg:justify-self-end">We organise what projects publish. Participation requirements, dates and claim availability come from each project’s configuration; nothing is promised on their behalf.</p>
        </div>
        <ol className="steps-rail mt-10 grid gap-3 md:grid-cols-5">
          {STEPS.map((step, index) => <li key={step.title} className="step-card group relative flex flex-col rounded-2xl border border-card-border bg-card p-5" data-testid={`card-step-${index + 1}`}>
            <div className="flex items-center justify-between"><span className="grid h-11 w-11 place-items-center rounded-xl bg-primary/10 text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground"><step.icon className="h-5 w-5" /></span><span className="font-mono text-[11px] font-semibold text-muted-foreground">Step {index + 1}</span></div>
            <h3 className="font-display mt-5 text-lg font-bold leading-tight">{step.title}</h3>
            <p className="mt-2 flex-1 text-[13px] leading-6 text-muted-foreground">{step.body}</p>
            <Link href={step.href} className="mt-4 inline-flex items-center gap-1 text-xs font-bold text-primary underline-offset-4 hover:underline" data-testid={`link-step-${index + 1}`}>{step.cta}<ArrowRight className="h-3.5 w-3.5" /></Link>
          </li>)}
        </ol>
      </section>

      <div className="mx-auto max-w-7xl space-y-14 px-5 pb-16 pt-14 sm:px-8" id="explore">
        <DeferredAirdropCalendar id="home-calendar" />
        <CommunityActivityStream />
        <section className="join-cta relative overflow-hidden rounded-[1.75rem] bg-[#17302f] p-7 text-[#eef3e4] sm:p-10" data-testid="section-join-telegram">
          <div className="hero-grid pointer-events-none absolute inset-0 opacity-60" aria-hidden="true" />
          <div className="relative flex flex-wrap items-center justify-between gap-6">
            <div className="max-w-xl"><p className="font-mono text-[10px] uppercase tracking-[.18em] text-[#bfdcc9]">Community</p><h2 className="font-display mt-2 text-3xl font-bold">Hear about new listings first.</h2><p className="mt-2 text-sm leading-6 text-[#c9dbd5]">Announcements and platform news are posted to our official Telegram. Links are managed by the Airdrop Launchpad team.</p></div>
            <div className="flex flex-wrap items-start gap-3">
              <TelegramLinks variant="button" scope="cta" tone="dark" />
              <Link href="/login?panel=project_desk" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/20 px-5 text-sm font-bold hover:bg-white/10" data-testid="link-project-listing">Apply for Project Desk<ArrowUpRight className="h-4 w-4" /></Link>
            </div>
          </div>
        </section>
        <PublicFaqSection />
      </div>
    </main>
  </div>;
}
