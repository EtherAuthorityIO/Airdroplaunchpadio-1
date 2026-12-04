import { useState } from 'react';
import { ArrowRight, ArrowUpRight, Check, CircleUserRound, LockKeyhole, ShieldCheck, Sparkles, UsersRound } from 'lucide-react';
import { Link } from 'wouter';

type Panel = 'user' | 'owner' | 'admin';

interface LoginPageProps {
  onSelectPanel: (panel: Panel) => void;
  preferredPanel?: Panel | null;
}

const panels: {
  id: Panel;
  label: string;
  description: string;
  detail: string;
  icon: typeof UsersRound;
  accent: string;
}[] = [
  {
    id: 'user',
    label: 'User Panel',
    description: 'Find campaigns, track your participation, and manage your rewards.',
    detail: 'For airdrop participants',
    icon: UsersRound,
    accent: 'from-teal-500/15 to-cyan-400/5 text-teal-800',
  },
  {
    id: 'owner',
    label: 'Project Desk',
    description: 'Launch a campaign and build a community around your project.',
    detail: 'For project teams',
    icon: Sparkles,
    accent: 'from-amber-400/20 to-orange-300/5 text-amber-800',
  },
  {
    id: 'admin',
    label: 'Admin Panel',
    description: 'Oversee platform operations, campaigns, and participant support.',
    detail: 'For platform administrators',
    icon: ShieldCheck,
    accent: 'from-indigo-500/15 to-sky-400/5 text-indigo-800',
  },
];

export default function LoginPage({ onSelectPanel, preferredPanel = null }: LoginPageProps) {
  const [selectedPanel, setSelectedPanel] = useState<Panel | null>(preferredPanel);

  const choosePanel = (panel: Panel) => {
    setSelectedPanel(panel);
    onSelectPanel(panel);
  };

  return (
    <div className="relative isolate min-h-[100dvh] overflow-hidden bg-background text-foreground">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[560px] grid-field opacity-70"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-40 top-24 -z-10 h-[440px] w-[440px] rounded-full border border-primary/10"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-24 top-40 -z-10 h-[310px] w-[310px] rounded-full border border-primary/10"
      />

      <header className="mx-auto flex w-full max-w-7xl items-center justify-between px-5 py-5 sm:px-8 sm:py-7">
        <Link href="/" className="flex items-center gap-3" data-testid="link-brand-home">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary text-primary-foreground shadow-sm">
            <span className="relative block h-[18px] w-[18px] rotate-45 rounded-[5px] border-2 border-current" aria-hidden="true">
              <span className="absolute -bottom-1 -left-1 h-[10px] w-[10px] rounded-[3px] border-2 border-current bg-primary" />
            </span>
          </span>
          <span className="font-display text-[17px] font-extrabold tracking-tight sm:text-lg">
            Airdrop <span className="text-primary">Launchpad</span>
          </span>
        </Link>
        <div className="hidden items-center gap-2 rounded-full border border-border/80 bg-card/75 px-3.5 py-2 text-xs font-medium text-muted-foreground sm:flex" data-testid="text-secure-access">
          <LockKeyhole className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
          Managed account access
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-7xl flex-col px-5 pb-10 sm:px-8">
        <section className="mx-auto w-full max-w-5xl pt-10 sm:pt-16 lg:pt-[76px]" aria-labelledby="login-heading">
          <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-primary/15 bg-secondary/80 px-3.5 py-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-secondary-foreground sm:text-[11px]" data-testid="text-platform-access">
            <span className="relative flex h-2 w-2" aria-hidden="true">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-30" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-primary" />
            </span>
            One account · three ways in
          </div>

          <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_240px] lg:items-end">
            <div className="rise">
              <h1 id="login-heading" className="font-display max-w-3xl text-[2.65rem] font-extrabold leading-[1.02] tracking-[-0.045em] sm:text-6xl lg:text-[4.35rem]" data-testid="heading-choose-panel">
                Good things start
                <br className="hidden sm:block" /> with the <span className="text-primary">right panel.</span>
              </h1>
              <p className="mt-5 max-w-2xl text-base leading-7 text-muted-foreground sm:mt-6 sm:text-lg sm:leading-8" data-testid="text-panel-intro">
                Choose how you use Airdrop Launchpad. One account takes you to the workspace that fits.
              </p>
            </div>

            <aside className="hidden border-l border-border/80 pb-1 pl-5 lg:block" data-testid="aside-account-note">
              <p className="font-mono text-[10px] uppercase tracking-[0.15em] text-muted-foreground">Airdrop Launchpad</p>
              <p className="mt-2 text-sm leading-6 text-foreground/80">A clear path from discovery to distribution.</p>
            </aside>
          </div>

          <div className="mt-9 flex items-center gap-3 sm:mt-12" data-testid="text-panel-instruction">
            <span className="h-px w-8 bg-primary/60" aria-hidden="true" />
            <h2 className="font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-muted-foreground sm:text-xs">
              Choose your destination
            </h2>
          </div>

          <div className="mt-4 grid gap-3 sm:mt-5 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
            {panels.map(({ id, label, description, detail, icon: Icon, accent }, index) => {
              const selected = selectedPanel === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => choosePanel(id)}
                  data-testid={`button-panel-${id}`}
                  className={`group relative flex min-h-[206px] flex-col overflow-hidden rounded-2xl border bg-card p-5 text-left shadow-[0_1px_0_hsl(214_40%_89%),0_14px_35px_-28px_hsl(221_83%_45%/0.35)] transition-[transform,border-color,box-shadow,background-color] duration-200 hover:-translate-y-1 hover:border-primary/35 hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background active:translate-y-0 sm:min-h-[238px] sm:p-6 ${
                    selected ? 'border-primary/70 ring-1 ring-primary/25' : 'border-card-border'
                  }`}
                  style={{ animationDelay: `${140 + index * 90}ms` }}
                >
                  <div className="flex w-full items-start justify-between">
                    <span className={`grid h-12 w-12 place-items-center rounded-[15px] bg-gradient-to-br ${accent} transition-transform duration-200 group-hover:scale-105`}>
                      <Icon className="h-[22px] w-[22px]" strokeWidth={1.8} aria-hidden="true" />
                    </span>
                    <span
                      className={`grid h-8 w-8 place-items-center rounded-full border transition-[background-color,border-color,color,transform] duration-200 ${
                        selected
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-border text-muted-foreground group-hover:translate-x-0.5 group-hover:border-primary/35 group-hover:text-primary'
                      }`}
                      aria-hidden="true"
                    >
                      {selected ? <Check className="h-4 w-4" strokeWidth={2.5} /> : <ArrowUpRight className="h-4 w-4" />}
                    </span>
                  </div>
                  <div className="mt-7">
                    <p className="mb-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground" data-testid={`text-panel-audience-${id}`}>
                      {detail}
                    </p>
                    <h3 className="font-display text-xl font-bold tracking-tight sm:text-[22px]" data-testid={`heading-panel-${id}`}>
                      {label}
                    </h3>
                    <p className="mt-2 text-[13px] leading-[1.65] text-muted-foreground sm:text-sm" data-testid={`text-panel-description-${id}`}>
                      {description}
                    </p>
                  </div>
                  <span className="absolute inset-x-5 bottom-0 h-[2px] origin-left scale-x-0 bg-primary transition-transform duration-200 group-hover:scale-x-100 sm:inset-x-6" aria-hidden="true" />
                </button>
              );
            })}
          </div>

          <div className="mt-7 flex flex-col gap-3 border-t border-border/80 pt-5 text-xs text-muted-foreground sm:mt-9 sm:flex-row sm:items-center sm:justify-between" data-testid="footer-accessibility-note">
            <p className="flex items-center gap-2">
              <CircleUserRound className="h-4 w-4 shrink-0 text-primary/80" aria-hidden="true" />
              Not sure? You can switch workspaces later.
            </p>
            <p className="flex items-center gap-1.5">
              One account for every workspace
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}
