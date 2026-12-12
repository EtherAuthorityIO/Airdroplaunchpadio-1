import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'wouter';
import { useUser } from '@/lib/app-auth';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetCommunityVotingVoteHistoryQueryKey,
  getGetMyCommunityVotingCampaignStatusQueryKey,
  getGetPublicCommunityVotingCampaignQueryKey,
  getListPublicCommunityVotingCampaignsQueryKey,
  useCreateCommunityVotingVotePermit,
  useCreateCommunityVotingWalletChallenge,
  useGetCommunityVotingVoteHistory,
  useGetMyCommunityVotingCampaignStatus,
  useGetPublicCommunityVotingCampaign,
  useListPublicCommunityVotingCampaigns,
  useSubmitCommunityVotingVote,
  useVerifyCommunityVotingWallet,
} from '@workspace/api-client-react';
import type { CommunityVotingChoice, CommunityVotingPublicCampaign } from '@workspace/api-client-react';
import { communityVotingAbi, communityVotingCampaignIdToBytes32 } from '@workspace/community-voting-contract';
import { bscTestnet } from 'viem/chains';
import { createWalletClient, custom } from 'viem';
import { ArrowLeft, ArrowUpRight, CheckCircle2, CircleAlert, Clock3, ExternalLink, ShieldCheck, ThumbsDown, ThumbsUp, Vote, Wallet } from 'lucide-react';

const number = new Intl.NumberFormat();
const dateTime = (value: string) => new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
const recommendationText: Record<string, string> = {
  not_ready: 'Recommendation unavailable until Admin sets both participation thresholds.',
  minimum_not_met: 'Minimum participation has not been reached.',
  target_not_met: 'Positive-vote target has not been reached.',
  negative_majority: 'No votes currently exceed yes votes.',
  admin_review_recommended: 'Community recommendation reached. Admin retains final decision authority.',
};
const card = 'rounded-2xl border border-card-border bg-card shadow-[0_14px_40px_-32px_rgba(28,67,64,.34)]';
const field = 'mt-1.5 w-full rounded-xl border border-input bg-background px-3 py-2.5 text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15';

function CampaignCard({ campaign }: { campaign: CommunityVotingPublicCampaign }) {
  const progress = Math.min(100, campaign.positiveVoteTarget ? campaign.yesVotes / campaign.positiveVoteTarget * 100 : 0);
  return <article className={`${card} overflow-hidden`} data-testid={`card-voting-campaign-${campaign.id}`}>
    <div className="h-1 bg-gradient-to-r from-[#2a7971] via-[#9fcba8] to-[#e2b35e]" />
    <div className="p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {campaign.projectLogoPath ? <img src={campaign.projectLogoPath} alt="" className="h-12 w-12 rounded-xl border border-border object-cover" data-testid={`img-voting-project-${campaign.id}`} /> :
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-[#e6f1e8] font-display text-lg font-bold text-[#286f67]" aria-hidden="true">{campaign.projectName.slice(0, 1).toUpperCase()}</span>}
          <div className="min-w-0"><p className="font-mono text-[9px] uppercase tracking-[.16em] text-primary">{campaign.projectCategory || 'Verified listing'} · {campaign.projectTokenSymbol}</p>
            <h2 className="font-display mt-1 truncate text-lg font-bold" data-testid={`text-voting-project-${campaign.id}`}>{campaign.projectName}</h2></div>
        </div>
        <span className={`shrink-0 rounded-full px-2.5 py-1 font-mono text-[9px] uppercase tracking-wide ${campaign.isVotingOpen ? 'bg-[#e4f2e8] text-[#286f55]' : 'bg-muted text-muted-foreground'}`} data-testid={`status-voting-${campaign.id}`}>{campaign.isVotingOpen ? 'Voting open' : campaign.status}</span>
      </div>
      <p className="mt-4 line-clamp-3 text-sm leading-6 text-muted-foreground" data-testid={`text-voting-description-${campaign.id}`}>{campaign.projectDescription}</p>
      <div className="mt-4 grid grid-cols-3 gap-2 border-y border-border/70 py-3">
        {[['Yes', campaign.yesVotes], ['No', campaign.noVotes], ['Total', campaign.totalVotes]].map(([label, value]) => <div key={String(label)} data-testid={`metric-vote-${String(label).toLowerCase()}-${campaign.id}`}><p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{label}</p><p className="mt-1 font-mono text-base font-bold">{number.format(Number(value))}</p></div>)}
      </div>
      <div className="mt-4">
        <div className="flex justify-between gap-3 text-[10px]"><span className="font-semibold">Positive-vote target</span><span className="font-mono text-muted-foreground">{number.format(campaign.yesVotes)} / {number.format(campaign.positiveVoteTarget)}</span></div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-[#33877a] transition-[width] duration-500" style={{ width: `${progress}%` }} /></div>
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <span className="inline-flex items-center gap-1.5 text-[10px] text-muted-foreground"><Clock3 className="h-3.5 w-3.5" />Until {dateTime(campaign.endsAt)}</span>
        <Link href={`/community-voting/${campaign.id}`} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-3.5 text-xs font-bold text-primary-foreground transition hover:-translate-y-0.5 hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid={`link-vote-campaign-${campaign.id}`}>View ballot <ArrowUpRight className="h-4 w-4" /></Link>
      </div>
    </div>
  </article>;
}

function CampaignList() {
  const query = useListPublicCommunityVotingCampaigns({ query: { queryKey: getListPublicCommunityVotingCampaignsQueryKey(), staleTime: 30_000 } });
  return <main className="min-h-[100dvh] bg-[#f1f6f2] px-4 pb-16 pt-6 sm:px-8 sm:pt-10">
    <div className="mx-auto max-w-6xl">
      <header className="relative overflow-hidden rounded-[1.6rem] bg-[#183c3d] px-6 py-8 text-[#f5f4e9] sm:px-10 sm:py-11">
        <div className="pointer-events-none absolute -right-12 -top-24 h-80 w-80 rounded-full border border-[#94c6a5]/20" /><div className="pointer-events-none absolute -right-3 -top-16 h-64 w-64 rounded-full border border-[#94c6a5]/20" />
        <div className="relative max-w-3xl"><div className="inline-flex items-center gap-2 rounded-full border border-[#c2dfc9]/20 bg-white/[.07] px-3 py-1.5 font-mono text-[9px] uppercase tracking-[.17em] text-[#c7e0cb]"><Vote className="h-3.5 w-3.5" />Community signal · BNB testnet</div>
          <h1 className="font-display mt-5 text-4xl font-bold leading-[1.05] tracking-[-.045em] sm:text-6xl">Your signal.<br /><span className="text-[#b7d9b8]">Their next chapter.</span></h1>
          <p className="mt-4 max-w-xl text-sm leading-6 text-[#d0ded4] sm:text-base">Explore verified project ballots, review the public totals, and cast a transparent on-chain vote. Recommendations inform — they never replace — Admin decisions.</p>
          <div className="mt-6 flex flex-wrap gap-3 text-[10px] text-[#cbd9d0]"><span className="inline-flex items-center gap-1.5"><ShieldCheck className="h-4 w-4 text-[#b7d9b8]" />Verified listings only</span><span>·</span><span>Chain ID 97</span><span>·</span><span>Aggregate app totals · public chain activity</span></div>
        </div>
      </header>
      <section className="mt-8" aria-labelledby="campaigns-title">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3"><div><p className="font-mono text-[9px] uppercase tracking-[.16em] text-primary">Open governance</p><h2 id="campaigns-title" className="font-display mt-1 text-2xl font-bold">Campaigns in view</h2></div><p className="text-xs text-muted-foreground">Confirmed aggregate totals only</p></div>
        {query.isLoading ? <div role="status" className="grid gap-4 md:grid-cols-2"><div className="skeleton h-64 rounded-2xl" /><div className="skeleton h-64 rounded-2xl" /></div>
          : query.isError ? <div role="alert" className={`${card} p-6 text-sm text-destructive`} data-testid="alert-voting-list-error">Campaigns could not be loaded. <button type="button" onClick={() => void query.refetch()} className="ml-2 underline" data-testid="button-retry-voting-list">Retry</button></div>
            : query.data?.items.length ? <div className="grid gap-4 md:grid-cols-2">{query.data.items.map((campaign) => <CampaignCard key={campaign.id} campaign={campaign} />)}</div>
              : <div className={`${card} grid justify-items-center px-5 py-14 text-center`} data-testid="empty-voting-campaigns"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-[#e5f0e8] text-primary"><Vote className="h-5 w-5" /></span><h3 className="font-display mt-4 text-lg font-bold">No public ballots yet</h3><p className="mt-1 max-w-md text-sm leading-6 text-muted-foreground">Approved campaigns appear here after Admin review and publication. Check back when the next project is ready for a community signal.</p></div>}
      </section>
      <aside className="mt-8 grid gap-4 rounded-2xl border border-[#c8d9cc] bg-[#e6efe7] p-5 sm:grid-cols-[1fr_auto] sm:items-center sm:p-6" data-testid="notice-voting-rails">
        <div><p className="font-mono text-[9px] uppercase tracking-[.15em] text-[#34786d]">How the signal works</p><h3 className="font-display mt-1 text-lg font-bold">Participation + target + majority</h3><p className="mt-1 max-w-3xl text-xs leading-5 text-muted-foreground">A recommendation needs minimum participation, the positive-vote target, and more yes than no votes. It is advisory only; the Admin team keeps final publication authority. Voting itself does not award task rewards.</p></div>
        <span className="inline-flex items-center gap-2 rounded-xl border border-[#b9d1bd] bg-card px-3 py-2 text-[10px] font-semibold text-[#286f67]"><ShieldCheck className="h-4 w-4" />Testnet · Chain 97</span>
      </aside>
    </div>
  </main>;
}

function VoteDetail() {
  const { campaignId = '' } = useParams<{ campaignId: string }>();
  const { isSignedIn } = useUser();
  const queryClient = useQueryClient();
  const query = useGetPublicCommunityVotingCampaign(campaignId, { query: { enabled: Boolean(campaignId), queryKey: getGetPublicCommunityVotingCampaignQueryKey(campaignId), staleTime: 15_000 } });
  const status = useGetMyCommunityVotingCampaignStatus(campaignId, { query: { enabled: Boolean(campaignId && isSignedIn), queryKey: getGetMyCommunityVotingCampaignStatusQueryKey(campaignId), staleTime: 15_000 } });
  const challenge = useCreateCommunityVotingWalletChallenge();
  const verify = useVerifyCommunityVotingWallet();
  const permit = useCreateCommunityVotingVotePermit();
  const submit = useSubmitCommunityVotingVote();
  const [choice, setChoice] = useState<CommunityVotingChoice | null>(null);
  const [phase, setPhase] = useState('');
  const [feedback, setFeedback] = useState<{ kind: 'error' | 'status'; text: string } | null>(null);
  const campaign = query.data;
  const ownWallet = status.data?.wallet?.walletAddress ?? null;
  const recommendation = campaign ? recommendationText[campaign.recommendation] : '';
  const busy = challenge.isPending || verify.isPending || permit.isPending || submit.isPending;
  const refresh = async () => Promise.all([
    queryClient.invalidateQueries({ queryKey: getGetPublicCommunityVotingCampaignQueryKey(campaignId) }),
    queryClient.invalidateQueries({ queryKey: getListPublicCommunityVotingCampaignsQueryKey() }),
    queryClient.invalidateQueries({ queryKey: getGetMyCommunityVotingCampaignStatusQueryKey(campaignId) }),
    queryClient.invalidateQueries({ queryKey: getGetCommunityVotingVoteHistoryQueryKey() }),
  ]);
  const cast = async (selected: CommunityVotingChoice) => {
    setChoice(selected);
    setFeedback(null);
    setPhase('Preparing a one-time wallet challenge…');
    try {
      if (!campaign) throw new Error('Campaign details are not available.');
      const injected = (window as Window & { ethereum?: { request: (args: { method: string; params?: unknown[] }) => Promise<unknown> } }).ethereum;
      if (!injected) throw new Error('No injected EVM wallet was found. Install a wallet extension and try again.');
      const wallet = createWalletClient({ chain: bscTestnet, transport: custom(injected) });
      setPhase('Connecting wallet to BNB Smart Chain Testnet…');
      const [account] = await wallet.requestAddresses();
      if (!account) throw new Error('Wallet did not provide an account.');
      const chainId = await wallet.getChainId();
      if (chainId !== 97) {
        try { await wallet.switchChain({ id: 97 }); }
        catch { throw new Error('Switch your wallet to BNB Smart Chain Testnet (chain ID 97), then try again.'); }
      }
      if (await wallet.getChainId() !== 97) throw new Error('Your wallet is still not on BNB Smart Chain Testnet.');
      setPhase('Requesting a short server challenge…');
      const issued = await challenge.mutateAsync({ data: { walletAddress: account } });
      setPhase('Sign the server challenge in your wallet…');
      const signature = await wallet.signMessage({ account, message: issued.message });
      const linked = await verify.mutateAsync({ data: { challengeId: issued.challengeId, signature } });
      if (linked.walletAddress.toLowerCase() !== account.toLowerCase()) throw new Error('The verified wallet does not match the connected account.');
      setPhase('Requesting a one-vote permit…');
      const signedPermit = await permit.mutateAsync({ campaignId, data: { choice: selected } });
      if (signedPermit.chainId !== 97) throw new Error('The server returned a permit for an unsupported chain.');
      if (communityVotingCampaignIdToBytes32(campaign.id) !== signedPermit.chainCampaignId.toLowerCase()) {
        throw new Error('The server permit does not match this ballot campaign.');
      }
      if (signedPermit.walletAddress.toLowerCase() !== account.toLowerCase()) throw new Error('The one-vote permit does not match your connected wallet.');
      setPhase('Confirm the castVote transaction in your wallet…');
      const txHash = await wallet.writeContract({
        account,
        address: signedPermit.contractAddress as `0x${string}`,
        abi: communityVotingAbi,
        functionName: 'castVote',
        args: [signedPermit.chainCampaignId as `0x${string}`, selected === 'yes', BigInt(signedPermit.deadline), signedPermit.signature as `0x${string}`],
      });
      setPhase('Transaction submitted. Waiting for the server to confirm its on-chain event…');
      const result = await submit.mutateAsync({ campaignId, data: { transactionHash: txHash } });
      if (result.status === 'confirmed') {
        setFeedback({ kind: 'status', text: 'Vote confirmed by the server from an on-chain event.' });
        setPhase('');
        await refresh();
      } else if (result.status === 'pending') {
        setFeedback({ kind: 'status', text: 'Transaction submitted and pending confirmation. This is not a confirmed vote yet.' });
        setPhase('');
        await refresh();
      } else {
        setFeedback({ kind: 'error', text: result.failureReason || 'The server marked this submission as failed. No confirmed vote was recorded.' });
        setPhase('');
        await refresh();
      }
    } catch (error) {
      setFeedback({ kind: 'error', text: error instanceof Error ? error.message : 'The vote could not be submitted.' });
      setPhase('');
    }
  };
  const targetProgress = useMemo(() => campaign ? Math.min(100, campaign.yesVotes / campaign.positiveVoteTarget * 100) : 0, [campaign]);

  return <main className="min-h-[100dvh] bg-[#f1f6f2] px-4 py-6 sm:px-8 sm:py-10">
    <div className="mx-auto max-w-5xl">
      <Link href="/community-voting" data-testid="link-back-voting" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border bg-card px-3 text-xs font-semibold transition hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><ArrowLeft className="h-4 w-4" />All campaigns</Link>
      {query.isLoading ? <div role="status" className="mt-5 space-y-3"><div className="skeleton h-56 rounded-2xl" /><div className="skeleton h-48 rounded-2xl" /></div>
        : query.isError || !campaign ? <div role="alert" className={`${card} mt-5 p-6 text-sm text-destructive`} data-testid="alert-voting-detail-error">This ballot could not be loaded. <button type="button" onClick={() => void query.refetch()} className="ml-2 underline" data-testid="button-retry-voting-detail">Retry</button></div>
          : <>
            <section className={`${card} mt-5 overflow-hidden`} data-testid={`section-voting-detail-${campaign.id}`}>
              <div className="bg-[#183c3d] px-5 py-7 text-[#f4f5ed] sm:px-8 sm:py-9">
                <div className="flex flex-wrap items-center gap-2"><span className="rounded-full border border-[#b8d9bf]/30 bg-white/[.07] px-2.5 py-1 font-mono text-[9px] uppercase tracking-wide text-[#c5dec9]">Verified project ballot</span><span className="font-mono text-[9px] text-[#c5d5cb]">BNB Smart Chain Testnet · 97</span></div>
                <h1 className="font-display mt-4 text-3xl font-bold tracking-[-.035em] sm:text-5xl" data-testid="heading-voting-project">{campaign.projectName}</h1>
                <p className="mt-2 text-sm text-[#bfd0c6]">{campaign.projectCategory || 'Community voting'}{campaign.projectTokenSymbol ? ` · ${campaign.projectTokenSymbol}` : ''}</p>
                <p className="mt-4 max-w-3xl text-sm leading-6 text-[#e1e8e1]" data-testid="text-voting-project-description">{campaign.projectDescription}</p>
                <div className="mt-5 flex flex-wrap items-center gap-3 text-xs text-[#cedbd1]"><span>{dateTime(campaign.startsAt)} – {dateTime(campaign.endsAt)}</span>{campaign.projectWebsite && <a href={campaign.projectWebsite} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline underline-offset-4" data-testid="link-voting-project-site">Project website <ExternalLink className="h-3 w-3" /></a>}</div>
              </div>
              <div className="grid gap-5 p-5 sm:p-8 lg:grid-cols-[1fr_19rem]">
                <div>
                  <div className="grid grid-cols-3 gap-2">
                    {[['Yes', campaign.yesVotes], ['No', campaign.noVotes], ['Total', campaign.totalVotes]].map(([label, value]) => <div className="rounded-xl border border-border/80 bg-background/70 p-3 sm:p-4" key={String(label)} data-testid={`detail-votes-${String(label).toLowerCase()}`}><p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{label} votes</p><p className="mt-1 font-mono text-xl font-bold">{number.format(Number(value))}</p></div>)}
                  </div>
                  <div className="mt-4 rounded-xl border border-[#c5d9c8] bg-[#edf4ed] p-4" data-testid="recommendation-status">
                    <p className="font-mono text-[9px] uppercase tracking-[.15em] text-[#34786d]">Community recommendation</p><p className="mt-1 text-sm font-semibold">{recommendation}</p>
                    <p className="mt-2 text-[11px] leading-5 text-muted-foreground">Thresholds: minimum participation {number.format(campaign.minimumParticipation)} · yes target {number.format(campaign.positiveVoteTarget)}. Final decision remains with Admin.</p>
                    <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white"><div className="h-full rounded-full bg-[#33877a]" style={{ width: `${targetProgress}%` }} /></div>
                    <p className="mt-1 text-right font-mono text-[9px] text-muted-foreground">{number.format(campaign.yesVotes)} / {number.format(campaign.positiveVoteTarget)} positive votes</p>
                  </div>
                   {campaign.rewardCampaignName && <div className="mt-4 rounded-xl border border-border/80 p-4" data-testid="linked-reward-campaign"><p className="font-mono text-[9px] uppercase tracking-[.14em] text-muted-foreground">Linked project tasks</p><p className="mt-1 text-sm font-semibold">{campaign.rewardCampaignName}{campaign.rewardTokenSymbol ? ` · ${campaign.rewardTokenSymbol}` : ''}</p><p className="mt-1 text-[11px] leading-5 text-muted-foreground">Task and claim rewards follow the linked campaign configuration. Casting a vote does not award a task reward.</p><Link href={`/panel/user/campaign/${campaign.rewardCampaignId}`} className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-primary underline-offset-4 hover:underline" data-testid="link-voting-reward-tasks">View your task and claim status <ArrowUpRight className="h-3.5 w-3.5" /></Link></div>}
                </div>
                <aside className="rounded-2xl border border-border/80 bg-[#f7f9f6] p-4 sm:p-5">
                  <div className="flex items-center gap-2"><span className="grid h-9 w-9 place-items-center rounded-xl bg-[#deeee2] text-[#286f67]"><Wallet className="h-4 w-4" /></span><div><p className="font-mono text-[9px] uppercase tracking-wide text-muted-foreground">Your ballot</p><h2 className="text-sm font-bold">One vote, on testnet</h2></div></div>
                  {!isSignedIn ? <div className="mt-4 rounded-xl border border-border bg-card p-3 text-xs leading-5 text-muted-foreground" data-testid="notice-voting-sign-in">Sign in before connecting a wallet and casting a vote. <Link href="/sign-in" className="font-semibold text-primary underline" data-testid="link-voting-sign-in">Sign in</Link></div>
                    : status.isLoading ? <div role="status" className="mt-4 space-y-2"><div className="skeleton h-4 w-3/4 rounded" /><div className="skeleton h-10 rounded-lg" /></div>
                      : status.isError ? <div role="alert" className="mt-4 text-xs text-destructive" data-testid="alert-voting-status">Your ballot status could not be checked. <button type="button" onClick={() => void status.refetch()} className="underline">Retry</button></div>
                        : status.data?.vote?.status === 'confirmed' ? <div className="mt-4 rounded-xl border border-[#b8d6bf] bg-[#e8f3e9] p-3" data-testid="status-own-vote-confirmed"><p className="flex items-center gap-2 text-xs font-bold text-[#286f55]"><CheckCircle2 className="h-4 w-4" />Your {status.data.vote.choice} vote is confirmed</p><p className="mt-2 break-all font-mono text-[9px] text-muted-foreground">Tx {status.data.vote.transactionHash}</p></div>
                          : status.data?.vote?.status === 'pending' ? <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs leading-5 text-amber-950" data-testid="status-own-vote-pending">Your transaction is pending confirmation. It is not counted as confirmed yet.<p className="mt-1 break-all font-mono text-[9px]">Tx {status.data.vote.transactionHash}</p></div>
                            : status.data?.vote?.status === 'failed' ? <div className="mt-4 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive" data-testid="status-own-vote-failed">Last submission failed: {status.data.vote.failureReason || 'No confirmed event was found.'}</div>
                              : <>
                                {ownWallet && <div className="mt-4 rounded-lg border border-border bg-card px-3 py-2" data-testid="text-own-voting-wallet"><p className="font-mono text-[9px] uppercase tracking-wide text-muted-foreground">Your linked wallet</p><p className="mt-1 break-all font-mono text-[10px] font-semibold">{ownWallet}</p></div>}
                                {!campaign.isVotingOpen ? <p role="status" className="mt-4 rounded-lg bg-muted p-3 text-xs leading-5 text-muted-foreground" data-testid="notice-voting-closed">This ballot is not accepting votes right now. The system remains disabled unless backend readiness and Admin enablement are both confirmed.</p>
                                  : <><div className="mt-4 grid grid-cols-2 gap-2">
                                    <button type="button" onClick={() => void cast('yes')} disabled={busy} data-testid="button-cast-yes" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#2f796d] px-3 text-xs font-bold text-white transition hover:bg-[#245f57] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"><ThumbsUp className="h-4 w-4" />Vote yes</button>
                                    <button type="button" onClick={() => void cast('no')} disabled={busy} data-testid="button-cast-no" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border bg-card px-3 text-xs font-bold transition hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"><ThumbsDown className="h-4 w-4" />Vote no</button>
                                  </div><p className="mt-3 text-[10px] leading-5 text-muted-foreground">A wallet signature links your address to your account. A separate transaction is required to cast the ballot; gas is paid by your wallet. We only show your own linked wallet and history.</p></>}
                              </>}
                  {phase && <p role="status" className="mt-3 rounded-lg border border-primary/20 bg-primary/[.05] p-3 text-[11px] leading-5 text-primary" data-testid="status-voting-transaction">{phase}</p>}
                  {feedback && <p role={feedback.kind === 'error' ? 'alert' : 'status'} className={`mt-3 rounded-lg p-3 text-[11px] leading-5 ${feedback.kind === 'error' ? 'border border-destructive/25 bg-destructive/5 text-destructive' : 'border border-primary/20 bg-primary/[.05] text-primary'}`} data-testid={`feedback-voting-${feedback.kind}`}>{feedback.kind === 'error' && <CircleAlert className="mr-1 inline h-3.5 w-3.5" />}{feedback.text}</p>}
                </aside>
              </div>
            </section>
            <p className="mt-4 flex items-start gap-2 rounded-xl border border-border/70 bg-card/70 p-4 text-[11px] leading-5 text-muted-foreground"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />Airdrop Launchpad pages show confirmed aggregate counts only. BNB Testnet transactions are public, so wallet addresses remain inspectable on-chain.</p>
          </>}
    </div>
  </main>;
}

export default function CommunityVotingPage() {
  const { campaignId } = useParams<{ campaignId?: string }>();
  useEffect(() => {
    document.title = campaignId ? 'Project ballot | Airdrop Launchpad' : 'Community voting | Airdrop Launchpad';
  }, [campaignId]);
  return campaignId ? <VoteDetail /> : <CampaignList />;
}
