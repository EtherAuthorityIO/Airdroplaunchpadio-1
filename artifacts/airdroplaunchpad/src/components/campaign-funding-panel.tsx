import { useGetCampaignFunding } from '@workspace/api-client-react';
import type { CampaignFundingSummary } from '@workspace/api-client-react';

const amount = (value: string | null, symbol: string) => value === null ? 'Unavailable' : `${value} ${symbol}`;

const balanceStatusText: Record<CampaignFundingSummary['balanceSourceStatus'], string> = {
  contract_not_attached: 'Campaign contract not attached',
  token_contract_not_configured: 'Token contract not configured',
  network_integration_required: 'Network balance integration required',
  balance_read_failed: 'Live balance could not be read',
  connected: 'Live on-chain balance',
};

const monitorStatusText: Record<CampaignFundingSummary['monitorStatus'], string> = {
  not_configured: 'Monitoring not configured',
  connected: 'Funded',
  low: 'Balance low',
  exhausted: 'Exhausted · completed',
  read_failed: 'Live read failed',
};

function Metric({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return <div className="min-w-0 rounded-xl border border-border/70 bg-background/70 p-3">
    <p className="text-[10px] font-medium text-muted-foreground">{label}</p>
    <p className="mt-1 break-all font-mono text-sm font-semibold text-foreground">{value}</p>
    {detail && <p className="mt-1 text-[10px] leading-4 text-muted-foreground">{detail}</p>}
  </div>;
}

export function CampaignFundingPanel({ campaignId }: { campaignId: string }) {
  const funding = useGetCampaignFunding(campaignId, {
    query: {
      refetchInterval: 5 * 60 * 1000,
      refetchOnMount: 'always',
    },
  });

  if (funding.isPending) {
    return <div role="status" className="mt-3 rounded-xl border border-border/70 p-4 text-xs text-muted-foreground">Loading campaign funding summary…</div>;
  }
  if (funding.isError || !funding.data) {
    return <div role="alert" className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/25 bg-destructive/5 p-4 text-xs text-destructive">
      <span>Campaign funding summary could not load.</span>
      <button type="button" onClick={() => funding.refetch()} className="font-semibold underline underline-offset-2">Retry</button>
    </div>;
  }

  const summary = funding.data;
  const isLive = summary.balanceSourceStatus === 'connected';
  const checkedAt = summary.balanceCheckedAt
    ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(summary.balanceCheckedAt))
    : null;

  const monitorLabel = summary.completedAt
    ? summary.monitorStatus === 'connected' ? 'Funding restored · Admin action' : 'Exhausted · completed'
    : summary.monitorStatus === 'not_configured'
      ? balanceStatusText[summary.balanceSourceStatus]
      : monitorStatusText[summary.monitorStatus];
  const statusIsCritical = Boolean(summary.completedAt) || summary.monitorStatus === 'low' || summary.monitorStatus === 'exhausted' || summary.gasFundingStatus === 'required';

  return <section className="mt-3 space-y-3 rounded-xl border border-border/70 bg-muted/20 p-3 sm:p-4" data-testid={`section-campaign-funding-${campaignId}`}>
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h5 className="text-sm font-bold">Campaign funding</h5>
        <p className="mt-0.5 text-[10px] text-muted-foreground">Amounts use the campaign’s saved task and referral rewards.</p>
      </div>
      <span className={`rounded-full px-2.5 py-1 font-mono text-[9px] uppercase tracking-wide ${statusIsCritical ? 'bg-rose-50 text-rose-800' : isLive ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900'}`} data-testid={`status-campaign-funding-${campaignId}`}>
        {monitorLabel}
      </span>
    </div>

    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
      <Metric label="Total deposited tokens" value={amount(summary.totalDepositedTokens, summary.tokenSymbol)} detail="Read from the configured campaign integration." />
      <Metric label="Total allocated tokens" value={amount(summary.totalAllocatedTokens, summary.tokenSymbol)} detail="Recorded task and referral allocations." />
      <Metric label="Total distributed tokens" value={amount(summary.totalDistributedTokens, summary.tokenSymbol)} detail="Task claims verified by the backend." />
      <Metric label="Task rewards / fully eligible participant" value={amount(summary.taskRewardAllocationPerParticipant, summary.tokenSymbol)} />
      <Metric label="Referral rewards / referred participant" value={amount(summary.referralRewardAllocationPerParticipant, summary.tokenSymbol)} />
      <Metric label="Total funding required / participant" value={amount(summary.totalFundingRequiredPerParticipant, summary.tokenSymbol)} />
      <Metric label="Current contract token balance" value={amount(summary.currentContractTokenBalance, summary.tokenSymbol)} detail={checkedAt ? `Checked ${checkedAt}` : 'No live balance has been reported.'} />
      <Metric label="Reserved token balance" value={amount(summary.reservedTokenBalance, summary.tokenSymbol)} detail={`${summary.reservedTaskRewards} task rewards + ${summary.accruedReferralLiability} accrued referrals`} />
      <Metric label="Remaining after reservations" value={amount(summary.remainingTokenBalance, summary.tokenSymbol)} />
      <Metric label="Estimated remaining participants" value={summary.totalPossibleEligibleUsers ?? 'Unavailable'} detail="Unreserved live balance ÷ full per-participant allocation." />
    </div>

    {summary.monitorStatus === 'low' && <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs leading-5 text-amber-950" data-testid={`alert-campaign-balance-low-${campaignId}`}>
      Campaign Balance Low — Your campaign may be disabled. Please add more tokens.
    </p>}
    {summary.completedAt && summary.monitorStatus === 'connected' && <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs leading-5 text-amber-950" data-testid={`status-campaign-funding-restored-${campaignId}`}>
      Funding has been restored, but this campaign remains in Completed Campaigns until Admin re-enables it.
    </p>}
    {summary.completedAt && summary.monitorStatus !== 'connected' && <p role="alert" className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2.5 text-xs leading-5 text-rose-950" data-testid={`alert-campaign-balance-exhausted-${campaignId}`}>
      No distribution balance remains. This campaign has been disabled and moved to Completed Campaigns.
    </p>}
    {summary.gasFundingStatus === 'required' && <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs leading-5 text-amber-950" data-testid={`alert-campaign-gas-low-${campaignId}`}>
      Additional gas fee funding is required because this campaign uses owner-paid gas.
    </p>}
    {summary.gasFundingStatus === 'unknown' && <p role="note" className="rounded-lg border border-border/70 bg-background/70 px-3 py-2.5 text-[10px] leading-5 text-muted-foreground" data-testid={`note-campaign-gas-unavailable-${campaignId}`}>
      Owner-paid gas reserve status is unavailable until the network integration supports gas funding checks.
    </p>}

    <div className="grid gap-2 rounded-lg border border-border/70 bg-background/70 p-3 text-[10px] sm:grid-cols-2">
      <div className="min-w-0">
        <p className="font-semibold text-muted-foreground">Campaign funding address</p>
        <p className="mt-1 break-all font-mono text-foreground">{summary.campaignContractAddress ?? 'No address attached'}</p>
      </div>
      <div className="min-w-0">
        <p className="font-semibold text-muted-foreground">Reward token contract</p>
        <p className="mt-1 break-all font-mono text-foreground">{summary.tokenContractAddress || 'Not configured'}</p>
      </div>
    </div>

    {!isLive && <p role="note" className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-[10px] leading-5 text-amber-950">
      The saved address and reward configuration are shown, but the campaign contract and network balance adapter are not verified for live funding reads. Do not transfer tokens until the actual deployment address is verified.
    </p>}
    {funding.isFetching && <p role="status" className="text-[10px] text-muted-foreground">Refreshing funding information…</p>}
  </section>;
}
