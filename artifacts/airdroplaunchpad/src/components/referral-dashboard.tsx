import { useState } from 'react';
import { useGetReferralDashboard, getGetReferralDashboardQueryKey } from '@workspace/api-client-react';
import { ArrowDownRight, Copy, Gift, Network, RefreshCw, Users } from 'lucide-react';

const date = (value: string) => new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(value));

export default function ReferralDashboard() {
  const query = useGetReferralDashboard({ query: { enabled: true, queryKey: getGetReferralDashboardQueryKey(), refetchInterval: 30000 } });
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState('');
  const appBase = import.meta.env.BASE_URL.replace(/\/$/, '');
  const referralUrl = query.data
    ? `${window.location.origin}${appBase}/?ref=${encodeURIComponent(query.data.referralCode)}`
    : '';

  const copyLink = async () => {
    setCopyError('');
    try {
      await navigator.clipboard.writeText(referralUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      setCopyError('Copy was unavailable. Select and copy the link manually.');
    }
  };

  return <section id="referral-dashboard" className="overflow-hidden rounded-[1.35rem] border border-[#c8dbd5] bg-[#f8fbf8] shadow-[0_20px_55px_-42px_rgba(21,68,62,.45)]" data-testid="section-referral-dashboard">
    <div className="relative overflow-hidden bg-[#173e3b] px-5 py-6 text-[#f3f6e9] sm:px-7 sm:py-7">
      <div aria-hidden="true" className="pointer-events-none absolute -right-10 -top-24 h-64 w-64 rounded-full border border-[#bfdcc9]/20" />
      <div aria-hidden="true" className="pointer-events-none absolute -right-1 top-0 h-44 w-44 rounded-full border border-[#bfdcc9]/15" />
      <div className="relative flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[.2em] text-[#bfdcc9]">Airdrop Panelist · referral network</p>
          <h2 className="font-display mt-2 text-2xl font-bold tracking-tight sm:text-[28px]">Your network, clearly accounted for.</h2>
          <p className="mt-2 max-w-xl text-xs leading-5 text-[#d2dfd4]">Share one link. See who joined, where they sit in your network, and every reward accrued from eligible campaign activity.</p>
        </div>
        <span className="inline-flex items-center gap-2 rounded-full border border-[#bfdcc9]/30 bg-[#bfdcc9]/10 px-3 py-1.5 font-mono text-[10px] text-[#d5eadb]"><span className="h-1.5 w-1.5 rounded-full bg-[#bfdcc9]" />Refreshes every 30 seconds</span>
      </div>
    </div>

    {query.isLoading ? <div role="status" aria-label="Loading referral network" className="space-y-4 p-5 sm:p-7">
      <div className="skeleton h-20 rounded-xl" /><div className="grid grid-cols-2 gap-3 sm:grid-cols-5">{[1,2,3,4,5].map((item) => <div key={item} className="skeleton h-20 rounded-xl" />)}</div>
    </div> : query.isError ? <div role="alert" className="m-5 rounded-xl border border-destructive/25 bg-destructive/[.04] p-4 sm:m-7">
      <p className="text-sm font-semibold">Referral data could not load</p><p className="mt-1 text-xs text-muted-foreground">Your network and accrued rewards are unchanged. Try again shortly.</p>
      <button type="button" onClick={() => query.refetch()} data-testid="button-retry-referrals" className="mt-3 inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs font-semibold"><RefreshCw className="h-3.5 w-3.5" />Retry</button>
    </div> : query.data && <>
      <div className="grid gap-4 p-4 sm:p-6">
        <div className="grid gap-4 lg:grid-cols-[1.25fr_.75fr]">
          <div className="rounded-xl border border-[#d7e4dc] bg-white/75 p-4 sm:p-5">
            <div className="flex items-center gap-2 text-[#176b64]"><Network className="h-4 w-4" /><p className="font-mono text-[9px] uppercase tracking-[.16em]">Your invitation link</p></div>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <label className="sr-only" htmlFor="referral-link">Referral link</label>
              <input id="referral-link" readOnly value={referralUrl} data-testid="input-referral-link" className="min-w-0 flex-1 rounded-lg border border-[#d6e1dc] bg-[#f5f8f4] px-3 py-2.5 font-mono text-xs text-[#294d49] outline-none" />
              <button type="button" onClick={() => void copyLink()} data-testid="button-copy-referral-link" className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[#176b64] px-4 text-xs font-semibold text-white transition hover:bg-[#125a54] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#176b64]/40"><Copy className="h-3.5 w-3.5" />{copied ? 'Link copied' : 'Copy link'}</button>
            </div>
            <p role="status" className="mt-2 min-h-4 text-[10px] text-[#176b64]">{copied ? 'Referral link copied to clipboard.' : copyError}</p>
          </div>
          <div className="flex items-center justify-between rounded-xl bg-[#e8f0e8] p-4 sm:p-5">
            <div><p className="font-mono text-[9px] uppercase tracking-[.16em] text-[#54706a]">All-time referrals</p><p className="font-display mt-1 text-3xl font-bold text-[#173e3b]">{query.data.totalReferrals.toLocaleString()}</p></div>
            <span className="grid h-11 w-11 place-items-center rounded-xl bg-white text-[#176b64]"><Users className="h-5 w-5" /></span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5" aria-label="Referral counts by level">
          {Array.from({ length: 5 }, (_, index) => {
            const level = index + 1;
            const count = query.data.levels.find((item) => item.level === level)?.referralCount ?? 0;
            return <div key={level} className="rounded-xl border border-[#d9e4dd] bg-white/70 px-3 py-3">
              <p className="font-mono text-[9px] uppercase tracking-[.13em] text-[#71837d]">Level {level}</p><p className="mt-1 font-display text-xl font-bold text-[#214944]">{count.toLocaleString()}</p><p className="text-[9px] text-[#71837d]">members</p>
            </div>;
          })}
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <section className="rounded-xl border border-[#d9e4dd] bg-white/70">
            <header className="flex items-center justify-between gap-3 border-b border-[#e4ebe6] px-4 py-3"><div><p className="font-mono text-[9px] uppercase tracking-[.15em] text-[#71837d]">Accrued balances</p><h3 className="mt-1 text-sm font-bold text-[#214944]">Not yet transferred</h3></div><Gift className="h-4 w-4 text-[#176b64]" /></header>
            {query.data.totals.length ? <div className="divide-y divide-[#e8eee9]">{query.data.totals.map((item) => <div key={item.tokenSymbol} className="flex items-center justify-between gap-3 px-4 py-3"><span className="font-mono text-xs text-[#59716b]">{item.tokenSymbol}</span><span className="font-mono text-sm font-semibold text-[#214944]">{item.accruedAmount}</span></div>)}</div> : <div className="px-4 py-5 text-xs text-[#71837d]">No referral rewards have accrued yet.</div>}
            <p className="px-4 pb-3 text-[10px] leading-4 text-[#71837d]">Accrued liabilities only. These amounts have not been paid or transferred.</p>
          </section>
          <section className="rounded-xl border border-[#d9e4dd] bg-white/70">
            <header className="flex items-center justify-between gap-3 border-b border-[#e4ebe6] px-4 py-3"><div><p className="font-mono text-[9px] uppercase tracking-[.15em] text-[#71837d]">Network activity</p><h3 className="mt-1 text-sm font-bold text-[#214944]">Recent members</h3></div><span className="font-mono text-[10px] text-[#71837d]">{query.data.membersTotal} total</span></header>
            {query.data.members.length ? <div className="divide-y divide-[#e8eee9]">{query.data.members.map((member) => <div key={`${member.memberCode}-${member.level}`} className="flex items-center justify-between gap-3 px-4 py-2.5"><div className="min-w-0"><p className="truncate font-mono text-xs font-semibold text-[#294d49]">{member.memberCode}</p><p className="mt-0.5 text-[10px] text-[#71837d]">Joined {date(member.joinedAt)}</p></div><span className="shrink-0 rounded-full bg-[#e8f0e8] px-2.5 py-1 font-mono text-[9px] text-[#176b64]">Level {member.level}</span></div>)}</div> : <div className="px-4 py-6 text-center text-xs text-[#71837d]">Your first referral will appear here.</div>}
            {query.data.membersHasMore && <p className="border-t border-[#e8eee9] px-4 py-2 text-[10px] text-[#71837d]">Showing the latest {query.data.members.length} of {query.data.membersTotal} members.</p>}
          </section>
        </div>

        <section className="overflow-hidden rounded-xl border border-[#d9e4dd] bg-white/70">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e4ebe6] px-4 py-3"><div><p className="font-mono text-[9px] uppercase tracking-[.15em] text-[#71837d]">Transparent ledger</p><h3 className="mt-1 text-sm font-bold text-[#214944]">Referral reward history</h3></div><span className="font-mono text-[10px] text-[#71837d]">{query.data.rewardsTotal} records</span></header>
          {query.data.rewards.length ? <div className="divide-y divide-[#e8eee9]">{query.data.rewards.map((reward) => <article key={reward.id} className="grid gap-2 px-4 py-3 sm:grid-cols-[1.25fr_1fr_auto] sm:items-center" data-testid={`row-referral-reward-${reward.id}`}>
            <div className="min-w-0"><p className="truncate text-xs font-semibold text-[#294d49]">{reward.campaignName}</p><p className="mt-1 font-mono text-[9px] text-[#71837d]">Member {reward.referredMemberCode} · Level {reward.level}</p></div>
            <p className="text-[10px] text-[#71837d]">{date(reward.createdAt)} <span className="ml-1 rounded-full bg-[#e8f0e8] px-2 py-0.5 text-[#176b64]">Accrued</span></p>
            <p className="font-mono text-xs font-semibold text-[#214944] sm:text-right">{reward.rewardAmount} {reward.tokenSymbol}</p>
          </article>)}</div> : <div className="px-5 py-8 text-center"><ArrowDownRight className="mx-auto h-5 w-5 text-[#8aa19a]" /><p className="mt-2 text-xs font-semibold text-[#49645d]">No referral rewards yet</p><p className="mt-1 text-[10px] text-[#71837d]">Eligible task reward activity can create referral accruals.</p></div>}
          {query.data.rewardsHasMore && <p className="border-t border-[#e8eee9] px-4 py-2 text-[10px] text-[#71837d]">Showing the latest {query.data.rewards.length} of {query.data.rewardsTotal} records.</p>}
          <p className="border-t border-[#e8eee9] px-4 py-2.5 text-[10px] leading-4 text-[#71837d]">Task rewards and referral rewards are separate. A referral share accrues only when a referred participant first earns an eligible task reward.</p>
        </section>
      </div>
    </>}
  </section>;
}
