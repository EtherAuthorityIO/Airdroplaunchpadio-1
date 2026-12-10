import { ArrowUpRight } from 'lucide-react';
import { Link } from 'wouter';
import type { PublicProject } from '@workspace/api-client-react';

type PublishedProjectsSectionProps = {
  items?: PublicProject[];
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  testId: string;
};

function PublishedProjectCard({ project }: { project: PublicProject }) {
  const projectStatus = project.projectStatus ?? 'inactive';
  return <article className="flex min-w-0 flex-col rounded-2xl border border-card-border bg-card p-4 shadow-sm sm:p-5" data-testid={`card-published-project-${project.id}`}>
    <div className="flex items-start gap-3">
      <div className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-xl border border-border bg-secondary font-display text-lg font-bold text-primary">
        {project.logoPath
          ? <img src={`${import.meta.env.BASE_URL.replace(/\/$/, '')}/api/projects/${project.id}/assets/logo`} alt={`${project.name} logo`} loading="lazy" decoding="async" className="h-full w-full object-cover" />
          : project.name.slice(0, 1).toUpperCase()}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-display truncate text-lg font-bold leading-tight">{project.name}</h3>
        </div>
        <p className="mt-1 truncate text-xs font-semibold text-muted-foreground">{project.companyName || project.name}</p>
        <p className="mt-1 truncate text-xs font-medium text-foreground/80">{project.network} · {project.tokenName} ({project.tokenSymbol})</p>
      </div>
    </div>
    <p className="mt-4 line-clamp-3 text-sm leading-6 text-muted-foreground">{project.description}</p>
    <div className="mt-4 flex flex-wrap gap-2">
      {project.category && <span className="rounded-full border border-border px-2.5 py-1 text-xs font-medium text-muted-foreground">{project.category}</span>}
      <span className="rounded-full bg-secondary px-2.5 py-1 text-xs font-semibold capitalize text-secondary-foreground">{projectStatus}</span>
    </div>
    {projectStatus === 'inactive' && project.inactiveReason && <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-950">{project.inactiveReason}</p>}
    <Link href={`/project/${project.id}`} className="mt-5 inline-flex min-h-10 items-center justify-between gap-2 rounded-lg border border-border px-3.5 text-xs font-bold text-primary transition hover:border-primary/35 hover:bg-primary/[.04]" data-testid={`link-published-project-${project.id}`}>
      View project details <ArrowUpRight className="h-4 w-4" />
    </Link>
  </article>;
}

export function PublishedProjectsSection({ items, isLoading, isError, onRetry, testId }: PublishedProjectsSectionProps) {
  const projectsByStatus = new Map(['upcoming', 'running', 'inactive', 'completed'].map((status) => [
    status,
    (items ?? []).filter((project) => (project.projectStatus ?? 'inactive') === status),
  ]));
  if (!isLoading && !isError && (items ?? []).length === 0) return null;

  return <section className="space-y-4" aria-labelledby={`${testId}-heading`} data-testid={testId}>
    <div>
      <p className="font-mono text-[10px] font-semibold uppercase tracking-[.16em] text-primary">Approved projects</p>
      <h2 id={`${testId}-heading`} className="font-display mt-1 text-xl font-bold">Projects by status</h2>
      <p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">Each approved project appears in one status category. Campaigns remain listed separately by their own campaign dates.</p>
    </div>
    {isLoading
      ? <div role="status" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{[0, 1].map((item) => <div key={item} className="skeleton h-56 rounded-2xl" />)}</div>
      : isError
        ? <div role="alert" className="rounded-xl border border-destructive/25 bg-card p-4 text-sm text-destructive">Published project listings could not load. <button type="button" onClick={onRetry} className="ml-1 font-semibold underline">Retry</button></div>
        : <div className="space-y-7">{(['upcoming', 'running', 'inactive', 'completed'] as const).map((status) => {
          const projects = projectsByStatus.get(status) ?? [];
          return <section key={status} aria-labelledby={`${testId}-status-${status}`} data-testid={`${testId}-${status}`}>
            <header className="mb-3 flex items-end justify-between border-b border-border/70 pb-2"><h3 id={`${testId}-status-${status}`} className="font-display text-lg font-bold capitalize">{status} Projects</h3><span className="rounded-full bg-secondary px-2.5 py-1 font-mono text-[10px]">{projects.length}</span></header>
            {projects.length ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{projects.map((project) => <PublishedProjectCard key={project.id} project={project} />)}</div> : <p className="rounded-xl border border-dashed border-border p-4 text-xs text-muted-foreground">No {status} projects.</p>}
          </section>;
        })}</div>}
  </section>;
}
