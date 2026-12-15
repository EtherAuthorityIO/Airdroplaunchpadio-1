import { ArrowRight, LayoutDashboard, ShieldCheck, UserRound } from 'lucide-react';
import { Link, Redirect } from 'wouter';

type Panel = 'user' | 'project_desk' | 'admin';

const panelChoices: Array<{
  panel: Panel;
  label: string;
  icon: typeof UserRound;
}> = [
  { panel: 'user', label: 'User Panel', icon: UserRound },
  { panel: 'project_desk', label: 'Project Desk', icon: LayoutDashboard },
  { panel: 'admin', label: 'Admin Panel', icon: ShieldCheck },
];

export function signInDestination(search: string): string | null {
  const requested = new URLSearchParams(search).get('panel');
  if (requested === 'user' || requested === 'project_desk' || requested === 'admin') {
    return `/sign-in?panel=${requested}`;
  }
  return null;
}

/** Keep /login as the shared entry point for all three app-owned panels. */
export default function LoginPage() {
  const destination = signInDestination(window.location.search);
  if (destination) return <Redirect to={destination} />;

  return (
    <main className="min-h-screen bg-background px-4 py-10 text-foreground sm:py-16">
      <section className="mx-auto w-full max-w-4xl">
        <Link
          href="/"
          data-testid="link-login-back-home"
          className="inline-flex min-h-10 items-center text-sm font-medium text-muted-foreground transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          Back to Airdrop Launchpad
        </Link>

        <header className="mb-8 mt-10 text-center sm:mb-10">
          <p className="text-sm font-semibold uppercase tracking-[0.16em] text-primary">Secure sign-in</p>
          <h1 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">Choose your panel</h1>
          <p className="mx-auto mt-3 max-w-xl text-sm leading-6 text-muted-foreground sm:text-base">
            Panel access is checked against your account permissions.
          </p>
        </header>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {panelChoices.map(({ panel, label, icon: Icon }) => (
            <Link
              key={panel}
              href={`/sign-in?panel=${panel}`}
              data-testid={`link-panel-${panel}`}
              className="group flex min-h-32 items-center justify-between gap-4 rounded-2xl border border-border bg-card p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              <span className="flex items-center gap-4">
                <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <Icon className="size-6" aria-hidden="true" />
                </span>
                <span className="text-base font-semibold">{label}</span>
              </span>
              <ArrowRight className="size-5 shrink-0 text-muted-foreground transition group-hover:translate-x-1 group-hover:text-primary" aria-hidden="true" />
            </Link>
          ))}
        </div>
      </section>
    </main>
  );
}
