import { useEffect, useState } from 'react';
import { useGetFoundationStatus } from '@workspace/api-client-react';
import type { FoundationCheck, FoundationStatus } from '@workspace/api-client-react';
import { formatDistanceToNowStrict, format } from 'date-fns';
import { CheckCircle2, XCircle, RefreshCw, BookOpen, HeartPulse, Activity, AlertTriangle, ArrowUpRight } from 'lucide-react';
import { BrandMark } from '@/components/brand-mark';
import { Link } from 'wouter';

const REFRESH_MS = 30_000;
const focusRing = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background';

function useNow(ms: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

function StatusHero({ data }: { data: FoundationStatus }) {
  const ready = data.status === 'ready';
  const failed = data.checks.filter((c) => c.status === 'failed').length;
  return (
    <div className="flex items-start gap-4" data-testid="status-overall">
      <span className="relative mt-2 flex h-3.5 w-3.5 shrink-0">
        <span className={`absolute inset-0 rounded-full pulse-ring ${ready ? 'bg-primary' : 'bg-amber-500'}`} />
        <span className={`relative h-3.5 w-3.5 rounded-full ${ready ? 'bg-primary' : 'bg-amber-500'}`} />
      </span>
      <div>
        <p className="font-display text-3xl sm:text-4xl font-bold" data-testid="text-overall-status">
          {ready ? 'All foundation checks passing' : 'Foundation not ready'}
        </p>
        <p className="mt-1 text-muted-foreground">
          {ready
            ? `${data.checks.length} of ${data.checks.length} checks passed.`
            : `${failed} of ${data.checks.length} checks failed. Details below.`}
        </p>
      </div>
    </div>
  );
}

function CheckRow({ check, i }: { check: FoundationCheck; i: number }) {
  const ok = check.status === 'passed';
  return (
    <li
      className="rise flex gap-4 border-t border-border py-5 first:border-t-0"
      style={{ animationDelay: `${120 + i * 70}ms` }}
      data-testid={`row-check-${check.id}`}
    >
      {ok ? (
        <CheckCircle2 className="h-5 w-5 mt-0.5 shrink-0 text-primary" aria-hidden="true" />
      ) : (
        <XCircle className="h-5 w-5 mt-0.5 shrink-0 text-destructive" aria-hidden="true" />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h3 className="font-semibold">{check.label}</h3>
          <span
            className={`font-mono text-xs uppercase tracking-wider ${ok ? 'text-primary' : 'text-destructive'}`}
            data-testid={`status-check-${check.id}`}
          >
            {ok ? 'Passed' : 'Failed'}
          </span>
        </div>
        <p className="mt-1 text-sm text-muted-foreground break-words" data-testid={`text-check-message-${check.id}`}>
          {check.message}
        </p>
      </div>
    </li>
  );
}

function LoadingState() {
  return (
    <div aria-busy="true" aria-label="Loading foundation status">
      <div className="skeleton h-10 w-3/4 rounded-lg" />
      <div className="skeleton mt-3 h-4 w-1/3 rounded" />
      <div className="mt-10 space-y-6">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex gap-4">
            <div className="skeleton h-5 w-5 rounded-full" />
            <div className="flex-1 space-y-2">
              <div className="skeleton h-4 w-40 rounded" />
              <div className="skeleton h-3 w-2/3 rounded" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function Home() {
  const now = useNow(1000);
  const { data, error, isLoading, isError, isFetching, refetch, dataUpdatedAt } = useGetFoundationStatus({
    query: { refetchInterval: REFRESH_MS, refetchOnWindowFocus: true, retry: 1 },
  });

  const checkedAt = data ? new Date(data.checkedAt) : null;
  const validDate = checkedAt && !isNaN(checkedAt.getTime());
  const errMsg = error instanceof Error ? error.message : 'The status endpoint could not be reached.';

  return (
    <div className="relative min-h-[100dvh] bg-background">
      <div className="absolute inset-x-0 top-0 h-[520px] grid-field pointer-events-none" aria-hidden="true" />
      <a href="#status" className={`sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-10 rounded bg-card px-3 py-2 ${focusRing}`}>
        Skip to status
      </a>

      <header className="relative mx-auto flex max-w-5xl items-center justify-between px-6 py-6">
        <div className="flex items-center gap-3">
          <BrandMark />
          <span className="font-display text-lg font-bold" data-testid="text-brand">Drop <span className="text-primary">Connect</span></span>
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden rounded-full border border-primary/20 bg-secondary px-3 py-1 font-mono text-xs text-secondary-foreground sm:inline-flex" data-testid="text-phase">
            Phase 1 / {data?.phase ?? 'Foundation'}
          </span>
          <Link href="/login" data-testid="link-login" className={`rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 ${focusRing}`}>
            Sign in
          </Link>
        </div>
      </header>

      <main className="relative mx-auto max-w-5xl px-6 pb-20">
        <section className="pt-10 pb-12 sm:pt-16 rise">
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-primary">Technical foundation</p>
          <h1 className="font-display mt-4 max-w-3xl text-4xl font-extrabold leading-[1.05] sm:text-6xl">
            Verifiable status, <span className="text-primary">before anything else.</span>
          </h1>
          <p className="mt-6 max-w-2xl text-lg text-muted-foreground">
            Use one account to enter the User Panel, Project Desk, or Admin Panel. The server checks access for each
            destination. Campaign tasks and network configuration are available in the signed-in panels. Browser wallet
            addresses can be connected and saved; on-chain reward transfers are not enabled. The status below reports live service readiness.
          </p>
        </section>

        <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
          <section
            id="status"
            aria-labelledby="status-heading"
            aria-live="polite"
            className="rounded-2xl border border-card-border bg-card p-6 sm:p-8 shadow-[0_1px_0_hsl(214_40%_89%),0_20px_50px_-30px_hsl(221_83%_45%/0.35)]"
          >
            <h2 id="status-heading" className="sr-only">Live readiness</h2>
            {isLoading ? (
              <LoadingState />
            ) : isError && !data ? (
              <div role="alert" data-testid="status-error">
                <AlertTriangle className="h-8 w-8 text-destructive" aria-hidden="true" />
                <p className="font-display mt-4 text-2xl font-bold">Status unavailable</p>
                <p className="mt-2 text-muted-foreground">
                  The foundation status endpoint did not respond. No status is shown rather than a guessed one.
                </p>
                <p className="mt-3 font-mono text-xs text-muted-foreground break-words">{errMsg}</p>
                <button
                  type="button"
                  onClick={() => refetch()}
                  disabled={isFetching}
                  data-testid="button-retry"
                  className={`mt-6 inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 font-semibold text-primary-foreground disabled:opacity-60 ${focusRing}`}
                >
                  <RefreshCw className={`h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} aria-hidden="true" /> Try again
                </button>
              </div>
            ) : data ? (
              <>
                <StatusHero data={data} />
                {isError && (
                  <p role="alert" className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="text-stale-warning">
                    The latest refresh failed. Showing the last successful result.
                  </p>
                )}
                <ul className="mt-6">
                  {data.checks.map((c, i) => <CheckRow key={c.id} check={c} i={i} />)}
                </ul>
              </>
            ) : null}
          </section>

          <aside className="space-y-6">
            <div className="rounded-2xl border border-card-border bg-card p-6">
              <dl className="space-y-4 text-sm">
                <div>
                  <dt className="text-muted-foreground">Environment</dt>
                  <dd className="mt-0.5 font-mono font-medium capitalize" data-testid="text-environment">{data?.environment ?? '—'}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Server checked at</dt>
                  <dd className="mt-0.5 font-mono font-medium" data-testid="text-checked-at">
                    {validDate ? (
                      <time dateTime={data!.checkedAt}>{format(checkedAt!, 'yyyy-MM-dd HH:mm:ss')}</time>
                    ) : '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Last fetched</dt>
                  <dd className="mt-0.5 font-mono font-medium" data-testid="text-last-fetched">
                    {dataUpdatedAt ? `${formatDistanceToNowStrict(Math.min(dataUpdatedAt, now), { addSuffix: true })}` : '—'}
                  </dd>
                </div>
              </dl>
              <p className="mt-4 text-xs text-muted-foreground">Refreshes automatically every 30 seconds.</p>
              <button
                type="button"
                onClick={() => refetch()}
                disabled={isFetching}
                data-testid="button-refresh"
                className={`mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 font-semibold text-primary-foreground transition-opacity disabled:opacity-60 ${focusRing}`}
              >
                <RefreshCw className={`h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} aria-hidden="true" />
                {isFetching ? 'Checking…' : 'Refresh now'}
              </button>
            </div>

            <nav aria-label="API resources" className="rounded-2xl border border-card-border bg-card p-2">
              {[
                { href: data?.documentationUrl ?? '/api/docs', label: 'API documentation', icon: BookOpen, id: 'docs' },
                { href: '/api/health/live', label: 'Liveness endpoint', icon: HeartPulse, id: 'live' },
                { href: '/api/health/ready', label: 'Readiness endpoint', icon: Activity, id: 'ready' },
              ].map(({ href, label, icon: Icon, id }) => (
                <a
                  key={id}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid={`link-${id}`}
                  className={`group flex items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium transition-colors hover:bg-secondary ${focusRing}`}
                >
                  <Icon className="h-4 w-4 text-primary" aria-hidden="true" />
                  <span className="flex-1">{label}<span className="block font-mono text-xs text-muted-foreground">{href}</span></span>
                  <ArrowUpRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden="true" />
                  <span className="sr-only">(opens in new tab)</span>
                </a>
              ))}
            </nav>
          </aside>
        </div>
      </main>

      <footer className="relative mx-auto flex max-w-5xl flex-col gap-4 border-t border-border px-6 py-6 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
        <span>Airdrop Launchpad — service status is reported by the API, never estimated.</span>
        <Link href="/login?panel=project_desk" data-testid="link-project-listing" className="font-semibold text-primary underline-offset-4 hover:underline">
          Project Listing
        </Link>
      </footer>
    </div>
  );
}
