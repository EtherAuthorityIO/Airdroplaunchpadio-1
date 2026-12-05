import { ArrowUpRight, Compass, ShieldCheck } from 'lucide-react';
import { Link } from 'wouter';
import { BrandLogo } from '@/components/brand-mark';
import { HomeDiscovery } from '@/components/discovery';
import CommunityActivityStream from '@/components/community-activity-stream';
import AirdropCalendar from '@/components/airdrop-calendar';
import PublicFooter from '@/components/public-footer';

export default function LaunchpadHome() {
  return <div className="relative min-h-[100dvh] overflow-hidden bg-background">
    <div className="pointer-events-none absolute inset-x-0 top-0 h-[560px] grid-field" aria-hidden="true" />
    <header className="relative mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-3 gap-y-3 px-5 py-5 sm:px-8">
      <Link href="/" className="flex items-center gap-3 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid="link-home-brand">
        <BrandLogo />
        <span className="sr-only">Airdrop Launchpad</span>
      </Link>
      <nav aria-label="Main navigation" className="flex min-w-0 flex-wrap items-center justify-end gap-2 sm:gap-3">
        <Link href="/calendar" data-testid="link-header-calendar" className="rounded-lg px-3 py-2.5 text-xs font-bold text-primary transition hover:bg-primary/5">Airdrop Calendar</Link>
        <Link href="/login?panel=project_desk" data-testid="link-submit-campaign" className="hidden rounded-lg border border-border bg-card px-3.5 py-2.5 text-xs font-semibold transition hover:bg-secondary sm:inline-flex">Project Desk</Link>
        <Link href="/login" data-testid="link-login" className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-primary px-3.5 py-2.5 sm:px-4 text-xs font-bold text-primary-foreground transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Enter User Panel<ArrowUpRight className="h-4 w-4" /></Link>
      </nav>
    </header>
    <main className="relative mx-auto max-w-7xl px-5 pb-16 sm:px-8">
      <section className="grid gap-6 border-b border-border/80 pb-8 pt-8 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end sm:pb-10 sm:pt-12">
        <div className="rise">
          <p className="inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-[.2em] text-primary"><Compass className="h-4 w-4" />Airdrop discovery / international</p>
          <h1 className="font-display mt-4 max-w-3xl text-4xl font-extrabold leading-[1.04] tracking-[-.045em] sm:text-6xl">Find the drop.<br /><span className="text-primary">Know what’s real.</span></h1>
          <p className="mt-4 max-w-2xl text-sm leading-6 text-muted-foreground sm:text-base sm:leading-7">Explore the permanent Airdrop Launchpad campaign and approved live listings from project owners. Campaign details are shown as configured, not inferred.</p>
        </div>
        <div className="flex max-w-xs items-start gap-3 rounded-xl border border-primary/15 bg-card/85 p-4 text-xs leading-5 text-muted-foreground">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <p>Official ALC stays pinned above owner listings. Admin controls determine its live or paused state.</p>
        </div>
      </section>
      <HomeDiscovery />
      <AirdropCalendar id="home-calendar" />
      <CommunityActivityStream />
    </main>
    <div className="relative mx-auto max-w-7xl px-5 sm:px-8">
      <div className="flex justify-end pb-4"><Link href="/login?panel=project_desk" data-testid="link-project-listing" className="font-semibold text-primary underline-offset-4 hover:underline">Apply for Project Desk</Link></div>
      <PublicFooter />
    </div>
  </div>;
}
