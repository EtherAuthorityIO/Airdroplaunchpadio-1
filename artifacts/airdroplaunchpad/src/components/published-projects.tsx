import { ArrowUpRight, Vote } from 'lucide-react';
import { Link } from 'wouter';
import {
  useGetDiscoveryConfig,
  useListPublicCommunityVotingCampaigns,
} from '@workspace/api-client-react';
import type { PublicProject } from '@workspace/api-client-react';

type PublishedProjectsSectionProps = {
  items?: PublicProject[];
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  testId: string;
};

const fallbackSections = [
  { key: 'e_voting', title: 'E-Voting Airdrops', displayOrder: 0 },
  { key: 'upcoming', title: 'Upcoming Airdrops', displayOrder: 1 },
  { key: 'running', title: 'Running Airdrops', displayOrder: 2 },
  { key: 'inactive', title: 'Inactive Airdrops', displayOrder: 3 },
  { key: 'completed', title: 'Completed Airdrops', displayOrder: 4 },
] as const;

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
        <h4 className="font-display truncate text-lg font-bold leading-tight">{project.name}</h4>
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
  const config = useGetDiscoveryConfig({ query: { staleTime: 300_000 } });
  const votingQuery = useListPublicCommunityVotingCampaigns({ query: { staleTime: 30_000, refetchInterval: 30_000 } });
  const sections = [...(config.data?.projectSections ?? fallbackSections)].sort((a, b) => a.displayOrder - b.displayOrder);
  const activeBallots = (votingQuery.data?.items ?? []).filter((campaign) =>
    campaign.isVotingOpen && !campaign.finalizedAt && !campaign.finalResult,
  );
  const activeByProject = new Map(activeBallots.map((campaign) => [campaign.projectId, campaign]));
  const hiddenProjectIds = new Set(activeByProject.keys());
  const loading = isLoading || votingQuery.isLoading;
  const error = isError || votingQuery.isError;
  const retry = () => {
    onRetry();
    void votingQuery.refetch();
  };

  return <section className="space-y-4" aria-labelledby={`${testId}-heading`} data-testid={testId}>
    <div>
      <p className="font-mono text-[10px] font-semibold uppercase tracking-[.16em] text-primary">Approved project listings</p>
      <h2 id={`${testId}-heading`} className="font-display mt-1 text-xl font-bold">Five Airdrop Project Categories</h2>
      <p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">A project appears once: in E-Voting while its approved ballot is open, then in its lifecycle category.</p>
    </div>
    {loading
      ? <div role="status" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{[0, 1].map((item) => <div key={item} className="skeleton h-56 rounded-2xl" />)}</div>
      : error
        ? <div role="alert" className="rounded-xl border border-destructive/25 bg-card p-4 text-sm text-destructive">Project categories could not load safely. <button type="button" onClick={retry} className="ml-1 font-semibold underline">Retry</button></div>
        : <div className="space-y-7">{sections.map((section) => {
          const isVoting = section.key === 'e_voting';
          const projects = (items ?? []).filter((project) =>
            !hiddenProjectIds.has(project.id) && (project.projectStatus ?? 'inactive') === section.key,
          );
          const votingItems = isVoting ? [...activeByProject.values()] : [];
          const count = isVoting ? votingItems.length : projects.length;
          return <section
            key={section.key}
            id={isVoting ? 'e-voting-airdrops' : `${testId}-status-${section.key}`}
            aria-labelledby={`${testId}-status-${section.key}`}
            data-testid={`${testId}-${section.key}`}
          >
            <header className="mb-3 flex items-end justify-between border-b border-border/70 pb-2">
              <h3 id={`${testId}-status-${section.key}`} className="font-display text-lg font-bold">{section.title}</h3>
              <span className="rounded-full bg-secondary px-2.5 py-1 font-mono text-[10px]">{count}</span>
            </header>
            {isVoting
              ? votingItems.length ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{votingItems.map((campaign) => <article key={campaign.id} className="flex min-w-0 flex-col rounded-2xl border border-primary/25 bg-card p-4 shadow-sm sm:p-5" data-testid={`card-e-voting-project-${campaign.projectId}`}>
                <div className="flex items-start gap-3">
                  <div className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-xl border border-border bg-primary/10 text-primary"><Vote className="h-5 w-5" /></div>
                  <div className="min-w-0 flex-1">
                    <h4 className="font-display truncate text-lg font-bold">{campaign.projectName}</h4>
                    <p className="mt-1 text-xs font-semibold text-primary">Voting open</p>
                    <p className="mt-1 truncate text-xs text-muted-foreground">{campaign.projectTokenSymbol}</p>
                  </div>
                </div>
                <p className="mt-4 line-clamp-3 text-sm leading-6 text-muted-foreground">{campaign.projectDescription}</p>
                <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg bg-secondary/70 p-2.5"><p className="text-[10px] text-muted-foreground">Yes</p><p className="mt-1 font-semibold">{campaign.yesVotes}</p></div>
                  <div className="rounded-lg bg-secondary/70 p-2.5"><p className="text-[10px] text-muted-foreground">No</p><p className="mt-1 font-semibold">{campaign.noVotes}</p></div>
                </div>
                <p className="mt-3 text-xs text-muted-foreground">Reward per valid vote: <strong className="text-foreground">{campaign.rewardPerVote} {campaign.projectTokenSymbol}</strong></p>
                <Link href={`/community-voting/${campaign.id}`} className="mt-5 inline-flex min-h-10 items-center justify-between gap-2 rounded-lg bg-primary px-3.5 text-xs font-bold text-primary-foreground transition hover:bg-primary/90" data-testid={`link-vote-project-${campaign.projectId}`}>
                  Open ballot <ArrowUpRight className="h-4 w-4" />
                </Link>
              </article>)}</div>
                : <p className="rounded-xl border border-dashed border-border p-4 text-xs text-muted-foreground">No approved projects are currently accepting votes.</p>
              : projects.length ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{projects.map((project) => <PublishedProjectCard key={project.id} project={project} />)}</div>
                : <p className="rounded-xl border border-dashed border-border p-4 text-xs text-muted-foreground">No projects in this category.</p>}
          </section>;
        })}</div>}
  </section>;
}
