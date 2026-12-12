import { getGetCampaignClaimStatusQueryKey, useGetCampaignClaimStatus } from "@workspace/api-client-react";
import { AlertCircle, CheckCircle2, Copy, Gift, LoaderCircle, ShieldAlert, WalletCards } from "lucide-react";
import { useState } from "react";
import { useUser } from '@/lib/app-auth';
import { safeErrorDetails } from "@/lib/error-feedback";

const statusLabel = (status: string) => ({
  incomplete: "Not completed",
  unverified: "Not verified",
  available: "Eligible",
  processing: "Processing",
  claimed: "Claim verified",
}[status] ?? status);

export default function CampaignClaimPanel({ campaignId }: { campaignId: string }) {
  const { user } = useUser();
  const [copied, setCopied] = useState(false);
  const [copyStatus, setCopyStatus] = useState("");
  const claimQueryKey = [...getGetCampaignClaimStatusQueryKey(campaignId), user?.id ?? "signed-out"];
  const claimStatus = useGetCampaignClaimStatus(campaignId, {
    query: { enabled: Boolean(user?.id), queryKey: claimQueryKey },
  });

  if (!user?.id) {
    return <section className="rounded-xl border border-border/80 bg-background/60 p-4" data-testid={`claim-panel-signed-out-${campaignId}`}>
      <h3 className="font-display text-base font-bold">Claim eligible rewards</h3>
      <p className="mt-1 text-xs leading-5 text-muted-foreground">Sign in to see task rewards eligible for this campaign.</p>
    </section>;
  }

  if (claimStatus.isLoading) {
    return <section role="status" className="inline-flex items-center gap-2 rounded-xl border border-border/80 bg-background/60 p-4 text-xs text-muted-foreground" data-testid={`claim-panel-loading-${campaignId}`}>
      <LoaderCircle className="h-4 w-4 animate-spin" />Calculating eligible rewards and wallet claim limits…
    </section>;
  }

  if (claimStatus.isError || !claimStatus.data) {
    const message = safeErrorDetails(claimStatus.error);
    return <section role="alert" className="rounded-xl border border-destructive/25 bg-destructive/[.035] p-4 text-destructive" data-testid={`claim-panel-error-${campaignId}`}>
      <div className="flex items-start gap-3">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold">Claim eligibility could not load</h3>
          <p className="mt-1 break-words text-xs leading-5">{message}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={() => { void claimStatus.refetch(); }} disabled={claimStatus.isFetching} aria-busy={claimStatus.isFetching} className="inline-flex items-center gap-1.5 rounded-md border border-destructive/25 px-2.5 py-1.5 text-xs font-semibold disabled:opacity-50">{claimStatus.isFetching && <LoaderCircle className="h-3 w-3 animate-spin" />}{claimStatus.isFetching ? "Retrying…" : "Retry"}</button>
            <button type="button" onClick={() => {
              void navigator.clipboard.writeText(message).then(() => {
                setCopied(true);
                setCopyStatus("Error details copied.");
              }).catch(() => {
                setCopied(false);
                setCopyStatus("Clipboard unavailable. Select the error details above to copy them.");
              });
            }} className="inline-flex items-center gap-1.5 rounded-md border border-destructive/25 px-2.5 py-1.5 text-xs font-semibold"><Copy className="h-3 w-3" />{copied ? "Copied" : "Copy details"}</button>
          </div>
          {copyStatus && <p role="status" className="mt-2 text-[10px]">{copyStatus}</p>}
        </div>
      </div>
    </section>;
  }

  const result = claimStatus.data;
  const completedTasks = result.tasks.filter((task) => task.status !== "incomplete" && task.status !== "unverified");
  const unverifiedTasks = result.tasks.filter((task) => task.status === "unverified");
  const hasWallet = Boolean(result.walletAddress);
  const claimContractMissing = !result.contractConfigured;

  return <section className="overflow-hidden rounded-xl border border-card-border bg-card" data-testid={`claim-panel-${campaignId}`}>
    <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border/80 bg-primary/[.025] p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-primary/10 text-primary"><Gift className="h-4 w-4" /></span>
        <div>
          <p className="font-mono text-[9px] uppercase tracking-[.15em] text-primary">Reward settlement</p>
          <h3 className="font-display mt-1 text-base font-bold">Claim eligible rewards</h3>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">Completed task rewards are calculated by the server. Unclaimed task rewards remain eligible for a later partial claim.</p>
        </div>
      </div>
      <span className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-2.5 py-1.5 font-mono text-[10px] font-semibold text-secondary-foreground" data-testid={`claim-attempts-${campaignId}`}>
        {result.attemptsUsed}/{result.maxAttempts} attempts used
      </span>
    </header>

    <div className="space-y-4 p-4 sm:p-5">
      <div className="grid gap-2 sm:grid-cols-3">
        <div className="rounded-lg border border-border/80 bg-background/60 p-3">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Eligible now</p>
          <p className="mt-1 font-mono text-lg font-bold text-primary" data-testid={`claim-eligible-reward-${campaignId}`}>{result.eligibleReward} {result.tokenSymbol}</p>
          <p className="mt-1 text-[10px] text-muted-foreground">{result.eligibleCount} completed task{result.eligibleCount === 1 ? "" : "s"} not yet claimed</p>
        </div>
        <div className="rounded-lg border border-border/80 bg-background/60 p-3">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Already verified</p>
          <p className="mt-1 font-mono text-lg font-bold">{result.claimedReward} {result.tokenSymbol}</p>
          <p className="mt-1 text-[10px] text-muted-foreground">{result.claimedCount} task reward{result.claimedCount === 1 ? "" : "s"}</p>
        </div>
        <div className="rounded-lg border border-border/80 bg-background/60 p-3">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Remaining attempts</p>
          <p className="mt-1 font-mono text-lg font-bold">{result.attemptsRemaining} of {result.maxAttempts}</p>
          <p className="mt-1 text-[10px] text-muted-foreground">Counted per campaign and wallet</p>
        </div>
      </div>

      <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border/80 bg-background/50 p-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <WalletCards className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <div className="min-w-0">
            <p className="text-xs font-semibold">{result.network} wallet</p>
            {hasWallet
              ? <p className="mt-1 break-all font-mono text-[10px] text-muted-foreground">{result.walletAddress}</p>
              : <p className="mt-1 text-[10px] text-muted-foreground">Connect a wallet for this network before claiming.</p>}
          </div>
        </div>
        <p className="max-w-xl text-[10px] leading-4 text-muted-foreground" data-testid={`claim-gas-payer-${campaignId}`}>{result.gasFeeDisplay}</p>
      </div>

      {unverifiedTasks.length > 0 && <div className="rounded-lg border border-amber-300/70 bg-amber-50/70 p-3 text-amber-950" data-testid={`claim-unverified-tasks-${campaignId}`}>
        <p className="text-xs font-semibold">Actions opened, not verified</p>
        <p className="mt-1 text-[10px] leading-4">Opening a task link or scanning a QR code is not proof of completion. These actions do not earn rewards or count toward claims.</p>
        <ul className="mt-2 list-inside list-disc space-y-1 text-[11px]">{unverifiedTasks.map((task) => <li key={task.taskId}>{task.taskName}</li>)}</ul>
      </div>}

      {completedTasks.length > 0 && <div>
        <p className="mb-2 text-xs font-semibold">Completed reward breakdown</p>
        <div className="divide-y divide-border/70 rounded-lg border border-border/80">
          {completedTasks.map((task) => <div key={task.taskId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5" data-testid={`claim-task-${task.taskId}`}>
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold">{task.taskName}</p>
              {task.completedAt && <p className="mt-0.5 text-[10px] text-muted-foreground">Completed {new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(task.completedAt))}</p>}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span className="font-mono text-[10px] font-semibold">{task.rewardAmount} {result.tokenSymbol}</span>
              <span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[9px] font-semibold ${
                task.status === "claimed" ? "bg-emerald-50 text-emerald-800"
                  : task.status === "processing" ? "bg-amber-50 text-amber-900"
                    : "bg-primary/10 text-primary"
              }`}>
                {task.status === "claimed" ? <CheckCircle2 className="h-3 w-3" /> : task.status === "processing" ? <LoaderCircle className="h-3 w-3 animate-spin" /> : null}
                {statusLabel(task.status)}
              </span>
            </div>
          </div>)}
        </div>
      </div>}

      {result.attempts.length > 0 && <div>
        <p className="mb-2 text-xs font-semibold">Claim attempt history</p>
        <div className="space-y-2">
          {result.attempts.map((attempt) => <div key={attempt.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/80 px-3 py-2.5" data-testid={`claim-history-${attempt.id}`}>
            <div><p className="text-xs font-semibold">Attempt {attempt.attemptNumber}</p><p className="mt-0.5 text-[10px] text-muted-foreground">{new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(attempt.createdAt))}</p></div>
            <div className="text-right"><p className="text-xs font-semibold capitalize">{attempt.status.replaceAll("_", " ")}</p><p className="mt-0.5 font-mono text-[10px] text-muted-foreground">{attempt.transactionHash ?? `${attempt.rewardAmount} ${result.tokenSymbol}`}</p></div>
          </div>)}
        </div>
      </div>}

      <div role="status" className="flex items-start gap-2.5 rounded-lg border border-amber-300/70 bg-amber-50/70 p-3 text-amber-950" data-testid={`claim-blocked-${campaignId}`}>
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-800" />
        <div className="min-w-0">
          <p className="text-xs font-semibold">{claimContractMissing ? "Claim starts soon" : "Claim transaction unavailable"}</p>
          <p className="mt-1 text-xs leading-5">{claimContractMissing
            ? "Your task and reward eligibility can be tracked here. Token claiming will become available once the official claim contract is activated."
            : result.blockReason}</p>
          <p className="mt-1 text-[10px] leading-4 text-amber-900">This status check does not consume a claim attempt. No transaction was sent, and no reward is reported as transferred.</p>
        </div>
      </div>
      <button type="button" disabled aria-disabled="true" title={result.blockReason} className="inline-flex min-h-10 cursor-not-allowed items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground opacity-50" data-testid={`button-claim-disabled-${campaignId}`}>
        <Gift className="h-3.5 w-3.5" />{claimContractMissing ? "Claim starts soon" : "Claim unavailable"}
      </button>
    </div>
  </section>;
}
