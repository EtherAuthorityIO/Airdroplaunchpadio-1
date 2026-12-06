import { ArrowRight, ArrowUpRight, Compass, FileCheck2, Layers3, ShieldCheck, UsersRound } from 'lucide-react';
import { Link } from 'wouter';
import { BrandLogo } from '@/components/brand-mark';
import PublicFaqSection from '@/components/public-faq-section';

const USER_STEPS = [
  'Register and explore available projects.',
  'Review project details, eligibility rules, and campaign requirements.',
  'Take part in the listed tasks and follow campaign updates.',
  'When rewards are available, use the project’s official claim instructions.',
];

const OWNER_STEPS = [
  'Submit project information through Get Listed.',
  'Provide campaign details and select an available campaign option.',
  'Complete the platform review and approval process.',
  'After approval, launch and manage campaign information.',
];

export default function AboutPage() {
  return (
    <div className="min-h-[100dvh] bg-background text-foreground" data-testid="page-about">
      <header className="sticky top-0 z-40 border-b border-border/70 bg-background/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-3 sm:px-8">
          <Link href="/" aria-label="Airdrop Launchpad home" className="rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid="link-about-brand"><BrandLogo /></Link>
          <nav aria-label="Site navigation" className="flex flex-wrap items-center gap-1">
            <Link href="/discover" className="rounded-lg px-3 py-2 text-xs font-semibold text-foreground/75 hover:bg-secondary" data-testid="link-about-discover">Discover</Link>
            <Link href="/calendar" className="rounded-lg px-3 py-2 text-xs font-semibold text-foreground/75 hover:bg-secondary" data-testid="link-about-calendar">Calendar</Link>
            <Link href="/about" aria-current="page" className="rounded-lg bg-primary/10 px-3 py-2 text-xs font-bold text-primary" data-testid="link-about-current">About</Link>
            <Link href="/login" className="rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary" data-testid="link-about-account">Account</Link>
          </nav>
        </div>
      </header>

      <main>
        <section className="hero-band relative mx-auto mt-5 max-w-[88rem] overflow-hidden text-[#eef3e4] sm:mx-4 sm:rounded-[2rem]" aria-labelledby="about-title" data-testid="section-about-hero">
          <div className="hero-mesh pointer-events-none absolute inset-0" aria-hidden="true" />
          <div className="hero-grid pointer-events-none absolute inset-0" aria-hidden="true" />
          <div className="relative mx-auto grid max-w-7xl gap-9 px-5 py-10 sm:px-8 sm:py-14 lg:grid-cols-[1.2fr_.8fr] lg:items-end lg:gap-14">
            <div className="rise">
              <p className="inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-[.18em] text-[#d9dc7a]"><UsersRound className="h-4 w-4" aria-hidden="true" />A community-driven Web3 platform</p>
              <h1 id="about-title" className="font-display mt-5 max-w-4xl text-4xl font-bold leading-[1.04] tracking-[-.045em] sm:text-6xl lg:text-7xl" data-testid="heading-about">
                A clearer way to find your place in Web3.
              </h1>
              <p className="mt-5 max-w-2xl text-base font-semibold leading-7 text-[#d9dc7a] sm:text-lg" data-testid="text-about-tagline">By the Crypto Community, For the Crypto Community.</p>
              <p className="mt-4 max-w-2xl text-sm leading-7 text-[#c9dbd5] sm:text-base">
                Airdrop Launchpad connects crypto users, airdrop participants, blockchain projects, and token communities in one place. We bring campaign discovery, participation, and project information together so the process can be more organized, accessible, and transparent.
              </p>
              <div className="mt-7 flex flex-wrap gap-3">
                <Link href="/discover" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#CED14E] px-5 text-sm font-bold text-[#17302f] transition hover:bg-[#d9dc7a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white" data-testid="link-about-explore">Explore projects<ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
                <Link href="/login?panel=project_desk" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/20 bg-white/5 px-5 text-sm font-bold transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white" data-testid="link-about-project-desk">For project owners<ArrowUpRight className="h-4 w-4" aria-hidden="true" /></Link>
              </div>
            </div>
            <aside className="relative overflow-hidden rounded-2xl border border-white/15 bg-white/[.06] p-5 backdrop-blur-sm sm:p-6" aria-label="Platform purpose">
              <p className="font-mono text-[10px] uppercase tracking-[.16em] text-[#9fd0c4]">The idea</p>
              <p className="font-display mt-4 text-2xl font-bold leading-tight sm:text-3xl">A shared place to discover, participate, and connect.</p>
              <div className="mt-6 flex items-start gap-3 border-t border-white/15 pt-5 text-sm leading-6 text-[#c9dbd5]">
                <ShieldCheck className="mt-1 h-4 w-4 shrink-0 text-[#d9dc7a]" aria-hidden="true" />
                <span>Campaigns and participation conditions are project-specific. Participation does not guarantee tokens, rewards, or financial returns.</span>
              </div>
            </aside>
          </div>
        </section>

        <section className="mx-auto grid max-w-7xl gap-8 px-5 py-14 sm:px-8 sm:py-20 lg:grid-cols-[.78fr_1.22fr] lg:gap-16" aria-labelledby="why-title" data-testid="section-about-why">
          <header className="lg:sticky lg:top-28 lg:self-start">
            <p className="font-mono text-[10px] uppercase tracking-[.18em] text-primary">Why Airdrop Launchpad</p>
            <h2 id="why-title" className="font-display mt-3 text-3xl font-bold leading-tight sm:text-4xl">Less searching. More context.</h2>
          </header>
          <div className="max-w-3xl space-y-5 text-sm leading-7 text-muted-foreground sm:text-base">
            <p>The crypto ecosystem moves quickly, but finding genuine campaign information and active communities can mean searching across websites, social channels, Telegram groups, and project platforms.</p>
            <p>Project owners also need ways to introduce their work, reach relevant audiences, and organize campaign participation. Airdrop Launchpad brings these activities together in a community-driven platform—giving users one place to explore opportunities and projects a way to connect with the crypto community.</p>
            <div className="grid gap-3 pt-2 sm:grid-cols-2">
              <div className="rounded-2xl border border-card-border bg-card p-5">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary/10 text-primary"><Compass className="h-5 w-5" aria-hidden="true" /></span>
                <h3 className="font-display mt-4 text-lg font-bold text-foreground">For participants</h3>
                <p className="mt-2 text-sm leading-6">Explore campaign status, Testnet and Mainnet opportunities, project details, dates, requirements, and updates in one place.</p>
              </div>
              <div className="rounded-2xl border border-card-border bg-card p-5">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-accent text-accent-foreground"><Layers3 className="h-5 w-5" aria-hidden="true" /></span>
                <h3 className="font-display mt-4 text-lg font-bold text-foreground">For project owners</h3>
                <p className="mt-2 text-sm leading-6">Introduce a project, share campaign information, and invite participation through a structured review and campaign process.</p>
              </div>
            </div>
          </div>
        </section>

        <section className="border-y border-border/70 bg-secondary/35" aria-labelledby="workflow-title" data-testid="section-about-workflows">
          <div className="mx-auto max-w-7xl px-5 py-14 sm:px-8 sm:py-20">
            <div className="max-w-2xl">
              <p className="font-mono text-[10px] uppercase tracking-[.18em] text-primary">A shared campaign system</p>
              <h2 id="workflow-title" className="font-display mt-3 text-3xl font-bold leading-tight sm:text-4xl">Two sides, one community.</h2>
              <p className="mt-3 text-sm leading-6 text-muted-foreground">The details and requirements of each campaign are set by its project. Here is how the platform brings participants and owners together.</p>
            </div>
            <div className="mt-9 grid gap-4 lg:grid-cols-2">
              <WorkflowPanel number="01" title="For users" intro="A straightforward path from discovery to project-led claim instructions." steps={USER_STEPS} testId="workflow-users" />
              <WorkflowPanel number="02" title="For project owners" intro="A review-led process for sharing campaign information with interested communities." steps={OWNER_STEPS} testId="workflow-owners" />
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-7xl px-5 py-14 sm:px-8 sm:py-20" aria-labelledby="benefits-title" data-testid="section-about-benefits">
          <div className="grid gap-8 lg:grid-cols-[.72fr_1.28fr] lg:items-start lg:gap-14">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[.18em] text-primary">Built around participation</p>
              <h2 id="benefits-title" className="font-display mt-3 text-3xl font-bold leading-tight sm:text-4xl">Useful context for every step.</h2>
              <p className="mt-3 text-sm leading-6 text-muted-foreground">User registration is free. Individual campaigns may have their own eligibility criteria, requirements, and conditions.</p>
            </div>
            <ul className="grid gap-3 sm:grid-cols-2">
              {[
                'Explore upcoming, running, inactive, and completed campaigns.',
                'Find Testnet and Mainnet campaigns and review project details.',
                'Check campaign dates and participation requirements before taking part.',
                'Track participation and claim-related updates when available.',
                'Explore community ratings, feedback, or voting information where available.',
                'Follow airdrop alerts and platform updates through available channels.',
              ].map((benefit, index) => <li key={benefit} className="flex items-start gap-3 rounded-xl border border-card-border bg-card p-4 text-sm leading-6" data-testid={`item-about-benefit-${index + 1}`}>
                <span className="mt-1 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-primary/10 font-mono text-[9px] font-semibold text-primary">{String(index + 1).padStart(2, '0')}</span>
                <span>{benefit}</span>
              </li>)}
            </ul>
          </div>
        </section>

        <section className="mx-auto grid max-w-7xl gap-8 px-5 py-14 sm:px-8 sm:py-20 lg:grid-cols-[1fr_1fr] lg:items-center" aria-labelledby="vision-title" data-testid="section-about-vision">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[.18em] text-primary">Our vision</p>
            <h2 id="vision-title" className="font-display mt-3 max-w-xl text-3xl font-bold leading-tight sm:text-4xl">A Web3 ecosystem built with the community, not just for it.</h2>
          </div>
          <div className="rounded-2xl border border-card-border bg-card p-6 sm:p-8">
            <FileCheck2 className="h-6 w-6 text-primary" aria-hidden="true" />
            <p className="mt-4 text-sm leading-7 text-muted-foreground sm:text-base">We believe the future of Web3 should be built with community participation, accessible information, and meaningful connections between projects and users. Our aim is to bring airdrop discovery, campaign participation, project promotion, and community engagement together in one ecosystem.</p>
            <p className="font-display mt-5 border-t border-border pt-5 text-lg font-bold leading-7 sm:text-xl">By the Crypto Community, For the Crypto Community.</p>
          </div>
        </section>

        <section className="mx-auto max-w-7xl px-5 pb-8 sm:px-8" aria-labelledby="risk-title" data-testid="section-about-risk">
          <div className="flex flex-col gap-4 rounded-2xl border border-[#d7c18a] bg-[#f4efdf] p-5 text-[#3f3a2c] sm:flex-row sm:items-start sm:p-6">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#725e2b]" aria-hidden="true" />
            <div><h2 id="risk-title" className="font-display text-lg font-bold">Participation is not a promise of reward.</h2><p className="mt-1 max-w-4xl text-sm leading-6">Airdrop Launchpad is a discovery, marketing, and community participation platform. It does not guarantee token allocation, airdrop rewards, token value, investment returns, or profits. Each project and campaign has its own conditions and risks. Review official project information and do your own research before participating.</p></div>
          </div>
        </section>

        <PublicFaqSection />
      </main>
    </div>
  );
}

function WorkflowPanel({ number, title, intro, steps, testId }: { number: string; title: string; intro: string; steps: string[]; testId: string }) {
  return (
    <section className="rounded-2xl border border-card-border bg-card p-5 shadow-sm sm:p-7" data-testid={testId}>
      <div className="flex items-start justify-between gap-4 border-b border-border/70 pb-5">
        <div><p className="font-mono text-[10px] uppercase tracking-[.16em] text-primary">{number} / workflow</p><h3 className="font-display mt-2 text-2xl font-bold">{title}</h3><p className="mt-2 text-sm leading-6 text-muted-foreground">{intro}</p></div>
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><UsersRound className="h-5 w-5" aria-hidden="true" /></span>
      </div>
      <ol className="mt-5 space-y-4">
        {steps.map((step, index) => <li key={step} className="flex items-start gap-3 text-sm leading-6">
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-border bg-background font-mono text-[10px] font-semibold text-primary">{String(index + 1).padStart(2, '0')}</span>
          <span className="pt-0.5">{step}</span>
        </li>)}
      </ol>
    </section>
  );
}
