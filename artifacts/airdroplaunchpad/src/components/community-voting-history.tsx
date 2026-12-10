import { Link } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { getGetCommunityVotingVoteHistoryQueryKey, useGetCommunityVotingVoteHistory } from '@workspace/api-client-react';
import { ArrowUpRight, CircleCheck, CircleX, Clock3, RefreshCw, Vote } from 'lucide-react';

const stamp = (value: string) => new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));

export default function CommunityVotingHistory() {
  const client = useQueryClient();
  const query = useGetCommunityVotingVoteHistory({ query: { queryKey: getGetCommunityVotingVoteHistoryQueryKey(), staleTime: 15_000 } });
  return <section className="mt-6 rounded-2xl border border-card-border bg-card p-4 shadow-sm sm:p-6" data-testid="section-user-voting-history">
    <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="font-mono text-[9px] uppercase tracking-[.15em] text-primary">Your private ballot record</p><h2 className="font-display mt-1 text-xl font-bold">Community voting history</h2><p className="mt-1 text-xs leading-5 text-muted-foreground">Only your own linked wallet and submissions are shown here. Pending transactions are not confirmed votes.</p></div><button type="button" onClick={() => void query.refetch()} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-semibold hover:bg-secondary" data-testid="button-refresh-voting-history"><RefreshCw className="h-3.5 w-3.5" />Refresh</button></div>
    {query.isLoading ? <div role="status" className="mt-4 space-y-2"><div className="skeleton h-16 rounded-xl" /><div className="skeleton h-16 rounded-xl" /></div>
      : query.isError || !query.data ? <div role="alert" className="mt-4 rounded-xl border border-destructive/20 bg-destructive/5 p-3 text-xs text-destructive" data-testid="alert-voting-history">Your history could not load. <button type="button" onClick={() => void query.refetch()} className="underline">Retry</button></div>
        : <>
           {query.data.wallet
             ? <div className="mt-4 rounded-xl border border-border bg-background/60 p-3" data-testid="text-user-linked-voting-wallet"><p className="font-mono text-[9px] uppercase tracking-wide text-muted-foreground">Your verified wallet</p><p className="mt-1 break-all font-mono text-[10px] font-semibold">{query.data.wallet.walletAddress}</p><p className="mt-1 text-[9px] text-muted-foreground">Verified {stamp(query.data.wallet.verifiedAt)}</p></div>
             : <div className="mt-4 rounded-xl border border-dashed border-border bg-background/60 p-3 text-xs text-muted-foreground" data-testid="text-no-linked-voting-wallet">No verified voting wallet is linked to your account yet.</div>}
          {query.data.items.length ? <div className="mt-3 divide-y divide-border/70">{query.data.items.map((item, index) => {
            const StateIcon = item.status === 'confirmed' ? CircleCheck : item.status === 'pending' ? Clock3 : CircleX;
            return <article key={`${item.campaignId}-${item.transactionHash}-${index}`} className="grid gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center" data-testid={`row-voting-history-${index}`}>
              <div><div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-bold">{item.projectName}</h3><span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 font-mono text-[9px] uppercase ${item.status === 'confirmed' ? 'bg-[#e5f2e7] text-[#286f55]' : item.status === 'pending' ? 'bg-amber-50 text-amber-900' : 'bg-destructive/10 text-destructive'}`} data-testid={`status-voting-history-${index}`}><StateIcon className="h-3 w-3" />{item.status}</span><span className="rounded-full bg-secondary px-2 py-1 font-mono text-[9px] uppercase">{item.choice}</span></div>
                <p className="mt-1 break-all font-mono text-[9px] text-muted-foreground">Tx {item.transactionHash}</p><p className="mt-1 text-[9px] text-muted-foreground">Submitted {stamp(item.createdAt)}{item.confirmedAt ? ` · confirmed ${stamp(item.confirmedAt)}` : ''}</p>
                {item.rewardCampaignName && <p className="mt-1 text-[10px] text-muted-foreground">Linked task campaign: <strong className="text-foreground">{item.rewardCampaignName}</strong>{item.rewardTokenSymbol ? ` · ${item.rewardTokenSymbol}` : ''}</p>}
              </div>
              <div className="flex flex-wrap gap-2"><Link href={`/community-voting/${item.campaignId}`} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border px-3 text-[10px] font-semibold hover:bg-secondary" data-testid={`link-history-ballot-${index}`}><Vote className="h-3.5 w-3.5" />Ballot</Link>{item.rewardCampaignId && <Link href={`/panel/user/campaign/${item.rewardCampaignId}`} className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-primary px-3 text-[10px] font-bold text-primary-foreground hover:bg-primary/90" data-testid={`link-history-task-campaign-${index}`}>Task / reward status <ArrowUpRight className="h-3.5 w-3.5" /></Link>}</div>
            </article>;
          })}</div> : <div className="mt-4 rounded-xl border border-dashed border-border px-4 py-8 text-center" data-testid="empty-voting-history"><span className="mx-auto grid h-10 w-10 place-items-center rounded-xl bg-secondary text-primary"><Vote className="h-4 w-4" /></span><p className="mt-3 text-sm font-semibold">No votes in your history</p><p className="mt-1 text-xs text-muted-foreground">When you cast a vote, its pending and confirmed states will appear here.</p><Link href="/community-voting" className="mt-3 inline-flex text-xs font-bold text-primary underline-offset-4 hover:underline" data-testid="link-explore-voting-history">Explore ballots <ArrowUpRight className="ml-1 h-3.5 w-3.5" /></Link></div>}
        </>}
  </section>;
}
